-- Phase 5, slice 1 (docs/phases/phase-5-review-tables.md): review tables, filled in by hand.
--
-- A review table asks the same questions (columns) across a matter's records (rows). A person answers each cell;
-- there is no AI here. Later slices add sources and review (slice 2), column versions and export (slice 3), and AI
-- suggestions that land in the same cells unapproved.
--
-- What the database keeps true, whatever a request says:
--
-- 1. Walls. A table, its columns, rows and cells follow the table's matter (private.can_read_matter). A walled
--    matter's tables are zero rows, and making one on a walled matter fails exactly as on a missing one (23503).
-- 2. A row is one revision of one record on the same matter: it keeps the record's SHA-256 as it was when added,
--    and a record already removed, or on another matter, can't be added. A record appears once per table.
-- 3. An answer fits its column: yes/no is yes or no, a date is a real YYYY-MM-DD day, a number is a plain decimal,
--    a choice is one of the column's choices, text is 1 to 5000 characters. Each cell records who answered and when.
-- 4. A column's question and answer type don't change here: editing a question makes a new version (slice 3).
--    Members rename a table, answer and clear cells; nothing else is updated or deleted by a member.
--
-- Postgres 17 rule (20261207500000): this migration adds no function a member calls, only triggers.

-- ───────────────────────────── tables ─────────────────────────────
create table public.review_tables (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index review_tables_matter_idx on public.review_tables (matter_id, created_at);
create index review_tables_workspace_idx on public.review_tables (workspace_id, created_at);
create index review_tables_created_by_idx on public.review_tables (created_by);

-- ───────────────────────────── columns ─────────────────────────────
create table public.review_columns (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.review_tables (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  position integer not null default 0,
  question text not null check (length(btrim(question)) between 1 and 1000),
  answer_type text not null check (answer_type in ('text', 'yes_no', 'date', 'number', 'choice')),
  choices text[],
  version integer not null default 1 check (version >= 1),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  -- A choice column lists 1 to 50 distinct choices; no other column has any.
  constraint review_columns_choices check (
    (answer_type = 'choice') = (choices is not null)
    and (choices is null or cardinality(choices) between 1 and 50)
  )
);
create index review_columns_table_idx on public.review_columns (table_id, position);
create index review_columns_workspace_idx on public.review_columns (workspace_id);
create index review_columns_matter_idx on public.review_columns (matter_id);
create index review_columns_created_by_idx on public.review_columns (created_by);

-- ───────────────────────────── rows ─────────────────────────────
create table public.review_rows (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.review_tables (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  file_id uuid not null references public.evidence_files (id) on delete cascade,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  position integer not null default 0,
  added_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  unique (table_id, file_id)
);
create index review_rows_table_idx on public.review_rows (table_id, position);
create index review_rows_file_idx on public.review_rows (file_id);
create index review_rows_workspace_idx on public.review_rows (workspace_id);
create index review_rows_matter_idx on public.review_rows (matter_id);
create index review_rows_added_by_idx on public.review_rows (added_by);

-- ───────────────────────────── cells ─────────────────────────────
create table public.review_cells (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.review_tables (id) on delete cascade,
  row_id uuid not null references public.review_rows (id) on delete cascade,
  column_id uuid not null references public.review_columns (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  answer text not null check (length(answer) between 1 and 5000),
  answered_by uuid not null default auth.uid() references auth.users (id),
  answered_at timestamptz not null default now(),
  unique (row_id, column_id)
);
create index review_cells_table_idx on public.review_cells (table_id);
create index review_cells_column_idx on public.review_cells (column_id);
create index review_cells_workspace_idx on public.review_cells (workspace_id);
create index review_cells_matter_idx on public.review_cells (matter_id);
create index review_cells_answered_by_idx on public.review_cells (answered_by);

-- ───────────────────────────── integrity ─────────────────────────────
create or replace function private.check_review_table()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_ws uuid;
  matter_deleted timestamptz;
begin
  if tg_op = 'INSERT' then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id, m.deleted_at into matter_ws, matter_deleted from public.matters m where m.id = new.matter_id;
    if matter_ws is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    if matter_deleted is not null then
      raise exception 'nothing new is made on a deleted matter' using errcode = 'check_violation';
    end if;
    new.workspace_id := matter_ws;
    new.name := btrim(new.name);
    new.created_at := now();
    new.updated_at := null;
    if private.is_member_session() then
      new.created_by := (select auth.uid());
    end if;
    return new;
  end if;

  -- Only the name changes.
  if new.matter_id is distinct from old.matter_id or new.workspace_id is distinct from old.workspace_id
    or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
  then
    raise exception 'only a review table''s name changes' using errcode = 'check_violation';
  end if;
  new.name := btrim(new.name);
  new.updated_at := case when new.name is distinct from old.name then now() else old.updated_at end;
  return new;
end;
$$;
revoke all on function private.check_review_table() from public;

create trigger review_tables_check
  before insert or update on public.review_tables
  for each row execute function private.check_review_table();

-- A column takes its table's firm and matter, goes last, and keeps its question and type.
create or replace function private.check_review_column()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cleaned text[];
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
  if (select count(*) from public.review_columns c where c.table_id = new.table_id) >= 50 then
    raise exception 'a review table has at most 50 questions' using errcode = 'check_violation';
  end if;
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
  new.position := coalesce((select max(c.position) + 1 from public.review_columns c where c.table_id = new.table_id), 0);
  new.version := 1;
  new.created_at := now();
  if private.is_member_session() then
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function private.check_review_column() from public;

create trigger review_columns_check
  before insert or update on public.review_columns
  for each row execute function private.check_review_column();

-- A row is a live record on the table's matter, as it is now (its SHA-256), added last.
create or replace function private.check_review_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  f_matter uuid;
  f_sha text;
  f_removed timestamptz;
begin
  if tg_op = 'UPDATE' then
    raise exception 'a review row never changes' using errcode = 'check_violation';
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id
  from public.review_tables t where t.id = new.table_id;
  if new.workspace_id is null then
    raise exception 'review table not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(new.matter_id);
  select f.matter_id, f.sha256, f.removed_at into f_matter, f_sha, f_removed
  from public.evidence_files f where f.id = new.file_id;
  if f_matter is null or f_matter <> new.matter_id then
    raise exception 'record not found on this matter' using errcode = 'foreign_key_violation';
  end if;
  if f_removed is not null then
    raise exception 'a removed record can''t be added' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.review_rows r where r.table_id = new.table_id) >= 500 then
    raise exception 'a review table has at most 500 documents' using errcode = 'check_violation';
  end if;
  new.file_sha256 := f_sha;
  new.position := coalesce((select max(r.position) + 1 from public.review_rows r where r.table_id = new.table_id), 0);
  new.created_at := now();
  if private.is_member_session() then
    new.added_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke all on function private.check_review_row() from public;

create trigger review_rows_check
  before insert or update on public.review_rows
  for each row execute function private.check_review_row();

-- A cell sits where its row and column meet on one table, its answer fits the column, and it says who answered when.
create or replace function private.check_review_cell()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_table uuid;
  col_table uuid;
  col_type text;
  col_choices text[];
  a text;
begin
  if tg_op = 'UPDATE' and (new.row_id is distinct from old.row_id or new.column_id is distinct from old.column_id) then
    raise exception 'a cell never moves' using errcode = 'check_violation';
  end if;
  select r.table_id into row_table from public.review_rows r where r.id = new.row_id;
  select c.table_id, c.answer_type, c.choices into col_table, col_type, col_choices
  from public.review_columns c where c.id = new.column_id;
  if row_table is null or col_table is null or row_table <> col_table then
    raise exception 'cell not found' using errcode = 'foreign_key_violation';
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id
  from public.review_tables t where t.id = row_table;
  new.table_id := row_table;
  perform private.refuse_unreadable_matter(new.matter_id);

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
  new.answered_at := now();
  if private.is_member_session() then
    new.answered_by := (select auth.uid());
  end if;
  return new;
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception 'the answer is a date (YYYY-MM-DD)' using errcode = 'check_violation';
end;
$$;
revoke all on function private.check_review_cell() from public;

create trigger review_cells_check
  before insert or update on public.review_cells
  for each row execute function private.check_review_cell();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.review_tables enable row level security;
alter table public.review_columns enable row level security;
alter table public.review_rows enable row level security;
alter table public.review_cells enable row level security;
revoke all on public.review_tables, public.review_columns, public.review_rows, public.review_cells from anon;
revoke delete, truncate on public.review_tables from authenticated;
revoke update, delete, truncate on public.review_columns, public.review_rows from authenticated;
revoke truncate on public.review_cells from authenticated;

create policy review_tables_select on public.review_tables for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy review_tables_insert on public.review_tables for insert to authenticated
  with check (created_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));
create policy review_tables_update on public.review_tables for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check ((select private.can_read_matter(matter_id)));

create policy review_columns_select on public.review_columns for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy review_columns_insert on public.review_columns for insert to authenticated
  with check (created_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));

create policy review_rows_select on public.review_rows for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy review_rows_insert on public.review_rows for insert to authenticated
  with check (added_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));

create policy review_cells_select on public.review_cells for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy review_cells_insert on public.review_cells for insert to authenticated
  with check (answered_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));
create policy review_cells_update on public.review_cells for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check (answered_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));
create policy review_cells_delete on public.review_cells for delete to authenticated
  using ((select private.can_read_matter(matter_id)));

-- ───────────────────────────── audit ─────────────────────────────
-- Making and renaming a table leave lines behind the matter's wall. Answers carry their own author and time.
create or replace function private.audit_review_table()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.workspace_id, 'review_table.created', format('Made the review table %s', new.name),
      'review_table', new.id::text, '{}'::jsonb, new.created_by, p_matter => new.matter_id);
  elsif new.name is distinct from old.name then
    perform private.audit(new.workspace_id, 'review_table.renamed', format('Renamed the review table %s', new.name),
      'review_table', new.id::text, jsonb_build_object('name', jsonb_build_object('from', old.name, 'to', new.name)),
      new.created_by, p_matter => new.matter_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_review_table() from public;

create trigger review_tables_audit
  after insert or update on public.review_tables
  for each row execute function private.audit_review_table();
