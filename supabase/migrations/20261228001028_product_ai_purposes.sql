-- The AI features inside the products (docs/phases/ai-slices.md) log each kind of call under its own purpose: its
-- product, then what it does ("docs_ask", "review_tables_fill_cell"). The names are in
-- packages/brain/src/worklog/purposes.ts. Here such a name is taken by its shape, so a new feature needs no migration,
-- and two built at the same time can't drop each other's. The chat's and the check's stages are still listed one by one.
-- Product stage names only, never a provider or a model. No table changes and no new policy.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (
  purpose in (
    'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'propose_changes', 'suggest_next',
    'research_search', 'support_audit', 'support_tiebreak', 'treatment_classify', 'read_record_page',
    'matter_fact_check', 'matter_draft',
    'unspecified'
  )
  or purpose ~ '^(docs|clients|meetings|messages|calendar|agreements|review_tables|invoices)(_[a-z]{2,12}){1,3}$'
);
