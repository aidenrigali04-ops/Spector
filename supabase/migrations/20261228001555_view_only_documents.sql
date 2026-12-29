-- M1 Firm setup, slice 4b (V2): a share to look at and not work on, for documents, records and their reviews.
--
-- 20261228001551 put the rule and its guard on the matter itself. The same guard goes on the tables of Docs, of the
-- matter's records and of what's read out of them. Nothing gives the level yet.
--
-- 1. In Docs, whoever can only look is a viewer, whatever role a document's sharing gives them, its owner included:
--    private.document_role_of says so, and everything Docs shows or refuses follows from it.
-- 2. The guard, so that a function that doesn't ask the role refuses too.

-- Every table this changes, at once and before anything else, as in 20261228001551.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.documents, public.document_comments, public.document_comment_reactions, public.document_edit_requests,
        public.document_images, public.document_locks, public.document_shares, public.document_versions,
        public.evidence_files, public.evidence_pages, public.evidence_page_texts, public.evidence_page_comparisons, public.evidence_spans,
        public.record_reviews, public.record_review_pages,
        public.review_tables, public.review_columns, public.review_rows, public.review_cells, public.review_decisions
        in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. a document's role ─────────────────────────────
-- As 20261224005740's, for whoever only views its matter, or its client when it's on no matter.
create or replace function private.document_role_of(who uuid, doc uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when d.matter_id is not null and private.member_views_only(who, d.matter_id) then 'viewer'
    when d.matter_id is null and d.client_id is not null and private.member_views_client_only(who, d.client_id) then 'viewer'
    when d.owner_id = who then 'editor'
    else coalesce((select s.role from public.document_shares s where s.document_id = d.id and s.user_id = who),
                  d.general_role)
  end
  from public.documents d
  where d.id = doc
    and private.document_visible_to(who, doc)
    and ((select auth.uid()) is null or private.document_visible_to((select auth.uid()), doc));
$$;

-- ───────────────────────────── 2. the guard ─────────────────────────────
do $$
declare
  t text;
  p text[];
begin
  foreach t in array array['documents', 'evidence_files', 'record_reviews', 'review_tables'] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer()', t);
    execute format('create trigger a_view_only_after after insert or update on public.%I for each row execute function private.refuse_viewer()', t);
  end loop;
  -- Those below them are written without their matter, which a later trigger fills in: their parent says whose they are.
  foreach p slice 1 in array array[
    ['document_comments', 'documents', 'document_id'], ['document_edit_requests', 'documents', 'document_id'],
    ['document_images', 'documents', 'document_id'], ['document_locks', 'documents', 'document_id'],
    ['document_shares', 'documents', 'document_id'], ['document_versions', 'documents', 'document_id'],
    ['evidence_pages', 'evidence_files', 'file_id'], ['evidence_page_texts', 'evidence_pages', 'page_id'],
    ['evidence_page_comparisons', 'evidence_pages', 'page_id'], ['evidence_spans', 'evidence_pages', 'page_id'],
    ['record_review_pages', 'record_reviews', 'review_id'],
    ['review_columns', 'review_tables', 'table_id'], ['review_rows', 'review_tables', 'table_id'],
    ['review_cells', 'review_rows', 'row_id'], ['review_decisions', 'review_rows', 'row_id']
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer(''parent'', %L, %L)', p[1], p[2], p[3]);
  end loop;
end;
$$;
create trigger a_view_only before insert or update or delete on public.document_comment_reactions
  for each row execute function private.refuse_viewer('parent', 'document_comments', 'comment_id', 'documents', 'document_id');
