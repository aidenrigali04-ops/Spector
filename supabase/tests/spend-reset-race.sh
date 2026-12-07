#!/usr/bin/env bash
# Two-connection race: the owner's confirmed reset of the database spend ledger against a reservation in flight
# (migration 20261207300000_shared_stores.sql, packages/db/src/stores/spend-ledger.ts), against the real
# Postgres that `supabase db start` runs in CI. PGlite has one connection, so this is the only test of it.
#
#   Session one reserves $1 and holds its transaction open ~2s (it holds the ledger row's lock). Session two
#   runs the reset: it must wait for the lock. The reservation's entry is newer than the reset's snapshot, so it
#   survives; the reserved total must still count it ($1), and the reservation must then settle cleanly
#   (spent $0.25, reserved $0). Before the fix the reset zeroed the total and that settle always failed.
#
# The statements below are the store's own (RESERVE_SQL, RESET_SQL, SETTLE_SQL); packages/db/test/shared-stores.test.ts
# fails if they drift. Connects as `postgres` (owner of the tables). Removes its ledger scope when done.
set -euo pipefail

DB_URL="${SPECTOR_RACE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
HOLD_SECONDS=2
RUN="$(date +%s)$$"
SCOPE="race-$RUN"

fail() {
  echo "spend reset race: FAIL: $*" >&2
  exit 1
}

command -v psql >/dev/null || fail "psql is not on PATH"

q() {
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}

now_ms() {
  echo $(($(date +%s%N) / 1000000))
}

read -r -d '' RESERVE_SQL <<'SQL' || true
with won as (
  update public.spend_ledgers
     set reserved_usd = reserved_usd + $3::numeric, updated_at = now()
   where scope = $1 and spent_usd + reserved_usd + $3::numeric <= least(cap_usd, $4::numeric)
  returning scope
)
insert into public.spend_entries (id, scope, key, worst_usd, usd, state, reserved_at_ms, pid)
select $5::uuid, won.scope, $2, $3::numeric, $3::numeric, 'reserved', $6::bigint, $7::int from won
returning id
SQL
read -r -d '' RESET_SQL <<'SQL' || true
with cleared as (
  delete from public.spend_entries where scope = $1 returning state, worst_usd
)
update public.spend_ledgers l
   set spent_usd = 0,
       reserved_usd = l.reserved_usd - coalesce((select sum(worst_usd) from cleared where state = 'reserved'), 0),
       cap_usd = coalesce($2::numeric, l.cap_usd), updated_at = now(),
       history = l.history || jsonb_build_array(jsonb_build_object(
         'at', $3::text, 'event', 'reset', 'capUsd', coalesce($2::numeric, l.cap_usd),
         'spentUsd', l.spent_usd + (select coalesce(sum(worst_usd), 0) from public.spend_entries e
   where e.scope = $1 and e.state = 'reserved' and e.reserved_at_ms < $4::bigint)))
 where l.scope = $1
SQL
read -r -d '' SETTLE_SQL <<'SQL' || true
with from_reserved as (
  update public.spend_entries
     set state = 'settled', key = $3, usd = $4::numeric, settled_at = $5::timestamptz,
         input_tokens = $6, output_tokens = $7, cache_read_tokens = $8, cache_write_tokens = $9
   where id = $1::uuid and scope = $2 and state = 'reserved'
     and exists (select 1 from public.spend_ledgers where scope = $2)
  returning worst_usd
), from_stale as (
  update public.spend_entries
     set state = 'settled', key = $3, usd = $4::numeric, settled_at = $5::timestamptz,
         input_tokens = $6, output_tokens = $7, cache_read_tokens = $8, cache_write_tokens = $9
   where id = $1::uuid and scope = $2 and state = 'stale'
     and exists (select 1 from public.spend_ledgers where scope = $2)
  returning worst_usd
), added as (
  insert into public.spend_entries (id, scope, key, worst_usd, usd, state, reserved_at_ms, pid, settled_at,
                                    input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
  select $1::uuid, $2, $3, $4::numeric, $4::numeric, 'settled', $10::bigint, $11::int, $5::timestamptz, $6, $7, $8, $9
   where exists (select 1 from public.spend_ledgers where scope = $2)
     and not exists (select 1 from public.spend_entries where id = $1::uuid)
  on conflict (id) do nothing
  returning usd
), moved as (
  select (select count(*) from from_reserved) + (select count(*) from from_stale) + (select count(*) from added) as n
)
update public.spend_ledgers l
   set reserved_usd = l.reserved_usd - coalesce((select sum(worst_usd) from from_reserved), 0),
       spent_usd = l.spent_usd - coalesce((select sum(worst_usd) from from_stale), 0) + $4::numeric * (select n from moved),
       updated_at = now()
 where l.scope = $2
returning l.scope
SQL

TMP="$(mktemp -d)"
cleanup() {
  q -c "delete from public.spend_ledgers where scope = '$SCOPE'" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

q -c "insert into public.spend_ledgers (scope, cap_usd) values ('$SCOPE', 100)" >/dev/null
ENTRY="$(q -tA -c "select gen_random_uuid()")"
AT_MS="$(($(date +%s) * 1000))"

# Session one: reserve $1, hold the transaction (and the ledger row's lock), commit.
q >"$TMP/one.log" 2>&1 <<EOF &
begin;
prepare reserve(text, text, numeric, numeric, uuid, bigint, int) as $RESERVE_SQL;
execute reserve('$SCOPE', 'top', 1, 100, '$ENTRY', $AT_MS, 1);
select pg_sleep($HOLD_SECONDS);
commit;
EOF
ONE=$!
sleep 0.5

# Session two: the confirmed reset (cutoff 0: nothing is stale).
START="$(now_ms)"
q >"$TMP/two.log" 2>&1 <<EOF || fail "the reset failed: $(cat "$TMP/two.log")"
prepare reset(text, numeric, text, bigint) as $RESET_SQL;
execute reset('$SCOPE', null, '2026-12-07T00:00:00Z', 0);
EOF
END="$(now_ms)"
wait "$ONE" || fail "session one failed: $(cat "$TMP/one.log")"
[ $((END - START)) -ge 1000 ] || fail "the reset did not wait for the reservation's lock ($((END - START))ms)"

[ "$(q -tA -c "select state from public.spend_entries where id = '$ENTRY'")" = "reserved" ] \
  || fail "the reservation that committed during the reset is not still reserved"
[ "$(q -tA -c "select reserved_usd = 1 and spent_usd = 0 from public.spend_ledgers where scope = '$SCOPE'")" = "t" ] \
  || fail "after the reset the reserved total does not count the surviving reservation: $(q -tA -c "select reserved_usd, spent_usd from public.spend_ledgers where scope = '$SCOPE'")"
echo "spend reset race: the reset waited $((END - START))ms; the reservation made during it is still counted."

# The surviving reservation settles cleanly: its cost is charged.
q >"$TMP/three.log" 2>&1 <<EOF || fail "settling the surviving reservation failed: $(cat "$TMP/three.log")"
prepare settle(uuid, text, text, numeric, text, bigint, bigint, bigint, bigint, bigint, int) as $SETTLE_SQL;
execute settle('$ENTRY', '$SCOPE', 'top', 0.25, '2026-12-07T00:00:01Z', 1, 1, 0, 0, $AT_MS, 1);
EOF
[ "$(q -tA -c "select reserved_usd = 0 and spent_usd = 0.25 from public.spend_ledgers where scope = '$SCOPE'")" = "t" ] \
  || fail "after settling, the totals are wrong: $(q -tA -c "select reserved_usd, spent_usd from public.spend_ledgers where scope = '$SCOPE'")"
echo "spend reset race: the surviving reservation settled; spent \$0.25, reserved \$0."

echo "spend reset race: PASS"
