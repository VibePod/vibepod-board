"""scripts/backup.sh, run against a database of its own: a restore renames databases, which
works only while nobody is connected to them.

A dump needs the client programs of the server's own version, as in the image the `backup`
service runs. Where the machine has others these tests are skipped; the `compose` job in CI
backs up and restores with the image itself."""

import os
import shutil
import subprocess
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine, make_url, text
from sqlmodel import Session

from vibepod_board.access import admin_access
from vibepod_board.db import create_db_engine, migrate
from vibepod_board.services import ideas, projects

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "backup.sh"
DATABASE = "vibepod_board_backup_test"
ADMIN = admin_access("admin")

Run = Callable[..., subprocess.CompletedProcess[str]]


def _client_matches(engine: Engine) -> bool:
    if shutil.which("pg_dump") is None:
        return False
    client = subprocess.run(["pg_dump", "--version"], capture_output=True, text=True).stdout
    with engine.connect() as connection:
        server = connection.execute(text("show server_version_num")).scalar_one()
    return f"(PostgreSQL) {int(server) // 10000}." in client


def _databases(engine: Engine) -> list[str]:
    with engine.connect() as connection:
        rows = connection.execute(
            text("select datname from pg_database where datname like :name order by 1"),
            {"name": f"{DATABASE}%"},
        )
        return [name for (name,) in rows]


def _drop_all(engine: Engine) -> None:
    for name in _databases(engine):
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
            connection.execute(text(f'drop database "{name}" with (force)'))


@pytest.fixture
def board(engine: Engine) -> Iterator[str]:
    """A database with one project and one task; yields its URL."""
    if not _client_matches(engine):
        pytest.skip("needs pg_dump and pg_restore of the server's version")
    _drop_all(engine)
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.execute(text(f'create database "{DATABASE}" template template0'))
    url = engine.url.set(database=DATABASE).render_as_string(hide_password=False)
    own = create_db_engine(url)
    migrate(own)
    with Session(own) as session:
        project = projects.create_project(session, "APP", "Application")
        ideas.create_idea(session, ADMIN, "Keep me", project_id=project.id)
    own.dispose()
    yield url
    _drop_all(engine)


@pytest.fixture
def run(board: str, tmp_path: Path) -> Run:
    url = make_url(board)
    env = {
        **os.environ,
        "PGHOST": url.host or "localhost",
        "PGPORT": str(url.port or 5432),
        "PGUSER": url.username or "postgres",
        "PGPASSWORD": url.password or "",
        "PGDATABASE": DATABASE,
        "BACKUP_DIR": str(tmp_path),
    }

    def run_script(*arguments: str, **overrides: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["sh", str(SCRIPT), *arguments],
            env={**env, **overrides},
            capture_output=True,
            text=True,
            timeout=60,
        )

    return run_script


def _titles(url: str) -> list[str]:
    engine = create_db_engine(url)
    try:
        with engine.connect() as connection:
            return [title for (title,) in connection.execute(text("select title from ideas"))]
    finally:
        engine.dispose()


def test_a_backup_can_be_checked_and_restored(
    board: str, run: Run, engine: Engine, tmp_path: Path
) -> None:
    done = run("now")
    assert done.returncode == 0, done.stderr
    [dump] = tmp_path.iterdir()
    assert dump.stat().st_mode & 0o077 == 0

    checked = run("check")
    assert checked.returncode == 0, checked.stderr
    assert "1 projects, 1 tasks, 0 cards, 0 notes" in checked.stdout
    # The scratch database is gone again.
    assert _databases(engine) == [DATABASE]

    own = create_db_engine(board)
    with own.begin() as connection:
        connection.execute(text("delete from ideas"))
    own.dispose()
    assert _titles(board) == []

    restored = run("restore", dump.name)
    assert restored.returncode == 0, restored.stderr
    assert _titles(board) == ["Keep me"]
    # The database from before the restore is kept.
    current, previous = _databases(engine)
    assert current == DATABASE
    assert previous.startswith(f"{DATABASE}_before_")


def test_the_newest_backup_is_the_last_one_made(run: Run, tmp_path: Path) -> None:
    """The nightly one of the same day sorts behind it by name."""
    nightly = tmp_path / f"{DATABASE}-{time.strftime('%Y-%m-%d')}.dump"
    nightly.write_bytes(b"not a dump")
    an_hour_ago = time.time() - 3600
    os.utime(nightly, (an_hour_ago, an_hour_ago))
    assert run("check").returncode != 0

    run("now")

    assert run("check").returncode == 0
    assert run("list").stdout.splitlines()[0] == str(nightly)


def test_a_restore_waits_until_the_board_is_stopped(board: str, run: Run, tmp_path: Path) -> None:
    run("now")
    [dump] = tmp_path.iterdir()
    own = create_db_engine(board)
    with own.connect() as connection:
        connection.execute(text("select 1"))
        refused = run("restore", dump.name)
    own.dispose()

    assert refused.returncode == 1
    assert "stop the board first" in refused.stderr


def test_a_broken_file_changes_nothing(
    board: str, run: Run, engine: Engine, tmp_path: Path
) -> None:
    (tmp_path / "broken.dump").write_bytes(b"not a dump")

    refused = run("restore", "broken.dump")

    assert refused.returncode != 0
    assert _databases(engine) == [DATABASE]
    assert _titles(board) == ["Keep me"]


def test_old_backups_go_only_after_a_new_one(run: Run, tmp_path: Path) -> None:
    old = tmp_path / f"{DATABASE}-2026-01-01.dump"
    old.write_bytes(b"old")
    long_ago = time.time() - 30 * 24 * 3600
    os.utime(old, (long_ago, long_ago))

    failed = run("now", PGPORT="1")
    assert failed.returncode != 0
    assert [path.name for path in tmp_path.iterdir()] == [old.name]

    assert run("now").returncode == 0
    assert not old.exists()
    assert len(list(tmp_path.iterdir())) == 1


def test_the_nightly_time_is_checked_at_the_start(run: Run) -> None:
    refused = run("daily", BACKUP_TIME="3 am")
    assert refused.returncode == 1
    assert "BACKUP_TIME must look like 03:00" in refused.stderr
