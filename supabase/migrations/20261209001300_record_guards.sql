-- From the shell branch's 20261207000900_record_guards.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2, after the final review: what the database keeps true whatever a request says. The app
-- never makes these writes; a member calling the API directly could.
--
-- 1. Nobody in the firm removes a client, person, matter, party, activity or task for good. The app
--    deletes by marking the row, which keeps the 90 days to restore and the audit log's account; a
--    purge, when there is one, runs as the service role.
-- 2. A member's delete is dated by the database, and that date can't be moved afterwards, so a
--    delete can't be backdated past restoring or kept from Recently deleted.
-- 3. A completed task's time can't be moved by a member: moving it could put someone else's name on
--    the completion. Reopening and completing again is how a task is done over.
-- 4. A save that finds the property already holding what it wanted is saved, not refused: a second
--    try after a lost answer, or two people choosing the same value, isn't a conflict.
-- 5. Deleted clients and people stay in conflict searches, marked deleted. A lead that went nowhere
--    is still a prospective client, and a conflict check must never miss one.

-- ───────────────────────────── 1. no removal for good ─────────────────────────────
revoke delete, truncate on public.clients, public.people, public.matters, public.matter_parties,
  public.activities, public.tasks from authenticated;

-- ───────────────────────────── 2. deletes dated by the database ─────────────────────────────
create or replace function private.stamp_deletion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is null then
    new.deleted_by := null;
  elsif old.deleted_at is null then
    new.deleted_by := coalesce(auth.uid(), new.deleted_by);
    -- A member's delete happens now. Only the server (imports, tests) dates one otherwise.
    if auth.uid() is not null then
      new.deleted_at := now();
    end if;
  elsif new.deleted_by is distinct from old.deleted_by then
    raise exception 'Who created, completed or deleted a record, and its firm, can''t be changed.' using errcode = '42501';
  elsif new.deleted_at is distinct from old.deleted_at and auth.uid() is not null then
    raise exception 'When a record was deleted can''t be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ───────────────────────────── 3. completions keep their time ─────────────────────────────
create or replace function private.record_task_completion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.completed_at is null then
    new.completed_by := null;
  elsif tg_op = 'INSERT' or old.completed_at is null then
    new.completed_by := coalesce(auth.uid(), new.completed_by);
  elsif new.completed_at is distinct from old.completed_at and auth.uid() is not null then
    raise exception 'When a task was completed can''t be changed. Reopen it and complete it again.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ───────────────────────────── 4. a save that finds its value ─────────────────────────────
create or replace function public.update_property(
  target_object text,
  target_id uuid,
  property text,
  expected jsonb,
  value jsonb
)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text;
  -- What the person saw, and what they want. A missing value is JSON null, as to_jsonb writes it.
  seen jsonb := coalesce(expected, 'null'::jsonb);
  wanted jsonb := coalesce(value, 'null'::jsonb);
  ws uuid;
  hits jsonb;
  saved jsonb;
  now_holds jsonb;
  touched integer;
  last_by text;
  last_at timestamptz;
begin
  if target_object = 'client' and update_property.property in ('name', 'email', 'phone', 'status', 'responsible_id',
       'originating_id', 'practice_area', 'domain', 'industry', 'address', 'source', 'ai_consent', 'client_since') then
    tbl := 'clients';
  elsif target_object = 'person' and update_property.property in ('first_name', 'last_name', 'email', 'phone', 'title',
       'company', 'client_roles') then
    tbl := 'people';
  else
    raise exception 'Only a listed property of a client or a person can be edited here' using errcode = '22023';
  end if;

  -- A record the person can't see, or a deleted one, can't be edited. Both answer the same way.
  execute format('select t.workspace_id from public.%I t where t.id = $1 and t.deleted_at is null', tbl)
    into ws using target_id;
  if ws is null then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;

  -- A new name for a client is checked for conflicts as it's saved. The rename's audit event keeps
  -- the search (see private.audit_client_rename); the client itself isn't a conflict.
  if tbl = 'clients' and update_property.property = 'name' and jsonb_typeof(wanted) = 'string' then
    select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into hits
    from public.conflict_search(wanted #>> '{}', ws) h
    where not (h.kind = 'client' and h.record_id = target_id);
    perform set_config('spector.conflict_check',
      jsonb_build_object('query', btrim(wanted #>> '{}'), 'hits', hits)::text, true);
  end if;

  -- One statement: the check and the write can't be split by someone else's save.
  execute format(
    'update public.%1$I t set %2$I = r.%2$I
       from jsonb_populate_record(null::public.%1$I, $1) r
      where t.id = $2 and t.deleted_at is null and (to_jsonb(t) -> %3$L) = $3
      returning to_jsonb(t) -> %3$L',
    tbl, update_property.property, update_property.property)
  into saved
  using jsonb_build_object(update_property.property, wanted), target_id, seen;
  get diagnostics touched = row_count;
  perform set_config('spector.conflict_check', '', true);

  if touched = 1 then
    return jsonb_build_object('saved', true, 'value', saved)
      || case when hits is null then '{}'::jsonb else jsonb_build_object('conflicts', hits) end;
  end if;

  -- Not saved: someone changed it first, or the record went away a moment ago.
  execute format('select to_jsonb(t) -> %L from public.%I t where t.id = $1 and t.deleted_at is null',
    update_property.property, tbl)
  into now_holds using target_id;
  get diagnostics touched = row_count;
  if touched = 0 then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;

  -- What the person wanted already holds: someone chose the same, or an earlier try went through
  -- and its answer was lost. That is saved, not a conflict.
  if now_holds = wanted then
    return jsonb_build_object('saved', true, 'value', now_holds);
  end if;

  select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
  from public.property_changes pc
  left join public.profiles p on p.id = pc.changed_by
  where pc.object = target_object and pc.record_id = target_id and pc.property = update_property.property
  order by pc.changed_at desc, pc.id desc
  limit 1;

  return jsonb_build_object('saved', false, 'reason', 'changed', 'value', now_holds, 'by', last_by, 'at', last_at);
end;
$$;

-- ───────────────────────────── 5. conflicts keep what was deleted ─────────────────────────────
-- The same search, with deleted clients and people kept and marked; live hits come first.
drop function public.conflict_search(text, uuid);
create function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text,
  deleted boolean
)
language sql stable security invoker set search_path = '' as $$
  with folded as (
    select private.fold(btrim(q)) as text
    where length(btrim(q)) >= 2
  ),
  significant as (
    select distinct w
    from folded, regexp_split_to_table(folded.text, '[[:space:][:punct:]“”‘’«»–—]+') as w
    where length(w) >= 2
      and w <> all (array[
        'the', 'and', 'of', 'for', 'llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'limited',
        'pllc', 'llp', 'lp', 'pc', 'pa', 'plc', 'group', 'holdings'
      ])
  ),
  needles as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    from significant
    union all
    -- Only filler words ("The Group"): look for the whole phrase instead.
    select '%' || replace(replace(replace(folded.text, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    from folded
    where not exists (select 1 from significant)
  )
  select kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted
  from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text,
      c.deleted_at is not null,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.clients c
    where c.workspace_id = ws
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      c.deleted_at is not null,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      p.deleted_at is not null,
      (select count(*) from needles n where p.name_folded like n.pattern)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    where p.workspace_id = ws
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      false,
      (select count(*) from needles n where mp.organization_folded like n.pattern)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, matched)
  where matched > 0
  order by matched desc, deleted, kind, name, matter_number nulls first
  limit 50
$$;

revoke all on function public.conflict_search(text, uuid) from public, anon;
grant execute on function public.conflict_search(text, uuid) to anon, authenticated, service_role;
