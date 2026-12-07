#!/bin/bash
# hhd-backup daily|shutdown|check|restore (AC-012-26 to AC-012-28). Runs on the instance, as the instance role.
# Needs BACKUP_BUCKET. Exit codes: 3 one database has data, 4 restore failed, 5 dump missing or unreadable,
# 6 db or db-init not ready, 7 an emptiness check failed, 8 listing the dumps failed. restore fails closed: a check
# it can't answer never counts as "has data" or "no dump".
set -euo pipefail
mode="${1:?usage: hhd-backup daily|shutdown|check|restore}"
bucket="${BACKUP_BUCKET:?BACKUP_BUCKET is not set}"
# pg_dump and pg_restore errors can quote rows (password hashes, client secrets), so they go to a root-only file on
# the instance, never to stdout or stderr, which SSM hands to the workflow log (AC-012-31).
errlog="${HHD_BACKUP_ERRLOG:-/var/log/hhd-backup.err}"
( umask 077; touch "$errlog" )
dbs=(hhd keycloak)
# Each database is restored by its owner, never the superuser: a dump's constraints, defaults and index
# expressions run during the restore, and the app's login controls what's in hhd's dump (Q394).
declare -A owner=([hhd]=hhd_app [keycloak]=keycloak)

cid() { docker ps -q --filter "label=com.amazonaws.ecs.container-name=db" | head -n1; }
# Queries inside hhd or keycloak run as that database's owner with search_path pinned to pg_catalog, so nothing an
# owner plants (ALTER DATABASE ... SET search_path, a look-alike view or function) runs as the superuser.
psql_q() { docker exec -i -e "PGOPTIONS=-c search_path=pg_catalog" "$(cid)" psql -U "${owner[$1]}" -d "$1" -tAc "$2"; }

dump() {
  local prefix="$1"
  for d in "${dbs[@]}"; do
    docker exec "$(cid)" pg_dump -Fc -U "${owner[$d]}" -d "$d" 2>>"$errlog" | aws s3 cp - "s3://$bucket/$prefix/$d.dump"
  done
  echo "hhd-backup: wrote s3://$bucket/$prefix/"
}

check() {
  local tmp
  tmp="$(mktemp -d)"
  for d in "${dbs[@]}"; do
    if ! aws s3 cp "s3://$bucket/shutdown/latest/$d.dump" "$tmp/$d.dump" >/dev/null || [ ! -s "$tmp/$d.dump" ]; then
      echo "HHD_DUMP_MISSING: shutdown/latest/$d.dump is missing or empty" >&2; exit 5
    fi
    if ! docker exec -i "$(cid)" pg_restore --list < "$tmp/$d.dump" > /dev/null 2>>"$errlog"; then
      echo "HHD_DUMP_UNREADABLE: shutdown/latest/$d.dump" >&2; exit 5
    fi
  done
  rm -rf "$tmp"
  echo "hhd-backup: both shutdown dumps are readable"
}

# Waits (bounded) until the db container accepts connections and this task's db-init has exited 0, so the emptiness
# checks never run against a Postgres that is still starting or a database db-init hasn't created yet.
wait_db() {
  local deadline=$((SECONDS + ${HHD_DB_WAIT_SECONDS:-600})) c task init
  while :; do
    c="$(cid || true)"
    if [ -n "$c" ] && docker exec "$c" pg_isready -U hhd -d hhd >/dev/null 2>>"$errlog"; then
      task="$(docker inspect -f '{{index .Config.Labels "com.amazonaws.ecs.task-arn"}}' "$c" 2>>"$errlog" || true)"
      init=""
      if [ -n "$task" ]; then
        init="$(docker ps -a --filter "label=com.amazonaws.ecs.container-name=db-init" --filter "label=com.amazonaws.ecs.task-arn=$task" --format '{{.Status}}' 2>>"$errlog" | head -n1 || true)"
      fi
      case "$init" in
        "Exited (0)"*) echo "hhd-backup: db is accepting connections and db-init has finished"; return 0 ;;
        "Exited ("*) echo "HHD_DB_NOT_READY: db-init failed ($init); restoring nothing" >&2; exit 6 ;;
      esac
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "HHD_DB_NOT_READY: db isn't accepting connections or db-init hasn't exited 0 after ${HHD_DB_WAIT_SECONDS:-600}s; restoring nothing" >&2; exit 6
    fi
    sleep "${HHD_DB_WAIT_INTERVAL:-5}"
  done
}

# Sets $empty to 1 or 0. Only a successful query with a known answer counts; anything else fails closed (exit 7).
check_empty() {
  local db="$1" sql="$2" yes="$3" no="$4" out
  if ! out="$(psql_q "$db" "$sql" 2>>"$errlog")"; then
    echo "HHD_DB_QUERY_FAILED: couldn't check whether $db is empty (details: $errlog on the instance); restoring nothing" >&2; exit 7
  fi
  if [ "$out" = "$yes" ]; then empty=1
  elif [[ "$out" =~ $no ]]; then empty=0
  else echo "HHD_DB_QUERY_FAILED: unexpected answer checking whether $db is empty; restoring nothing" >&2; exit 7
  fi
}

# Runs one listing; any error fails closed (exit 8) instead of looking like "no dump".
list_q() {
  if ! aws s3api list-objects-v2 --bucket "$bucket" "$@" --output text 2>>"$errlog"; then
    echo "HHD_LIST_FAILED: couldn't list s3://$bucket ($*) (details: $errlog on the instance); restoring nothing" >&2; exit 8
  fi
}

# Sets $set_prefix and $set_when to the newest complete dump set, or both to "".
newest() {
  local shut daily_out daily_prefix daily=""
  shut="$(list_q --prefix shutdown/latest/hhd.dump --query 'Contents[0].LastModified')" || exit $?
  daily_out="$(list_q --prefix daily/ --delimiter / --query 'CommonPrefixes[].Prefix')" || exit $?
  daily_prefix="$(printf '%s\n' "$daily_out" | tr '\t' '\n' | grep -v -e '^None$' -e '^$' | sort | tail -n1 || true)"
  if [ -n "$daily_prefix" ]; then
    daily="$(list_q --prefix "${daily_prefix}hhd.dump" --query 'Contents[0].LastModified')" || exit $?
  fi
  [ "$shut" = "None" ] && shut=""
  [ "$daily" = "None" ] && daily=""
  set_prefix=""; set_when=""
  if [ -n "$shut" ] && { [ -z "$daily" ] || [[ "$shut" > "$daily" ]]; }; then
    set_prefix="shutdown/latest"; set_when="$shut"
  elif [ -n "$daily" ]; then
    set_prefix="${daily_prefix%/}"; set_when="$daily"
  fi
}

reset_both() {
  docker exec -i "$(cid)" psql -U hhd -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DROP DATABASE IF EXISTS keycloak WITH (FORCE);
CREATE DATABASE keycloak OWNER keycloak;
REVOKE ALL ON DATABASE keycloak FROM PUBLIC;
DROP DATABASE IF EXISTS hhd WITH (FORCE);
CREATE DATABASE hhd OWNER hhd_app;
REVOKE ALL ON DATABASE hhd FROM PUBLIC;
GRANT CONNECT ON DATABASE hhd TO hhd_checker;
SQL
}

restore() {
  local he ke empty
  wait_db
  check_empty hhd "SELECT pg_catalog.to_regclass('public._sqlx_migrations') IS NULL" t '^f$'; he=$empty
  check_empty keycloak "SELECT pg_catalog.count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'" 0 '^[1-9][0-9]*$'; ke=$empty
  if [ "$he" = 0 ] && [ "$ke" = 0 ]; then echo "hhd-backup: both databases have data; restoring nothing"; return 0; fi
  if [ "$he" != "$ke" ]; then echo "HHD_PARTIAL_DATA: exactly one database has data; restoring nothing" >&2; exit 3; fi
  local set_prefix set_when prefix when
  newest
  if [ -z "$set_prefix" ]; then echo "no dump found; starting with an empty database"; return 0; fi
  prefix="$set_prefix"; when="$set_when"
  echo "hhd-backup: restoring $prefix from $when"
  for d in "${dbs[@]}"; do
    if ! aws s3 cp "s3://$bucket/$prefix/$d.dump" - | docker exec -i "$(cid)" pg_restore --exit-on-error --single-transaction -U "${owner[$d]}" -d "$d" 2>>"$errlog"; then
      echo "HHD_RESTORE_FAILED: $prefix/$d.dump; resetting both databases (details: $errlog on the instance)" >&2
      reset_both
      exit 4
    fi
  done
  echo "hhd-backup: restored $prefix"
}

case "$mode" in
  daily) dump "daily/$(date -u +%F)" ;;
  shutdown) dump "shutdown/latest" ;;
  check) check ;;
  restore) restore ;;
  *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac
