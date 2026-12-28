-- The connector's check_document compares a draft's statements of fact with a matter's own sources: one call,
-- logged with its own purpose. `propose_changes` (a change to the firm's records proposed in chat) is in the
-- product's list (packages/brain/src/worklog/purposes.ts) but was never added here, so its rows were refused;
-- it is allowed from now on. Product stage names only, never a provider or a model. No table changes and no
-- new policy.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'propose_changes', 'suggest_next',
  'research_search', 'support_audit', 'support_tiebreak', 'treatment_classify', 'read_record_page',
  'matter_fact_check', 'unspecified'
));
