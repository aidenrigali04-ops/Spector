#!/usr/bin/env bash
# Ten people pressing "Fill" on one document at the same moment, over ten connections
# (`public.claim_review_questions`), and ten accepting its suggestion (`public.accept_review_suggestion`), against the
# real Postgres that `supabase db start` runs in CI. PGlite has one connection, so this is the only test of either race.
#
#   1. Ten sessions wait on one lock; when it opens, each claims the same three questions. Each question goes to one of
#      them, so the model is asked about it once.
#   2. The same with a suggestion ready to accept: one becomes the answer, and nine are told somebody answered.
#
# Connects as `postgres` and signs each session in as a member, as the app does. The test person, firm and matter stay,
# because the audit log is append-only and a firm with audit lines cannot be deleted.
set -euo pipefail

DB_URL="${SPECTOR_RACE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
MANY=10
RUN="$(date +%s)$$"

fail() {
  echo "review claim race: FAIL: $*" >&2
  exit 1
}

command -v psql >/dev/null || fail "psql is not on PATH"

q() {
  psql "$DB_URL" -X -q -tA -v ON_ERROR_STOP=1 "$@"
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

LEAD="$(q -c "insert into auth.users (id, email) values (gen_random_uuid(), 'claims-$RUN@example.com') returning id")"
FIRM="$(q -c "insert into public.workspaces (kind, name, created_by) values ('org', 'Claim race firm $RUN', '$LEAD') returning id")"
q -c "insert into public.workspace_members (workspace_id, user_id, role) values ('$FIRM', '$LEAD', 'owner') on conflict do nothing"
CLIENT="$(q -c "insert into public.clients (workspace_id, name, kind, status, created_by) values ('$FIRM', 'Claim race client $RUN', 'organization', 'client', '$LEAD') returning id")"
MATTER="$(q -c "insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ('$FIRM', '$CLIENT', 'Claim race $RUN', 'team', '$LEAD', '$LEAD') returning id")"

# One transaction as the firm's owner.
as_lead() {
  echo "begin; select set_config('request.jwt.claims', '{\"sub\":\"$LEAD\",\"role\":\"authenticated\"}', true) \\g /dev/null
set local role authenticated; $1; commit;"
}

FILE="$(as_lead "insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
  values ('$MATTER', 'Claim race.pdf', repeat('a', 64), 1000, 'application/pdf', '', '$LEAD') returning id" | q)"
PAGE="$(q -c "insert into public.evidence_pages (file_id, page_no, text, text_source, quality) values ('$FILE', 1, 'Governed by the laws of Delaware.', 'layer', 'ok') returning id")"
TABLE="$(as_lead "insert into public.review_tables (matter_id, workspace_id, name) values ('$MATTER', '$FIRM', 'Claim race') returning id" | q)"
ROW="$(as_lead "insert into public.review_rows (table_id, file_id, workspace_id, matter_id, file_sha256) values ('$TABLE', '$FILE', '$FIRM', '$MATTER', repeat('0', 64)) returning id" | q)"
COLUMNS=()
for i in 1 2 3; do
  COLUMNS+=("$(as_lead "insert into public.review_columns (table_id, question, answer_type) values ('$TABLE', 'Question $i', 'text') returning id" | q)")
done
[ -n "$PAGE" ] && [ -n "$ROW" ] && [ "${#COLUMNS[@]}" = 3 ] || fail "could not create the test table"

# Runs ten sessions at once: each waits at one gate, held until all ten are there. `$1` prints a session's statement.
at_once() {
  local gate=$((RANDOM * 32768 + RANDOM)) keeper i
  local pids=()
  q >"$TMP/gate.log" 2>&1 <<EOF &
select pg_advisory_lock($gate) \g /dev/null
do \$\$
declare waiting integer;
begin
  for i in 1..300 loop
    select count(*) into waiting from pg_locks l where l.locktype = 'advisory' and l.classid = 0 and l.objid = $gate::oid and not l.granted;
    if waiting = $MANY then return; end if;
    perform pg_sleep(0.1);
  end loop;
  raise exception 'only % sessions came to the gate', waiting;
end \$\$;
EOF
  keeper=$!
  sleep 0.5
  for i in $(seq "$MANY"); do
    { echo "select pg_advisory_lock_shared($gate) \\g /dev/null"; "$1" "$i"; } | q >"$TMP/$i.log" 2>&1 &
    pids+=($!)
  done
  wait "$keeper" || fail "the gate: $(cat "$TMP/gate.log")"
  for i in $(seq "$MANY"); do
    wait "${pids[$((i - 1))]}" || fail "session $i: $(cat "$TMP/$i.log")"
  done
}

# Each session names the questions in another order, and holds its transaction open a moment.
claim() {
  local first=$(($1 % 3))
  as_lead "select claim_review_questions from public.claim_review_questions('$ROW',
    array['${COLUMNS[$first]}', '${COLUMNS[$(((first + 1) % 3))]}', '${COLUMNS[$(((first + 2) % 3))]}']::uuid[], gen_random_uuid());
    select pg_sleep(0.1) \\g /dev/null
    select 1 where false"
}
at_once claim
GIVEN="$(for i in $(seq "$MANY"); do cat "$TMP/$i.log"; done | sed '/^$/d' | sort)"
[ "$GIVEN" = "$(printf '%s\n' "${COLUMNS[@]}" | sort)" ] || fail "the three questions were not given out once each: $GIVEN"
[ "$(q -c "select count(*) from public.review_suggestions where row_id = '$ROW'")" = 3 ] || fail "there are not three claims"
echo "review claim race: $MANY sessions asked for three questions at once, and each was given out once."

for claimed in $(q -c "select distinct claim from public.review_suggestions where row_id = '$ROW'"); do
  q -c "select private.save_review_suggestions('$claimed', 'race', '{1}', '{}', 1, (
    select jsonb_agg(jsonb_build_object('column', column_id, 'answer', 'Delaware', 'page', '$PAGE', 'revision', 1, 'start', 24, 'end', 32, 'quote', 'Delaware'))
    from public.review_suggestions where claim = '$claimed'))" >/dev/null
done
SUGGESTION="$(q -c "select id from public.review_suggestions where column_id = '${COLUMNS[0]}' and status = 'suggested' and source_quote = 'Delaware'")"
[ -n "$SUGGESTION" ] || fail "the suggestion was not written"

accept() {
  as_lead "select public.accept_review_suggestion('$SUGGESTION', 'Answer of session $1')"
}
at_once accept
SAID="$(for i in $(seq "$MANY"); do cat "$TMP/$i.log"; done | sed '/^$/d' | sort | uniq -c | tr -s ' ' | tr '\n' ';')"
[ "$SAID" = " 1 accepted; $((MANY - 1)) answered;" ] || fail "one should be accepted and the rest told it is answered: $SAID"
[ "$(q -c "select count(*) from public.review_cells where column_id = '${COLUMNS[0]}'")" = 1 ] || fail "there is not one answer"
echo "review claim race: $MANY sessions accepted one suggestion at once, and one became the answer."

echo "review claim race: PASS"
