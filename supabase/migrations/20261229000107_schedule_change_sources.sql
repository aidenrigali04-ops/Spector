-- M2 Calendar's AI, part 2: a date read out of a scheduling order or a letter keeps its place in the document, so that
-- whoever approves the change sees the sentence it rests on. Synthetic data only.
--
-- The sentence has a table of its own, because a row of a group is anybody's who can see the matter, and a sentence is
-- only theirs who may read the document it's in. A document that's removed hides it, one that's deleted for good takes
-- it along, and the row and its date stay as they were.

create table public.schedule_change_sources (
  row_id uuid primary key references public.schedule_change_rows (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  file_id uuid not null references public.evidence_files (id) on delete cascade,
  page_no integer not null check (page_no between 1 and 3000),
  -- As the page has it when the group is prepared.
  sentence text not null check (length(btrim(sentence)) > 0 and length(sentence) <= 1000)
);
create index schedule_change_sources_workspace_idx on public.schedule_change_sources (workspace_id);
create index schedule_change_sources_file_idx on public.schedule_change_sources (file_id);

alter table public.schedule_change_sources enable row level security;
revoke all on public.schedule_change_sources from anon, authenticated;
grant select on public.schedule_change_sources to authenticated;
grant all on public.schedule_change_sources to service_role;

-- Read by whoever can see the group's row and read the document, while the document is there. Both are asked as the
-- person looking, so each keeps its own rules.
create policy schedule_change_sources_select on public.schedule_change_sources for select to authenticated
  using (
    exists (select 1 from public.schedule_change_rows r where r.id = row_id)
    and exists (select 1 from public.evidence_files f where f.id = file_id and f.removed_at is null)
  );

-- Keeps where a row's date came from: {"file": id, "page": n, "sentence": text}. Nothing for a row typed by hand. The
-- document has to be on the group's own matter, read by the person preparing it, with those words on that page.
create or replace function private.keep_schedule_change_source(target uuid, on_matter uuid, source jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.evidence_pages;
  said text;
begin
  if source is null or jsonb_typeof(source) = 'null' then
    return;
  end if;
  said := source ->> 'sentence';
  begin
    select x.* into p
    from public.evidence_pages x join public.evidence_files f on f.id = x.file_id
    where x.file_id = (source ->> 'file')::uuid and x.page_no = (source ->> 'page')::integer
      and f.matter_id = on_matter and f.removed_at is null and private.can_read_matter(f.matter_id);
  exception when data_exception then
    p := null;
  end;
  if p.id is null or nullif(btrim(said), '') is null or length(said) > 1000 or position(said in p.text) = 0 then
    raise exception 'The document a date came from has changed. Read it again.' using errcode = 'check_violation';
  end if;
  insert into public.schedule_change_sources (row_id, workspace_id, file_id, page_no, sentence)
  values (target, p.workspace_id, p.file_id, p.page_no, said);
end;
$$;
-- Only prepare_schedule_change calls it.
revoke all on function private.keep_schedule_change_source(uuid, uuid, jsonb) from public, anon, authenticated;

-- As 20261224004025's, and each change may say where its date came from. The arguments are the same, so its grants are.
create or replace function public.prepare_schedule_change(
  target_matter uuid, title text, ordered date, amends text, kind text, changes jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  m public.matters;
  change uuid;
  item jsonb;
  e public.events;
  day date;
  was date;
  n smallint := 0;
  seen uuid[] := '{}';
  made uuid;
begin
  select * into m from public.matters where id = target_matter and deleted_at is null;
  if me is null or not found or not private.is_workspace_member(m.workspace_id)
     or not private.can_see_linked(m.workspace_id, null, m.id) then
    raise exception 'That matter isn''t there.' using errcode = 'no_data_found';
  end if;
  if nullif(btrim(title), '') is null then
    raise exception 'Name the order.' using errcode = 'check_violation';
  end if;
  if ordered is null then
    raise exception 'Give the order''s date.' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 200 then
    raise exception 'List up to 200 changes.' using errcode = 'check_violation';
  end if;

  insert into public.schedule_changes (workspace_id, matter_id, order_title, order_date, amends, kind, prepared_by)
  values (m.workspace_id, m.id, btrim(title), ordered, nullif(btrim(amends), ''), kind, me)
  returning id into change;

  for item in select value from jsonb_array_elements(changes) loop
    begin
      day := (item ->> 'date')::date;
    exception when others then
      day := null;
    end;
    if day is null then
      raise exception 'Give each change its new date.' using errcode = 'check_violation';
    end if;
    if item ? 'event' then
      select * into e from public.events
      where id = (item ->> 'event')::uuid and workspace_id = m.workspace_id and deleted_at is null;
      if not found or e.matter_id is distinct from m.id
         or not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id) then
        raise exception 'An event listed isn''t on this matter.' using errcode = 'check_violation';
      end if;
      if e.recurrence is not null or e.series_id is not null then
        raise exception '% repeats: change it on the calendar.', e.title using errcode = 'check_violation';
      end if;
      if e.id = any (seen) then
        raise exception '% is listed twice.', e.title using errcode = 'check_violation';
      end if;
      seen := seen || e.id;
      was := private.deadline_due(e);
      if was <> day then
        n := n + 1;
        insert into public.schedule_change_rows (change_id, workspace_id, adds, event_id, title, old_date, new_date, seen, position)
        values (change, m.workspace_id, false, e.id, e.title, was, day, md5(e::text), n)
        returning id into made;
        perform private.keep_schedule_change_source(made, m.id, item -> 'source');
      end if;
    else
      if nullif(btrim(item ->> 'title'), '') is null or length(btrim(item ->> 'title')) > 300 then
        raise exception 'Name each new deadline, in up to 300 characters.' using errcode = 'check_violation';
      end if;
      n := n + 1;
      insert into public.schedule_change_rows (change_id, workspace_id, adds, title, new_date, position)
      values (change, m.workspace_id, true, btrim(item ->> 'title'), day, n)
      returning id into made;
      perform private.keep_schedule_change_source(made, m.id, item -> 'source');
    end if;
  end loop;
  if n = 0 then
    raise exception 'Nothing changes: give at least one new date or new deadline.' using errcode = 'check_violation';
  end if;
  return change;
end;
$$;
