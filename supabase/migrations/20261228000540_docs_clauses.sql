-- Docs, Slice 6b: one clause library for Agreements and Docs (docs/phases/m4-docs.md).
--
-- `content` is the clause as an agreement holds it, as before: Agreements and the chat read every clause from it. A
-- clause saved from Docs also keeps the document's own JSON, with the numbering, tables, alignment and colors an
-- agreement can't hold, and the number of the document schema it was written with (DOC_SCHEMA in
-- packages/core/src/docs/schema.ts). One table, one row a clause, so the two are never two libraries.
alter table public.agreement_clauses
  add column doc_content jsonb,
  add column doc_schema smallint,
  add constraint agreement_clauses_doc_content_check check (
    doc_content is null
    or coalesce(source = 'firm' and jsonb_typeof(doc_content) = 'object' and doc_content ->> 'type' = 'doc'
                and jsonb_typeof(doc_content -> 'content') = 'array' and octet_length(doc_content::text) <= 1000000, false)),
  add constraint agreement_clauses_doc_schema_check check (
    (doc_content is null) = (doc_schema is null) and (doc_schema is null or doc_schema between 1 and 1000));

comment on column public.agreement_clauses.doc_content is
  'The clause as Docs wrote it. Null for one written in Agreements, and once its text is changed there.';

grant insert (doc_content, doc_schema) on public.agreement_clauses to authenticated;
grant update (doc_content, doc_schema) on public.agreement_clauses to authenticated;

-- The two say the same words. An edit of the agreement's text alone (the library's page, the chat, a build from before
-- this column) takes the document's away, and Docs makes the clause from the new text.
create function private.agreement_clause_one_text()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.content is distinct from old.content and new.doc_content is not distinct from old.doc_content then
    new.doc_content := null;
    new.doc_schema := null;
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_clause_one_text() from public, anon, authenticated;
create trigger agreement_clauses_one_text before update of content on public.agreement_clauses
  for each row execute function private.agreement_clause_one_text();
