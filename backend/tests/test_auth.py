import re
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlmodel import Session, col, select

from vibepod_board.auth import SessionManager, parse_bearer_token
from vibepod_board.schemas import now
from vibepod_board.services.tokens import create_raw_token, hash_token
from vibepod_board.tables import LoginSessionRow


def test_creates_and_validates_admin_sessions(session: Session) -> None:
    sessions = SessionManager("admin", "secret")

    assert sessions.login(session, "admin", "wrong") is None
    login = sessions.login(session, "admin", "secret")
    assert login is not None
    assert login.username == "admin"
    assert f"vibepod_session={login.id};" in sessions.cookie(login)
    authenticated = sessions.authenticate(session, login.id)
    assert authenticated is not None and authenticated.username == "admin"

    sessions.logout(session, login.id)
    assert sessions.authenticate(session, login.id) is None


def test_a_restart_signs_nobody_out(session: Session) -> None:
    login = SessionManager("admin", "secret").login(session, "admin", "secret")
    assert login is not None

    restarted = SessionManager("admin", "secret")

    assert restarted.authenticate(session, login.id) == login


def test_new_admin_credentials_end_the_sessions_of_the_old_ones(session: Session) -> None:
    login = SessionManager("admin", "secret").login(session, "admin", "secret")
    assert login is not None

    assert SessionManager("admin", "changed").authenticate(session, login.id) is None
    assert SessionManager("root", "secret").authenticate(session, login.id) is None


def test_the_database_does_not_hold_the_cookie(session: Session) -> None:
    login = SessionManager("admin", "secret").login(session, "admin", "secret")
    assert login is not None

    [row] = session.exec(select(LoginSessionRow)).all()

    assert login.id not in row.model_dump_json()


def _last_seen(session: Session, days_ago: float) -> None:
    session.execute(update(LoginSessionRow).values(last_seen_at=now() - timedelta(days=days_ago)))
    session.commit()


def test_a_session_ends_when_it_is_not_used_and_lasts_while_it_is(session: Session) -> None:
    sessions = SessionManager("admin", "secret", days=10)
    login = sessions.login(session, "admin", "secret")
    assert login is not None

    _last_seen(session, 9)
    assert sessions.authenticate(session, login.id) == login
    # That use counts: the ten days start again.
    [seen] = session.exec(select(col(LoginSessionRow.last_seen_at))).all()
    assert now() - seen < timedelta(minutes=1)

    _last_seen(session, 11)
    assert sessions.authenticate(session, login.id) is None
    # The next sign-in clears it out.
    sessions.login(session, "admin", "secret")
    assert len(session.exec(select(LoginSessionRow)).all()) == 1


def test_opening_the_board_renews_the_cookie(client: TestClient) -> None:
    signed_in = client.post("/api/auth/login", json={"username": "admin", "password": "secret"})
    assert "Max-Age=2592000" in signed_in.headers["set-cookie"]

    opened = client.get("/api/auth/me")

    assert opened.headers["set-cookie"] == signed_in.headers["set-cookie"]
    assert "set-cookie" not in TestClient(client.app).get("/api/auth/me").headers


def test_a_board_that_stays_open_keeps_its_cookie(client: TestClient, session: Session) -> None:
    signed_in = client.post("/api/auth/login", json={"username": "admin", "password": "secret"})
    # Not with every request, only when the recorded last use moves too.
    assert "set-cookie" not in client.get("/api/projects").headers

    _last_seen(session, 1)

    assert client.get("/api/projects").headers["set-cookie"] == signed_in.headers["set-cookie"]
    assert "set-cookie" not in client.get("/api/projects").headers

    _last_seen(session, 1)
    assert "Max-Age=0" in client.post("/api/auth/logout").headers["set-cookie"]


def test_generates_hashable_bearer_tokens() -> None:
    token = create_raw_token()

    assert re.fullmatch(r"vbp_[A-Za-z0-9_-]{43}", token)
    assert len(hash_token(token)) == 64
    assert hash_token(token) == hash_token(token)


def test_parses_bearer_tokens() -> None:
    assert parse_bearer_token("Bearer vbp_abc") == "vbp_abc"
    assert parse_bearer_token("Basic abc") is None
    assert parse_bearer_token(None) is None
