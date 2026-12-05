#!/bin/bash
# hhd-backup daily|shutdown|check|restore (AC-012-26 to AC-012-28). Runs on the instance, as the instance role.
# Needs BACKUP_BUCKET. Exit codes: 3 one database has data, 4 restore failed, 5 dump missing or unreadable.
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

hhd_empty() { [ "$(psql_q hhd "SELECT pg_catalog.to_regclass('public._sqlx_migrations') IS NULL")" = "t" ]; }
kc_empty() { [ "$(psql_q keycloak "SELECT pg_catalog.count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'")" = "0" ]; }

# Prints "<prefix> <LastModified>" for the newest complete dump set, or nothing.
newest() {
  local shut daily_prefix daily
  shut="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix shutdown/latest/hhd.dump --query 'Contents[0].LastModified' --output text 2>/dev/null || true)"
  daily_prefix="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix daily/ --delimiter / --query 'CommonPrefixes[].Prefix' --output text 2>/dev/null | tr '\t' '\n' | grep -v '^None$' | sort | tail -n1 || true)"
  daily=""
  if [ -n "$daily_prefix" ]; then
    daily="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix "${daily_prefix}hhd.dump" --query 'Contents[0].LastModified' --output text 2>/dev/null || true)"
  fi
  [ "$shut" = "None" ] && shut=""
  [ "$daily" = "None" ] && daily=""
  if [ -n "$shut" ] && { [ -z "$daily" ] || [[ "$shut" > "$daily" ]]; }; then
    echo "shutdown/latest $shut"
  elif [ -n "$daily" ]; then
    echo "${daily_prefix%/} $daily"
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
  local he=0 ke=0
  hhd_empty && he=1
  kc_empty && ke=1
  if [ "$he" = 0 ] && [ "$ke" = 0 ]; then echo "hhd-backup: both databases have data; restoring nothing"; return 0; fi
  if [ "$he" != "$ke" ]; then echo "HHD_PARTIAL_DATA: exactly one database has data; restoring nothing" >&2; exit 3; fi
  local set prefix when
  set="$(newest)"
  if [ -z "$set" ]; then echo "no dump found; starting with an empty database"; return 0; fi
  prefix="${set% *}"; when="${set#* }"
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
