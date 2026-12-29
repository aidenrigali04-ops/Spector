#!/usr/bin/env bash
# Ten invoices finalized at the same moment, over ten connections (`public.invoice_finalize`), against the real
# Postgres that `supabase db start` runs in CI. PGlite has one connection, so this is the only test of the numbers'
# counter under its lock.
#
#   1. A new firm has ten drafts and no invoice yet. Ten sessions wait on one lock; when it opens, each finalizes its
#      own draft. The ten numbers are 0001 to 0010, each used once.
#   2. One is voided and keeps its number; the next invoice takes 0011.
#
# Connects as `postgres` and signs each session in as a member, as the app does. The test person, firm, client and
# invoices stay, because the audit log is append-only and a firm with audit lines cannot be deleted.
set -euo pipefail

DB_URL="${SPECTOR_RACE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
MANY=10
GATE=$((RANDOM * 32768 + RANDOM))
RUN="$(date +%s)$$"

fail() {
  echo "invoice number race: FAIL: $*" >&2
  exit 1
}

command -v psql >/dev/null || fail "psql is not on PATH"

q() {
  psql "$DB_URL" -X -q -tA -v ON_ERROR_STOP=1 "$@"
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

LEAD="$(q -c "insert into auth.users (id, email) values (gen_random_uuid(), 'numbers-$RUN@example.com') returning id")"
FIRM="$(q -c "insert into public.workspaces (kind, name, created_by) values ('org', 'Number race firm $RUN', '$LEAD') returning id")"
q -c "insert into public.workspace_members (workspace_id, user_id, role) values ('$FIRM', '$LEAD', 'owner') on conflict do nothing"
CLIENT="$(q -c "insert into public.clients (workspace_id, name, kind, status, created_by) values ('$FIRM', 'Number race client $RUN', 'organization', 'client', '$LEAD') returning id")"
MATTER="$(q -c "insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ('$FIRM', '$CLIENT', 'Number race $RUN', 'team', '$LEAD', '$LEAD') returning id")"
[ -n "$LEAD" ] && [ -n "$FIRM" ] && [ -n "$CLIENT" ] && [ -n "$MATTER" ] || fail "could not create the test person, firm, client and matter"

# One transaction as the firm's owner.
as_lead() {
  echo "begin; select set_config('request.jwt.claims', '{\"sub\":\"$LEAD\",\"role\":\"authenticated\"}', true) \\g /dev/null
set local role authenticated; $1; commit;"
}

# A draft with one line on it: prints its id.
draft() {
  local id
  id="$(as_lead "select id from public.invoice_create_draft('$MATTER')" | q)"
  as_lead "select id from public.invoice_save_draft('$id', (select version from public.invoices where id = '$id'), null,
    '[{\"kind\":\"flat_fee\",\"description\":\"Number race\",\"quantity\":1,\"rate_cents\":10000}]'::jsonb)" | q >/dev/null
  echo "$id"
}
finalize() {
  as_lead "select number from public.invoice_finalize('$1', gen_random_uuid(), (select version from public.invoices where id = '$1'))"
}

DRAFTS=()
for _ in $(seq "$MANY"); do DRAFTS+=("$(draft)"); done
[ "$(q -c "select count(*) from public.invoices where workspace_id = '$FIRM' and status = 'draft'")" = "$MANY" ] || fail "the $MANY drafts are not there"

# The gate: held until all ten sessions wait at it.
q >"$TMP/gate.log" 2>&1 <<EOF &
select pg_advisory_lock($GATE) \g /dev/null
do \$\$
declare waiting integer;
begin
  for i in 1..300 loop
    select count(*) into waiting from pg_locks l where l.locktype = 'advisory' and l.classid = 0 and l.objid = $GATE::oid and not l.granted;
    if waiting = $MANY then return; end if;
    perform pg_sleep(0.1);
  end loop;
  raise exception 'only % sessions came to the gate', waiting;
end \$\$;
EOF
GATEKEEPER=$!
sleep 0.5

PIDS=()
for i in $(seq 0 $((MANY - 1))); do
  { echo "select pg_advisory_lock_shared($GATE) \\g /dev/null"; finalize "${DRAFTS[$i]}"; } | q >"$TMP/$i.log" 2>&1 &
  PIDS+=($!)
done
wait "$GATEKEEPER" || fail "the gate: $(cat "$TMP/gate.log")"
for i in $(seq 0 $((MANY - 1))); do
  wait "${PIDS[$i]}" || fail "session $i could not finalize: $(cat "$TMP/$i.log")"
done

sequences() {
  q -c "select string_agg(number_sequence::text, ',' order by number_sequence) from public.invoices where workspace_id = '$FIRM' and number is not null"
}
[ "$(sequences)" = "$(seq -s, "$MANY" | sed 's/,$//')" ] || fail "the numbers are not 1 to $MANY: $(sequences)"
[ "$(q -c "select count(distinct number) from public.invoices where workspace_id = '$FIRM' and status = 'open'")" = "$MANY" ] || fail "a number was used twice"
echo "invoice number race: $MANY invoices finalized at once took the numbers $(sequences)."

VOIDED="${DRAFTS[3]}"
BEFORE="$(q -c "select number from public.invoices where id = '$VOIDED'")"
as_lead "select id from public.invoice_void('$VOIDED', 'Number race')" | q >/dev/null
[ "$(q -c "select status || ' ' || number from public.invoices where id = '$VOIDED'")" = "void $BEFORE" ] || fail "the voided invoice lost its number"
NEXT="$(draft)"
finalize "$NEXT" | q >/dev/null
[ "$(q -c "select number_sequence from public.invoices where id = '$NEXT'")" = "$((MANY + 1))" ] || fail "the next invoice did not take $((MANY + 1)): $(sequences)"
echo "invoice number race: $BEFORE was voided and keeps its number; the next invoice took $((MANY + 1))."

echo "invoice number race: PASS"
