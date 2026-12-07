#!/usr/bin/env bash
# Diagnostic, not a gate (CI runs it with continue-on-error): which call shape crashes the Supabase image's backend.
# CI saw signal 11 on `select private.record_work(null, ...)` sent as `authenticated` (who may not execute it), in a
# backend that had earlier hit errors inside record_work as the server and a refused insert as `authenticated`.
# Each probe runs in a fresh session; after each it prints whether the server crashed and waits for recovery.
set -uo pipefail

c="$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n 1)"
[ -n "$c" ] || { echo "no supabase_db container"; exit 0; }

crashes() { docker logs "$c" 2>&1 | grep -c "terminated by signal" || true; }
ready() { for _ in $(seq 1 60); do docker exec "$c" pg_isready -U postgres -q && return 0; sleep 1; done; return 1; }
sql() { docker exec -i "$c" psql -U postgres -X -q -v ON_ERROR_STOP=0 2>&1; }

CALL="select private.record_work(null, null, null, 'compose', 'top', 1, 1, 0, 9.99, 1, false, 'ok', now())"
AS_MEMBER="begin; set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);"
INSERT="insert into public.ai_work_log (workspace_id, member_id, purpose, tier, outcome, at) values (gen_random_uuid(), gen_random_uuid(), 'compose', 'top', 'ok', now());"
# As the server, with no firm set: record_work raises inside its own body (an error in a security-definer function).
SERVER_ERRORS="$CALL; $CALL; $CALL;"

probe() {
  local name="$1" body="$2" before after
  before="$(crashes)"
  echo "== probe $name"
  printf '%s\n' "$body" | sql | grep -E "ERROR|FATAL|server closed|connection" | head -n 6
  sleep 2
  after="$(crashes)"
  if [ "$after" != "$before" ]; then echo "   -> CRASHED"; else echo "   -> server alive"; fi
  ready || echo "   -> server did not come back"
}

docker exec "$c" psql -U postgres -X -A -t -c "select extname || ' ' || extversion from pg_extension order by 1" 2>&1 | tr '\n' ' '
echo
for g in shared_preload_libraries session_preload_libraries plpgsql_check.mode plpgsql_check.profiler pgaudit.log auto_explain.log_min_duration plan_filter.statement_cost_limit; do
  printf '%s = ' "$g"; docker exec "$c" psql -U postgres -X -A -t -c "show $g" 2>&1 | head -n 1
done

probe "A  member calls record_work, simple protocol, fresh session" "$AS_MEMBER $CALL; rollback;"
probe "A2 member calls record_work, extended protocol, fresh session" "$AS_MEMBER
$CALL \\bind \\g
rollback;"
probe "B  member's refused insert, then the call" "$AS_MEMBER $INSERT rollback; $AS_MEMBER $CALL; rollback;"
probe "C  errors inside record_work as the server, then the member's call" "$SERVER_ERRORS $AS_MEMBER $CALL; rollback;"
probe "D  server errors, refused insert, then the call, extended (the CI order)" "$SERVER_ERRORS $AS_MEMBER $INSERT rollback; $AS_MEMBER
$CALL \\bind \\g
rollback;"
# Since 20261207500000 members may execute record_work and it refuses them itself, so A-D should stay alive.
# E-G ask whether ANY call refused for a missing EXECUTE grant crashes the image (public.rls_auto_enable, which
# hosted projects expose over /rest/v1/rpc with EXECUTE revoked, is that shape).
printf '%s\n' "create or replace function public.probe_denied_sql() returns int language sql as 'select 1';
create or replace function public.probe_denied_plpgsql() returns int language plpgsql security definer set search_path = '' as 'begin return 1; end';
revoke all on function public.probe_denied_sql() from public, anon, authenticated;
revoke all on function public.probe_denied_plpgsql() from public, anon, authenticated;" | sql >/dev/null
probe "E  member calls a denied plain sql function" "$AS_MEMBER select public.probe_denied_sql(); rollback;"
probe "F  member calls a denied plpgsql security definer function" "$AS_MEMBER select public.probe_denied_plpgsql(); rollback;"
probe "G  anon calls a denied plpgsql security definer function" "begin; set local role anon; select public.probe_denied_plpgsql(); rollback;"
printf '%s\n' "drop function public.probe_denied_sql(); drop function public.probe_denied_plpgsql();" | sql >/dev/null
exit 0
