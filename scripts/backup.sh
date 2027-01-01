#!/bin/sh
# Backs up the board's database and restores it. The `backup` service in compose.yml runs
# `backup.sh daily`; the other commands are for `docker compose exec backup backup.sh ...`.
#
# The connection comes from the usual PGHOST, PGUSER, PGPASSWORD and PGDATABASE.
set -eu

BACKUP_DIR=${BACKUP_DIR:-/backups}
BACKUP_TIME=${BACKUP_TIME:-03:00}
BACKUP_KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
# How long to wait before trying again when a backup fails.
RETRY_SECONDS=${RETRY_SECONDS:-900}
DATABASE=${PGDATABASE:?PGDATABASE is required}

usage() {
  cat <<USAGE
backup.sh daily           back up now if today has none yet, then every day at $BACKUP_TIME
backup.sh now             back up once
backup.sh list            list the backups
backup.sh check [FILE]    restore into a scratch database, count its rows and drop it
backup.sh restore FILE    replace the database; the current one is kept under another name
USAGE
}

log() {
  echo "$(date '+%Y-%m-%d %H:%M:%S') $*"
}

fail() {
  echo "$*" >&2
  exit 1
}

# Runs SQL outside the board's database, so that one can be renamed or dropped.
admin_sql() {
  psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 \
    --dbname postgres --command "$1"
}

# The dumps hold password and token hashes: only their owner may read them.
backup() {
  umask 077
  mkdir -p "$BACKUP_DIR"
  target="$BACKUP_DIR/$DATABASE-$1.dump"
  partial="$target.partial"
  # Written under another name and read back first, so a broken dump never looks finished.
  if pg_dump --format custom --file "$partial" "$DATABASE" &&
    pg_restore --list "$partial" >/dev/null; then
    mv "$partial" "$target" || return 1
    log "Backed up $DATABASE to $target"
    # Only after a good backup, so a database that is down never costs the old ones.
    find "$BACKUP_DIR" -name "$DATABASE-*.dump" -mtime "+$BACKUP_KEEP_DAYS" -delete
    return 0
  fi
  rm -f "$partial"
  return 1
}

seconds_until_backup() {
  now=$(date '+%H:%M:%S' | awk -F: '{ print $1 * 3600 + $2 * 60 + $3 }')
  echo "$BACKUP_TIME" | awk -F: -v now="$now" \
    '{ wait = $1 * 3600 + $2 * 60 - now; print (wait > 0 ? wait : wait + 86400) }'
}

daily() {
  echo "$BACKUP_TIME" | grep -Eq '^([01][0-9]|2[0-3]):[0-5][0-9]$' ||
    fail "BACKUP_TIME must look like 03:00: $BACKUP_TIME"
  while :; do
    today=$(date '+%Y-%m-%d')
    # A day's backup is never replaced: after a restart the data may already be damaged.
    if [ -e "$BACKUP_DIR/$DATABASE-$today.dump" ] || backup "$today"; then
      sleep "$(seconds_until_backup)"
    else
      log "Backup failed; trying again in $RETRY_SECONDS s"
      sleep "$RETRY_SECONDS"
    fi
  done
}

# The backups, oldest first. By their time, because the names of the nightly ones and of the
# others don't sort together.
list() {
  # shellcheck disable=SC2012 # the names are this script's own
  ls -1tr "$BACKUP_DIR/$DATABASE"-*.dump 2>/dev/null || true
}

# A backup by its file name, or by its path.
locate() {
  if [ -f "$BACKUP_DIR/$1" ]; then
    echo "$BACKUP_DIR/$1"
  elif [ -f "$1" ]; then
    echo "$1"
  else
    fail "Backup not found: $1"
  fi
}

# Restores a dump into a new database next to the board's. Stops at the first error and
# leaves nothing behind then.
restore_into() {
  admin_sql "create database \"$2\" template template0"
  if ! pg_restore --exit-on-error --no-owner --dbname "$2" "$1"; then
    admin_sql "drop database \"$2\""
    fail "Could not restore $1"
  fi
}

check() {
  name=${1:-$(list | tail -n 1)}
  [ -n "$name" ] || fail "No backups in $BACKUP_DIR yet"
  file=$(locate "$name")
  scratch="${DATABASE}_check_$$"
  restore_into "$file" "$scratch"
  rows=$(psql --no-psqlrc --quiet --tuples-only --no-align --dbname "$scratch" --command "
    select (select count(*) from projects) || ' projects, '
      || (select count(*) from ideas) || ' tasks, '
      || (select count(*) from board_cards) || ' cards, '
      || (select count(*) from documents) || ' notes'") || rows=
  admin_sql "drop database \"$scratch\""
  [ -n "$rows" ] || fail "Restored $file, but it holds no board"
  log "$file can be restored: $rows"
}

restore() {
  [ -n "${1:-}" ] || fail "Name the backup to restore, see: backup.sh list"
  file=$(locate "$1")
  open=$(admin_sql "select count(*) from pg_stat_activity where datname = '$DATABASE'")
  [ "$open" -eq 0 ] ||
    fail "$DATABASE is in use by $open connections; stop the board first: docker compose stop board"
  restored="${DATABASE}_restored"
  previous="${DATABASE}_before_$(date '+%Y%m%d_%H%M%S')"
  # The board's database stays as it is until the restored one is complete.
  restore_into "$file" "$restored"
  admin_sql "alter database \"$DATABASE\" rename to \"$previous\""
  admin_sql "alter database \"$restored\" rename to \"$DATABASE\""
  log "Restored $file. The database from before is kept as $previous; once the board works, drop it with:"
  log "  dropdb $previous"
}

case "${1:-}" in
  daily) daily ;;
  now) backup "$(date '+%Y-%m-%d-%H%M%S')" ;;
  list) list ;;
  check) check "${2:-}" ;;
  restore) restore "${2:-}" ;;
  *)
    usage
    exit 2
    ;;
esac
