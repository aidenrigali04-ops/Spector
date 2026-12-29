-- The connector's draft_document writes a first draft of a document from a matter's own sources: one call, logged
-- with its own purpose (packages/brain/src/worklog/purposes.ts). Product stage names only, never a provider or a
-- model. No table changes and no new policy.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'propose_changes', 'suggest_next',
  'research_search', 'support_audit', 'support_tiebreak', 'treatment_classify', 'read_record_page',
  'matter_fact_check', 'matter_draft', 'unspecified'
));
