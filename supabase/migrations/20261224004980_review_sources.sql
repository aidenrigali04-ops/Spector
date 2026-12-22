-- Phase 5, slice 2 (docs/phases/phase-5-review-tables.md): sources and review.
--
-- 1. A cell's answer links to a page and passage of its row's record, by the Records viewer's convention: a page
--    number and a character span on that page's text (`?p=4&s=120-188`). The database copies the passage when it is
--    linked, so a source that changes later (its record removed, its page gone or read again with other text) shows
--    as stale: the copy no longer matches the page.
-- 2. Review decisions are append-only: a cell is marked reviewed or needing review; a row is excluded with a reason,
--    or brought back. Nobody updates or deletes a decision; the latest one stands. A cell answered after its latest
--    decision reads as changed since review.
-- 3. Who answered and when changes only when the answer does: linking a source records who linked it and when,
--    and `source_changed_at` moves on every link and unlink, so a decision made before it reads as out of date.
-- 4. A document excluded from review takes no answers, sources or cell decisions until it is brought back, and a
--    removed record's pages can't be linked. Both are refused here, not only left off the screen.
--
-- Walls as in slice 1: every part follows the table's matter, and a walled one fails as a missing one (23503).
-- Postgres 17 rule (20261207500000): no function a member calls, only triggers.

-- ───────────────────────────── sources ─────────────────────────────
alter table public.review_cells
  add column source_page_id uuid references public.evidence_pages (id) on delete set null,
  add column source_page_no integer check (source_page_no is null or source_page_no between 1 and 3000),
  add column source_start integer check (source_start is null or source_start >= 0),
  add column source_end integer,
  add column source_quote text check (source_quote is null or length(source_quote) between 1 and 5000),
  add column source_linked_by uuid references auth.users (id),
  add column source_linked_at timestamptz,
  -- When the source was last linked, changed or unlinked; null while it never has been.
  add column source_changed_at timestamptz,
  -- A source is all of it or none of it (the page may later be gone: its number and passage stay).
  add constraint review_cells_source check (
    (source_page_no is null) = (source_start is null)
    and (source_start is null) = (source_end is null)
    and (source_end is null) = (source_quote is null)
    and (source_quote is null) = (source_linked_at is null)
    and (source_end is null or source_end > source_start)
  );
create index review_cells_source_page_idx on public.review_cells (source_page_id);
create index review_cells_source_linked_by_idx on public.review_cells (source_linked_by);

create or replace function private.check_review_cell()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_table uuid;
  row_file uuid;
  col_table uuid;
  col_type text;
  col_choices text[];
  a text;
  p_file uuid;
  p_no integer;
  p_text text;
  f_removed timestamptz;
begin
  if tg_op = 'UPDATE' and (new.row_id is distinct from old.row_id or new.column_id is distinct from old.column_id) then
    raise exception 'a cell never moves' using errcode = 'check_violation';
  end if;
  select r.table_id, r.file_id into row_table, row_file from public.review_rows r where r.id = new.row_id;
  select c.table_id, c.answer_type, c.choices into col_table, col_type, col_choices
  from public.review_columns c where c.id = new.column_id;
  if row_table is null or col_table is null or row_table <> col_table then
    raise exception 'cell not found' using errcode = 'foreign_key_violation';
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id
  from public.review_tables t where t.id = row_table;
  new.table_id := row_table;
  perform private.refuse_unreadable_matter(new.matter_id);
  if coalesce((
    select d.decision = 'excluded' from public.review_decisions d
    where d.row_id = new.row_id and d.column_id is null
    order by d.decided_at desc, d.id desc limit 1
  ), false) then
    raise exception 'this document is excluded from review' using errcode = 'check_violation';
  end if;

  -- The answer fits its question.
  a := btrim(new.answer);
  if col_type = 'text' then
    if length(a) = 0 then
      raise exception 'an answer can''t be empty' using errcode = 'check_violation';
    end if;
  elsif col_type = 'yes_no' then
    a := lower(a);
    if a not in ('yes', 'no') then
      raise exception 'the answer is yes or no' using errcode = 'check_violation';
    end if;
  elsif col_type = 'date' then
    if a !~ '^\d{4}-\d{2}-\d{2}$' or to_char(to_date(a, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> a then
      raise exception 'the answer is a date (YYYY-MM-DD)' using errcode = 'check_violation';
    end if;
  elsif col_type = 'number' then
    if a !~ '^-?\d{1,15}(\.\d{1,6})?$' then
      raise exception 'the answer is a number' using errcode = 'check_violation';
    end if;
  elsif col_type = 'choice' then
    if not (a = any (col_choices)) then
      raise exception 'the answer is one of the question''s choices' using errcode = 'check_violation';
    end if;
  end if;
  new.answer := a;

  -- Who answered and when: on a new answer only.
  if tg_op = 'INSERT' or new.answer is distinct from old.answer then
    new.answered_at := now();
    if private.is_member_session() then
      new.answered_by := (select auth.uid());
    end if;
  else
    new.answered_at := old.answered_at;
    new.answered_by := old.answered_by;
  end if;

  -- The source: a page of the row's own record, a span inside its text, copied as it is now.
  if new.source_page_id is null and new.source_start is null then
    -- Unlinked, or never linked.
    new.source_changed_at := case
      when tg_op = 'UPDATE' and old.source_start is not null then now()
      when tg_op = 'UPDATE' then old.source_changed_at
    end;
    new.source_page_no := null;
    new.source_end := null;
    new.source_quote := null;
    new.source_linked_by := null;
    new.source_linked_at := null;
  elsif tg_op = 'UPDATE' and old.source_start is not null
    and (new.source_page_id is not distinct from old.source_page_id or new.source_page_id is null)
    and new.source_start is not distinct from old.source_start and new.source_end is not distinct from old.source_end
  then
    -- The same source, or its page went away (on delete set null): its number, copy and who linked it stay.
    new.source_page_no := old.source_page_no;
    new.source_quote := old.source_quote;
    new.source_linked_by := old.source_linked_by;
    new.source_linked_at := old.source_linked_at;
    new.source_changed_at := old.source_changed_at;
  else
    select p.file_id, p.page_no, p.text, f.removed_at into p_file, p_no, p_text, f_removed
    from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
    where p.id = new.source_page_id;
    -- A removed record's page is not there to link, as its viewer says.
    if p_file is null or p_file <> row_file or f_removed is not null then
      raise exception 'page not found on this document' using errcode = 'foreign_key_violation';
    end if;
    if new.source_start is null or new.source_end is null or new.source_start < 0
      or new.source_end <= new.source_start or new.source_end > length(p_text) or new.source_end - new.source_start > 5000
    then
      raise exception 'the passage is a span of the page''s text, up to 5000 characters' using errcode = 'check_violation';
    end if;
    new.source_page_no := p_no;
    new.source_quote := substr(p_text, new.source_start + 1, new.source_end - new.source_start);
    if length(btrim(new.source_quote)) = 0 then
      raise exception 'the passage has words in it' using errcode = 'check_violation';
    end if;
    new.source_linked_at := now();
    new.source_changed_at := now();
    new.source_linked_by := coalesce((select auth.uid()), new.source_linked_by);
  end if;
  return new;
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception 'the answer is a date (YYYY-MM-DD)' using errcode = 'check_violation';
end;
$$;
revoke all on function private.check_review_cell() from public;

-- Linking or unlinking a source by someone other than the person who answered is allowed: the update policy checked
-- answered_by = auth.uid(), which no longer changes on a source-only update.
drop policy review_cells_update on public.review_cells;
create policy review_cells_update on public.review_cells for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check ((select private.can_read_matter(matter_id)));

-- ───────────────────────────── review decisions ─────────────────────────────
create table public.review_decisions (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.review_tables (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  row_id uuid not null references public.review_rows (id) on delete cascade,
  -- A cell's decision names its question; a row's (excluded, restored) names none.
  column_id uuid references public.review_columns (id) on delete cascade,
  decision text not null check (decision in ('reviewed', 'needs_review', 'excluded', 'restored')),
  reason text check (reason is null or length(btrim(reason)) between 1 and 1000),
  decided_by uuid not null default auth.uid() references auth.users (id),
  decided_at timestamptz not null default clock_timestamp(),
  constraint review_decisions_target check ((decision in ('excluded', 'restored')) = (column_id is null)),
  constraint review_decisions_reason check (decision <> 'excluded' or reason is not null)
);
create index review_decisions_cell_idx on public.review_decisions (row_id, column_id, decided_at desc);
create index review_decisions_table_idx on public.review_decisions (table_id);
create index review_decisions_column_idx on public.review_decisions (column_id);
create index review_decisions_workspace_idx on public.review_decisions (workspace_id);
create index review_decisions_matter_idx on public.review_decisions (matter_id);
create index review_decisions_decided_by_idx on public.review_decisions (decided_by);

create or replace function private.check_review_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_table uuid;
  col_table uuid;
begin
  if tg_op = 'UPDATE' then
    raise exception 'a review decision never changes; record a new one' using errcode = 'check_violation';
  end if;
  select r.table_id into row_table from public.review_rows r where r.id = new.row_id;
  if row_table is null then
    raise exception 'review row not found' using errcode = 'foreign_key_violation';
  end if;
  if new.column_id is not null then
    select c.table_id into col_table from public.review_columns c where c.id = new.column_id;
    if col_table is null or col_table <> row_table
      or not exists (select 1 from public.review_cells c where c.row_id = new.row_id and c.column_id = new.column_id)
    then
      -- A decision is on an answer: a cell nobody answered has nothing to review.
      raise exception 'review cell not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id from public.review_tables t where t.id = row_table;
  new.table_id := row_table;
  perform private.refuse_unreadable_matter(new.matter_id);
  if new.decision <> 'restored' and coalesce((
    select d.decision = 'excluded' from public.review_decisions d
    where d.row_id = new.row_id and d.column_id is null
    order by d.decided_at desc, d.id desc limit 1
  ), false) then
    raise exception 'this document is excluded from review' using errcode = 'check_violation';
  end if;
  new.reason := nullif(btrim(new.reason), '');
  if new.decision <> 'excluded' and new.decision <> 'needs_review' then
    new.reason := null;
  end if;
  new.decided_at := clock_timestamp();
  if private.is_member_session() then
    new.decided_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function private.check_review_decision() from public;

create trigger review_decisions_check
  before insert or update on public.review_decisions
  for each row execute function private.check_review_decision();

alter table public.review_decisions enable row level security;
revoke all on public.review_decisions from anon;
-- Append-only: members only read and add.
revoke update, delete, truncate on public.review_decisions from authenticated;

create policy review_decisions_select on public.review_decisions for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy review_decisions_insert on public.review_decisions for insert to authenticated
  with check (decided_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));
