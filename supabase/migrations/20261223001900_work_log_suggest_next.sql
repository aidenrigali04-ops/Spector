-- Next-prompt suggestions under a chat answer: one small call per answer, logged with its own purpose.
-- The work log's purposes are the product's stage names (packages/brain/src/worklog/purposes.ts), never a
-- provider or a model. Suggestions themselves are stored in the reply's message content (jsonb), so no table
-- changes and no new policy: messages keep their rules.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'suggest_next', 'support_audit',
  'support_tiebreak', 'treatment_classify', 'unspecified'
));
