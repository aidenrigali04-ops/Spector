-- A Research answer's case search: one small call writes the searches, logged with its own purpose.
-- The work log's purposes are the product's stage names (packages/brain/src/worklog/purposes.ts), never a
-- provider or a model. No table changes and no new policy.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'suggest_next', 'research_search',
  'support_audit', 'support_tiebreak', 'treatment_classify', 'read_record_page', 'unspecified'
));
