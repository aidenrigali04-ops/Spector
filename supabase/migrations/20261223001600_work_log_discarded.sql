-- The AI work log names a discarded call: a chat's general answer started alongside the router, before the route
-- is known, and not used because the route asked for something else (or the router failed). Its cost is real and
-- stays in the log; the outcome says it was thrown away, apart from a call the reader stopped ('stopped').
--
-- Only the outcome check changes: no function, grant or policy does. private.record_work passes the outcome
-- through to the table, so the new check is what admits it. The table stays append-only, RLS unchanged.

alter table public.ai_work_log drop constraint ai_work_log_outcome_check;

alter table public.ai_work_log add constraint ai_work_log_outcome_check check (outcome in (
  'ok', 'refusal', 'truncated', 'unparseable', 'config', 'provider', 'spend_cap', 'stopped', 'error', 'discarded'
));
