-- Phase 5, slice 3 (docs/phases/phase-5-review-tables.md): a question changes by a new version.
--
-- Editing a question adds a new column that names the one it replaces. The earlier version stays, with every
-- answer, source and decision made under its wording; nothing in it changes again. The new version takes its place
-- in the table and starts with no answers: an answer to the earlier wording is not an answer to the new one.
--
-- What the database keeps true, whatever a request says:
--
-- 1. A version replaces a column of the same table, once: a column already replaced can't be replaced again (the
--    unique index settles two people editing at once), and a version that changes nothing is refused.
-- 2. A replaced column is closed: its cells take no new answer, changed answer, source or decision, and a member
--    can't clear them. A cell's page link still drops when the page itself is gone, and only then. A write and a
--    new version made at the same moment are put in order by a lock on the column, so neither slips past the other.
-- 3. The 50-question limit counts the questions a table asks now, not their earlier versions.
--
-- Postgres 17 rule (20261207500000): this migration adds no function a member calls, only triggers.

alter table public.review_columns
  add column replaces uuid references public.review_columns (id) on delete cascade;
create unique index review_columns_replaces_idx on public.review_columns (replaces) where replaces is not null;

create or replace function private.check_review_column()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cleaned text[];
  old_table uuid;
  old_position integer;
  old_version integer;
  old_question text;
  old_type text;
  old_choices text[];
begin
  if tg_op = 'UPDATE' then
    raise exception 'a question changes by a new version, not in place' using errcode = 'check_violation';
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id
  from public.review_tables t where t.id = new.table_id;
  if new.workspace_id is null then
    raise exception 'review table not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(new.matter_id);
  if new.choices is not null then
    -- Keep the order the person gave, without repeats or blanks.
    select array_agg(x order by first_at) into cleaned from (
      select btrim(c) as x, min(o) as first_at from unnest(new.choices) with ordinality as u(c, o)
      where btrim(c) <> '' group by btrim(c)
    ) s;
    if cleaned is null or exists (select 1 from unnest(cleaned) x where length(x) > 100) then
      raise exception 'each choice is 1 to 100 characters' using errcode = 'check_violation';
    end if;
    new.choices := cleaned;
  end if;
  new.question := btrim(new.question);
  if new.replaces is null then
    if (
      select count(*) from public.review_columns c
      where c.table_id = new.table_id and not exists (select 1 from public.review_columns n where n.replaces = c.id)
    ) >= 50 then
      raise exception 'a review table has at most 50 questions' using errcode = 'check_violation';
    end if;
    new.position := coalesce((select max(c.position) + 1 from public.review_columns c where c.table_id = new.table_id), 0);
    new.version := 1;
  else
    select c.table_id, c.position, c.version, c.question, c.answer_type, c.choices
    into old_table, old_position, old_version, old_question, old_type, old_choices
    from public.review_columns c where c.id = new.replaces
    for update;
    if old_table is null or old_table <> new.table_id then
      raise exception 'question not found on this table' using errcode = 'foreign_key_violation';
    end if;
    if exists (select 1 from public.review_columns n where n.replaces = new.replaces) then
      raise exception 'this question already has a newer version' using errcode = 'check_violation';
    end if;
    if new.question = old_question and new.answer_type = old_type and new.choices is not distinct from old_choices then
      raise exception 'the new version changes nothing' using errcode = 'check_violation';
    end if;
    new.position := old_position;
    new.version := old_version + 1;
  end if;
  new.created_at := now();
  if private.is_member_session() then
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function private.check_review_column() from public;

-- A replaced column is closed. On a cell, an update that changes neither the answer nor the span passes when the
-- page link is unchanged, or is dropped for a page that is gone (on delete set null): the copy stays as it was.
-- The lock waits for a new version being made at this moment, so the check below sees it.
create or replace function private.refuse_replaced_review_cell()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.review_columns c where c.id = new.column_id for share;
  if not exists (select 1 from public.review_columns n where n.replaces = new.column_id) then
    return new;
  end if;
  if tg_op = 'UPDATE'
    and new.answer is not distinct from old.answer
    and new.source_start is not distinct from old.source_start
    and new.source_end is not distinct from old.source_end
    and (
      new.source_page_id is not distinct from old.source_page_id
      or (new.source_page_id is null and not exists (select 1 from public.evidence_pages p where p.id = old.source_page_id))
    )
  then
    return new;
  end if;
  raise exception 'this question has a newer version' using errcode = 'check_violation';
end;
$$;
revoke all on function private.refuse_replaced_review_cell() from public;

create or replace function private.refuse_replaced_review_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.column_id is null then
    return new;
  end if;
  perform 1 from public.review_columns c where c.id = new.column_id for share;
  if exists (select 1 from public.review_columns n where n.replaces = new.column_id) then
    raise exception 'this question has a newer version' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_replaced_review_decision() from public;

create trigger review_cells_current
  before insert or update on public.review_cells
  for each row execute function private.refuse_replaced_review_cell();
create trigger review_decisions_current
  before insert on public.review_decisions
  for each row execute function private.refuse_replaced_review_decision();

-- A member clears a cell only under a question the table asks now. (A deleted table still takes its cells with it:
-- a cascade doesn't ask the policy.)
drop policy review_cells_delete on public.review_cells;
create policy review_cells_delete on public.review_cells for delete to authenticated
  using (
    (select private.can_read_matter(matter_id))
    and not exists (select 1 from public.review_columns n where n.replaces = column_id)
  );
