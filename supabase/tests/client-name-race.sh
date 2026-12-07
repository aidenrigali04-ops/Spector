#!/usr/bin/env bash
# Two-connection race on the client-name lock (migration 20261206900200_client_name_lock.sql), against the
# real Postgres that `supabase db start` runs in CI. PGlite has one connection, so this is the only test of
# the lock actually serialising two sessions.
#
#   1. Session one inserts a client and holds its transaction open ~2s; session two inserts the same name in
#      another letter case in the same firm. Session two must wait, then fail with 23505, and exactly one row
#      must exist.
#   2. The same with a different name: session two must not wait, and both rows must exist.
#
# Connects as `postgres` (owner of the tables, so row-level security does not apply; the trigger still
# runs). Cleans up its clients; the throwaway user, firm and their audit lines stay, because the audit log is
# append-only and a firm with audit lines cannot be deleted.
set -euo pipefail

DB_URL="${SPECTOR_RACE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
HOLD_SECONDS=2
RUN="$(date +%s)$$"

fail() {
  echo "client-name race: FAIL: $*" >&2
  exit 1
}

command -v psql >/dev/null || fail "psql is not on PATH"

q() {
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}

now_ms() {
  echo $(($(date +%s%N) / 1000000))
}

TMP="$(mktemp -d)"
FIRM_ID=""
cleanup() {
  if [ -n "$FIRM_ID" ]; then
    q -c "delete from public.clients where workspace_id = '$FIRM_ID'" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

USER_ID="$(q -tA -c "with u as (insert into auth.users (id, email) values (gen_random_uuid(), 'race-$RUN@example.com') returning id) select id from u")"
FIRM_ID="$(q -tA -c "with w as (insert into public.workspaces (kind, name, created_by) values ('org', 'Race firm $RUN', '$USER_ID') returning id) select id from w")"
[ -n "$USER_ID" ] && [ -n "$FIRM_ID" ] || fail "could not create the test user and firm"

insert_sql() {
  echo "insert into public.clients (workspace_id, name, kind, created_by) values ('$FIRM_ID', '$1', 'organization', '$USER_ID')"
}

count_named() {
  q -tA -c "select count(*) from public.clients where workspace_id = '$FIRM_ID' and lower(name) = lower('$1')"
}

# Session one: insert, hold the transaction open, commit. Session two starts once session one has inserted.
race() {
  local first="$1" second="$2"
  q -c "begin; $(insert_sql "$first"); select pg_sleep($HOLD_SECONDS); commit;" >"$TMP/one.log" 2>&1 &
  local one=$!
  sleep 0.5
  local start end rc
  start="$(now_ms)"
  set +e
  q -v VERBOSITY=verbose -c "$(insert_sql "$second")" >"$TMP/two.log" 2>&1
  rc=$?
  set -e
  end="$(now_ms)"
  wait "$one" || fail "session one failed: $(cat "$TMP/one.log")"
  TWO_RC=$rc
  TWO_MS=$((end - start))
  TWO_OUT="$(cat "$TMP/two.log")"
}

# 1. Same name, other case: session two waits for session one, then sees its row and is refused.
race "Race Client $RUN" "RACE client $RUN"
[ "$TWO_RC" -ne 0 ] || fail "session two created a duplicate name (it did not wait on the lock or did not see the committed row)"
echo "$TWO_OUT" | grep -q "23505" || fail "session two failed, but not with unique_violation (23505): $TWO_OUT"
echo "$TWO_OUT" | grep -q "already exists" || fail "session two's error is not the client-name message: $TWO_OUT"
[ "$TWO_MS" -ge 1000 ] || fail "session two did not wait for session one (${TWO_MS}ms)"
[ "$(count_named "Race Client $RUN")" = "1" ] || fail "expected exactly one 'Race Client $RUN' row"
echo "client-name race: same name: session two waited ${TWO_MS}ms, then was refused with 23505; one row."

# 2. Different names: session two does not wait.
race "Alpha Client $RUN" "Beta Client $RUN"
[ "$TWO_RC" -eq 0 ] || fail "session two could not create a different name: $TWO_OUT"
[ "$TWO_MS" -lt 1000 ] || fail "session two waited ${TWO_MS}ms for a different name"
[ "$(count_named "Alpha Client $RUN")" = "1" ] && [ "$(count_named "Beta Client $RUN")" = "1" ] || fail "expected one Alpha and one Beta row"
echo "client-name race: different names: session two took ${TWO_MS}ms; both rows exist."

echo "client-name race: PASS"
