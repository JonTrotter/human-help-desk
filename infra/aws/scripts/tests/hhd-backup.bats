#!/usr/bin/env bats
# AC-012-27, AC-012-28: hhd-backup with docker and aws stubbed on PATH. State lives in $STUB.

setup() {
  STUB="$(mktemp -d)"; export STUB BACKUP_BUCKET=b HHD_BACKUP_ERRLOG="$STUB/err" HHD_DB_WAIT_SECONDS=1 HHD_DB_WAIT_INTERVAL=0
  mkdir -p "$STUB/bin"
  cat > "$STUB/bin/docker" <<'SH'
#!/bin/bash
echo "docker $*" >> "$STUB/log"
if [ "$1" = ps ]; then
  case "$*" in
    *db-init*) cat "$STUB/init_status" ;;
    *) [ -f "$STUB/no_db" ] || echo cid ;;
  esac
  exit 0
fi
[ "$1" = inspect ] && { echo arn:aws:ecs:task/hhd/1; exit 0; }
shift 2
case "$*" in
  *"pg_isready"*) [ -f "$STUB/not_ready" ] && exit 2; exit 0 ;;
  *"psql -U"*" -tAc"*) [ -f "$STUB/psql_fail" ] && { echo 'psql: error: connection refused' >&2; exit 2; } ;;&
  *"_sqlx_migrations"*) cat "$STUB/hhd_empty" ;;
  *"pg_tables"*) cat "$STUB/kc_tables" ;;
  *"pg_restore --list"*) cat > /dev/null; [ -f "$STUB/unreadable" ] && exit 1; exit 0 ;;
  *"pg_restore"*"-d keycloak"*) cat > /dev/null; [ -f "$STUB/fail_keycloak" ] && { echo 'DETAIL:  Failing row contains (zebra-secret-hash)' >&2; exit 1; }; exit 0 ;;
  *"pg_restore"*) cat > /dev/null; exit 0 ;;
  *"-d postgres"*) cat >> "$STUB/reset" ;;
  *"pg_dump"*) echo dumpdata ;;
esac
SH
  cat > "$STUB/bin/aws" <<'SH'
#!/bin/bash
echo "aws $*" >> "$STUB/log"
[[ "$*" == "s3api list-objects-v2"* ]] && [ -f "$STUB/list_fail" ] && { echo 'An error occurred (SlowDown)' >&2; exit 254; }
case "$*" in
  *"--prefix shutdown/latest/hhd.dump"*) cat "$STUB/shutdown_time" 2>/dev/null || echo None ;;
  *"--prefix daily/ --delimiter"*) cat "$STUB/daily_prefixes" 2>/dev/null || echo None ;;
  *"--prefix daily/"*"hhd.dump"*) cat "$STUB/daily_time" ;;
  "s3 cp s3://"*" -") echo dump ;;
  "s3 cp s3://"*) echo dump > "${@: -1}" ;;
  "s3 cp - "*) cat > /dev/null ;;
esac
SH
  chmod +x "$STUB/bin/"*
  export PATH="$STUB/bin:$PATH"
  echo t > "$STUB/hhd_empty"; echo 0 > "$STUB/kc_tables"; echo "Exited (0) 1 minute ago" > "$STUB/init_status"
  SCRIPT="$BATS_TEST_DIRNAME/../hhd-backup.sh"
}

teardown() { rm -rf "$STUB"; }

@test "ac_012_27_unreadable_dump_fails" {
  touch "$STUB/unreadable"
  run "$SCRIPT" check
  [ "$status" -eq 5 ]
  [[ "$output" == *HHD_DUMP_UNREADABLE* ]]
}

@test "ac_012_27_readable_dumps_pass_the_check" {
  run "$SCRIPT" check
  [ "$status" -eq 0 ]
}

@test "ac_012_28_non_empty_database_is_not_restored" {
  echo f > "$STUB/hhd_empty"; echo 12 > "$STUB/kc_tables"
  run "$SCRIPT" restore
  [ "$status" -eq 0 ]
  [[ "$output" == *"restoring nothing"* ]]
  ! grep -q "pg_restore" "$STUB/log"
}

@test "ac_012_28_one_database_with_data_stops" {
  echo f > "$STUB/hhd_empty"
  run "$SCRIPT" restore
  [ "$status" -eq 3 ]
  [[ "$output" == *HHD_PARTIAL_DATA* ]]
  ! grep -q "pg_restore" "$STUB/log"
}

@test "ac_012_28_newest_dump_wins" {
  echo 2026-12-01T08:00:00+00:00 > "$STUB/shutdown_time"
  printf 'daily/2026-12-02/\tdaily/2026-12-03/\n' > "$STUB/daily_prefixes"
  echo 2026-12-03T07:00:05+00:00 > "$STUB/daily_time"
  run "$SCRIPT" restore
  [ "$status" -eq 0 ]
  [[ "$output" == *"restoring daily/2026-12-03 from 2026-12-03T07:00:05"* ]]
  echo 2026-12-04T08:00:00+00:00 > "$STUB/shutdown_time"
  run "$SCRIPT" restore
  [[ "$output" == *"restoring shutdown/latest from 2026-12-04"* ]]
}

@test "ac_012_28_no_dump_starts_empty" {
  run "$SCRIPT" restore
  [ "$status" -eq 0 ]
  [[ "$output" == *"no dump found; starting with an empty database"* ]]
}

@test "ac_012_28_psql_error_fails_closed" {
  touch "$STUB/psql_fail"
  run "$SCRIPT" restore
  [ "$status" -eq 7 ]
  [[ "$output" == *"HHD_DB_QUERY_FAILED: couldn't check whether hhd is empty"* ]]
  [[ "$output" != *"both databases have data"* ]]
  ! grep -q "pg_restore" "$STUB/log"
  ! grep -q "list-objects-v2" "$STUB/log"
}

@test "ac_012_28_unexpected_query_answer_fails_closed" {
  echo "" > "$STUB/kc_tables"
  run "$SCRIPT" restore
  [ "$status" -eq 7 ]
  [[ "$output" == *"HHD_DB_QUERY_FAILED: unexpected answer checking whether keycloak is empty"* ]]
  [[ "$output" != *"both databases have data"* ]]
}

@test "ac_012_28_s3_listing_error_fails_closed" {
  touch "$STUB/list_fail"
  run "$SCRIPT" restore
  [ "$status" -eq 8 ]
  [[ "$output" == *HHD_LIST_FAILED* ]]
  [[ "$output" != *"no dump found"* ]]
  [[ "$output" != *SlowDown* ]]
  ! grep -q "pg_restore" "$STUB/log"
}

@test "ac_012_28_db_not_running_fails_closed" {
  touch "$STUB/no_db"
  run "$SCRIPT" restore
  [ "$status" -eq 6 ]
  [[ "$output" == *HHD_DB_NOT_READY* ]]
  [[ "$output" != *"both databases have data"* ]]
  ! grep -q -- "-tAc" "$STUB/log"
}

@test "ac_012_28_db_not_ready_fails_closed" {
  touch "$STUB/not_ready"
  run "$SCRIPT" restore
  [ "$status" -eq 6 ]
  [[ "$output" == *HHD_DB_NOT_READY* ]]
  ! grep -q -- "-tAc" "$STUB/log"
}

@test "ac_012_28_db_init_not_finished_fails_closed" {
  echo "Up 5 seconds" > "$STUB/init_status"
  run "$SCRIPT" restore
  [ "$status" -eq 6 ]
  [[ "$output" == *"HHD_DB_NOT_READY: db isn't accepting connections or db-init hasn't exited 0"* ]]
  ! grep -q -- "-tAc" "$STUB/log"
}

@test "ac_012_28_db_init_failure_fails_closed" {
  echo "Exited (3) 1 minute ago" > "$STUB/init_status"
  run "$SCRIPT" restore
  [ "$status" -eq 6 ]
  [[ "$output" == *"HHD_DB_NOT_READY: db-init failed"* ]]
  ! grep -q -- "-tAc" "$STUB/log"
}

@test "ac_012_28_db_init_checked_in_the_db_task" {
  run "$SCRIPT" restore
  [ "$status" -eq 0 ]
  grep -q -- "--filter label=com.amazonaws.ecs.container-name=db-init --filter label=com.amazonaws.ecs.task-arn=arn:aws:ecs:task/hhd/1" "$STUB/log"
}

@test "ac_012_28_stack_waits_for_db_before_restore" {
  cat > "$STUB/bin/aws" <<'SH'
#!/bin/bash
echo "aws $*" >> "$STUB/log"
case "$*" in
  "ec2 describe-instances"*) echo i-0123456789abcdef0 ;;
  "ecs wait services-stable --cluster hhd --services db") exit 255 ;;
esac
SH
  chmod +x "$STUB/bin/aws"
  run "$BATS_TEST_DIRNAME/../stack.sh" restore
  [ "$status" -eq 1 ]
  [[ "$output" == *HHD_DB_NOT_STABLE* ]]
  ! grep -q "ssm send-command" "$STUB/log"
}

@test "ac_012_28_failed_restore_leaves_database_empty" {
  echo 2026-12-04T08:00:00+00:00 > "$STUB/shutdown_time"
  touch "$STUB/fail_keycloak"
  run "$SCRIPT" restore
  [ "$status" -eq 4 ]
  [[ "$output" == *"HHD_RESTORE_FAILED: shutdown/latest/keycloak.dump"* ]]
  grep -q -- "--exit-on-error --single-transaction" "$STUB/log"
}

@test "ac_012_28_second_database_failure_resets_first" {
  echo 2026-12-04T08:00:00+00:00 > "$STUB/shutdown_time"
  touch "$STUB/fail_keycloak"
  run "$SCRIPT" restore
  grep -q "DROP DATABASE IF EXISTS hhd" "$STUB/reset"
  grep -q "CREATE DATABASE keycloak" "$STUB/reset"
  grep -q "REVOKE ALL ON DATABASE hhd FROM PUBLIC" "$STUB/reset"
  grep -q "GRANT CONNECT ON DATABASE hhd TO hhd_checker" "$STUB/reset"
  grep -q "REVOKE ALL ON DATABASE keycloak FROM PUBLIC" "$STUB/reset"
}

@test "ac_012_31_restore_runs_as_owner" {
  echo 2026-12-04T08:00:00+00:00 > "$STUB/shutdown_time"
  run "$SCRIPT" restore
  [ "$status" -eq 0 ]
  grep -q -- "pg_restore --exit-on-error --single-transaction -U hhd_app -d hhd" "$STUB/log"
  grep -q -- "pg_restore --exit-on-error --single-transaction -U keycloak -d keycloak" "$STUB/log"
  ! grep -q -- "pg_restore .*-U hhd -d" "$STUB/log"
}

@test "ac_012_31_superuser_never_queries_inside_owned_databases" {
  run "$SCRIPT" restore
  grep -q -- "-e PGOPTIONS=-c search_path=pg_catalog cid psql -U hhd_app -d hhd -tAc SELECT pg_catalog.to_regclass" "$STUB/log"
  grep -q -- "-e PGOPTIONS=-c search_path=pg_catalog cid psql -U keycloak -d keycloak -tAc SELECT pg_catalog.count(\*) FROM pg_catalog.pg_tables" "$STUB/log"
  ! grep -E -- "psql -U hhd -d (hhd|keycloak)" "$STUB/log"
}

@test "ac_012_31_restore_errors_stay_off_the_log" {
  echo 2026-12-04T08:00:00+00:00 > "$STUB/shutdown_time"
  touch "$STUB/fail_keycloak"
  run "$SCRIPT" restore
  [ "$status" -eq 4 ]
  [[ "$output" != *zebra-secret-hash* ]]
  grep -q zebra-secret-hash "$STUB/err"
  [ "$(stat -c %a "$STUB/err")" = 600 ]
}

@test "ac_012_31_stack_prints_only_backup_status_lines" {
  cat > "$STUB/bin/aws" <<'SH'
#!/bin/bash
case "$*" in
  "ec2 describe-instances"*) echo i-0123456789abcdef0 ;;
  "ssm send-command"*) echo cmd-1 ;;
  "ssm wait"*) exit 1 ;;
  *"--query StandardOutputContent"*) printf 'hhd-backup: restoring shutdown/latest from 2026-12-04
' ;;
  *"--query StandardErrorContent"*) printf 'pg_restore: error: COPY failed
DETAIL:  Failing row contains (zebra-secret-hash)
HHD_RESTORE_FAILED: shutdown/latest/keycloak.dump; resetting both databases
' ;;
  *"--query Status"*) echo Failed ;;
esac
SH
  chmod +x "$STUB/bin/aws"
  run "$BATS_TEST_DIRNAME/../stack.sh" restore
  [ "$status" -eq 1 ]
  [[ "$output" == *"hhd-backup: restoring shutdown/latest"* ]]
  [[ "$output" == *"HHD_RESTORE_FAILED: shutdown/latest/keycloak.dump"* ]]
  [[ "$output" == *"HHD_HHD-RESTORE_FAILED"* ]]
  [[ "$output" != *zebra-secret-hash* ]]
  [[ "$output" != *"COPY failed"* ]]
}

@test "ac_012_31_dumps_run_as_owner" {
  run "$SCRIPT" shutdown
  [ "$status" -eq 0 ]
  grep -q -- "pg_dump -Fc -U hhd_app -d hhd" "$STUB/log"
  grep -q -- "pg_dump -Fc -U keycloak -d keycloak" "$STUB/log"
  ! grep -q -- "pg_dump -Fc -U hhd -d" "$STUB/log"
}
