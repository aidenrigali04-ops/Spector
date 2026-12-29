#!/usr/bin/env bash
# Two connections on one share of a matter (migration 20261228001562_viewer_level_on.sql), against the real
# Postgres that `supabase db start` runs in CI. PGlite has one connection, so this is the only test of a share
# being narrowed to view only while its holder is saving.
#
#   1. The holder has saved a task and not yet committed when the lead narrows the share. Neither waits for the
#      other: the save stands, as one made just before, and the holder's next one is refused.
#   2. The lead narrows the share while holding the same task. The holder's save waits for it, then is refused,
#      though the share let them work on the matter when they pressed Save.
#   3. Two people change one share at once. The second waits, then is told it has changed; one share is left.
#
# Connects as `postgres` and signs each session in as a member, as the app does. The test people, firm, client and
# matters stay, because the audit log is append-only and a firm with audit lines cannot be deleted.
set -euo pipefail

DB_URL="${SPECTOR_RACE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
HOLD_SECONDS=2
RUN="$(date +%s)$$"

fail() {
  echo "share-narrowed race: FAIL: $*" >&2
  exit 1
}

command -v psql >/dev/null || fail "psql is not on PATH"

q() {
  psql "$DB_URL" -X -q -tA -v ON_ERROR_STOP=1 "$@"
}

now_ms() {
  python3 -c 'import time; print(int(time.time() * 1000))'
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

person() {
  q -c "insert into auth.users (id, email) values (gen_random_uuid(), '$1-$RUN@example.com') returning id"
}
LEAD="$(person lead)"
ADMIN="$(person admin)"
HOLDER="$(person holder)"
FIRM="$(q -c "insert into public.workspaces (kind, name, created_by) values ('org', 'Share race firm $RUN', '$LEAD') returning id")"
q -c "insert into public.workspace_members (workspace_id, user_id, role)
      values ('$FIRM', '$LEAD', 'owner'), ('$FIRM', '$ADMIN', 'admin'), ('$FIRM', '$HOLDER', 'attorney') on conflict do nothing"
CLIENT="$(q -c "insert into public.clients (workspace_id, name, kind, status, created_by) values ('$FIRM', 'Share race client $RUN', 'organization', 'client', '$LEAD') returning id")"
[ -n "$LEAD" ] && [ -n "$HOLDER" ] && [ -n "$FIRM" ] && [ -n "$CLIENT" ] || fail "could not create the test people, firm and client"

# One transaction as a member: `as WHO SQL [SQL that runs before the commit]`.
as() {
  echo "begin; select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true); set local role authenticated; $2; ${3:-} commit;"
}

# A matter the holder has been shared to work on, with a task on it: sets MATTER, TASK and SHARE.
matter() {
  MATTER="$(q -c "insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ('$FIRM', '$CLIENT', 'Share race $1 $RUN', 'team', '$LEAD', '$LEAD') returning id")"
  TASK="$(q -c "insert into public.tasks (workspace_id, matter_id, title, assignee_id, created_by) values ('$FIRM', '$MATTER', 'As it was', '$HOLDER', '$LEAD') returning id")"
  q -c "$(as "$LEAD" "select public.share_matter('$MATTER', '$HOLDER')")" >/dev/null
  SHARE="$(live_share id)"
}
live_share() {
  q -c "select $1 from public.access_grants where matter_id = '$MATTER' and grantee_id = '$HOLDER' and revoked_at is null"
}
title() {
  q -c "select title from public.tasks where id = '$TASK'"
}
retitle() {
  echo "update public.tasks set title = '$1' where id = '$TASK'"
}
level() {
  echo "select public.set_share_level('$SHARE', '$1')"
}

# Session one does its work and holds its transaction open; session two starts meanwhile.
race() {
  q -c "$1" >"$TMP/one.log" 2>&1 &
  local one=$! start end
  sleep 0.7
  start="$(now_ms)"
  set +e
  q -v VERBOSITY=verbose -c "$2" >"$TMP/two.log" 2>&1
  TWO_RC=$?
  set -e
  end="$(now_ms)"
  wait "$one" || fail "session one failed: $(cat "$TMP/one.log")"
  TWO_MS=$((end - start))
  TWO_OUT="$(cat "$TMP/two.log")"
}
HOLD="select pg_sleep($HOLD_SECONDS);"
refused_view_only() {
  echo "$1" | grep -q "42501" && echo "$1" | grep -q "You can view this matter, not change it"
}

# 1. Saved first, narrowed while that isn't committed yet.
matter one
race "$(as "$HOLDER" "$(retitle "Saved in time")" "$HOLD")" "$(as "$LEAD" "$(level viewer)")"
[ "$TWO_RC" -eq 0 ] || fail "the lead could not narrow the share: $TWO_OUT"
[ "$TWO_MS" -lt 1000 ] || fail "the lead waited ${TWO_MS}ms for the holder's save"
[ "$(live_share level)" = "viewer" ] || fail "the share isn't view only"
[ "$(title)" = "Saved in time" ] || fail "the save made before the share was narrowed was lost"
set +e
NEXT="$(q -v VERBOSITY=verbose -c "$(as "$HOLDER" "$(retitle "Too late")")" 2>&1)"
NEXT_RC=$?
set -e
[ "$NEXT_RC" -ne 0 ] && refused_view_only "$NEXT" || fail "the next save was not refused as view only: $NEXT"
echo "share-narrowed race: saved first: narrowed in ${TWO_MS}ms, the save stands, the next one is refused."

# 2. Narrowed while the holder's save waits for the same task.
matter two
race "$(as "$LEAD" "$(retitle "Changed by the lead"); $(level viewer)" "$HOLD")" "$(as "$HOLDER" "$(retitle "Too late")")"
[ "$TWO_RC" -ne 0 ] || fail "a save that waited out the narrowing went through"
refused_view_only "$TWO_OUT" || fail "the save failed, but not as view only: $TWO_OUT"
[ "$TWO_MS" -ge 800 ] || fail "the save did not wait for the lead (${TWO_MS}ms)"
[ "$(title)" = "Changed by the lead" ] || fail "the holder's words were kept"
echo "share-narrowed race: narrowed first: the save waited ${TWO_MS}ms, then was refused."

# 3. Two people change the same share at once.
matter three
race "$(as "$LEAD" "$(level viewer)" "$HOLD")" "$(as "$ADMIN" "$(level viewer)")"
[ "$TWO_RC" -ne 0 ] || fail "both changes went through"
echo "$TWO_OUT" | grep -q "This share has changed or ended" || fail "the second change failed, but not because the share had changed: $TWO_OUT"
[ "$TWO_MS" -ge 800 ] || fail "the second change did not wait for the first (${TWO_MS}ms)"
[ "$(live_share "count(*) || ' ' || min(level)")" = "1 viewer" ] || fail "expected one share, to view: $(live_share "count(*) || ' ' || min(level)")"
echo "share-narrowed race: two changes: the second waited ${TWO_MS}ms, then was told it had changed."

echo "share-narrowed race: PASS"
