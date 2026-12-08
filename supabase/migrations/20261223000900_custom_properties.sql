-- M1 Clients and matters (HubSpot), slice 5, task 26 (docs/phases/m1-clients-and-matters.md): a firm's own
-- properties on clients, people and matters, as HubSpot's custom properties.
--
-- 1. A property belongs to one kind of record. Owners and admins make it and change its label, group,
--    description and options; its key and type stay what they were made as, so stored values and their
--    history keep meaning what they meant. It's archived, never deleted, and comes back when restored.
-- 2. Its values live in the record's `properties`, under its key. The database holds every value to its
--    property's type on every write, however it arrives (the app, an import, a bulk edit, the seed). A
--    value for a property the firm doesn't have, or has archived, can't be set, changed or cleared; one
--    already there stays as it was.
-- 3. An option still on a record can't be taken away. At most 100 live properties per kind of record.
-- 4. update_property edits a custom value as it does a built-in one: only while it still holds what the
--    person saw, and with the history private.record_property_changes already keeps for each key.
-- 5. Walls: a value is only as readable as its record. The index views carry the values.

-- ───────────────────────────── 1. the properties ─────────────────────────────
alter table public.matters
  add column properties jsonb not null default '{}'::jsonb
    constraint matters_properties_object check (jsonb_typeof(properties) = 'object');

-- A choice's options: one to a hundred, each a value the records keep and a label people read, neither
-- twice. Every other type has none.
create or replace function private.valid_property_options(property_type text, options jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(options) is distinct from 'array' then false
    when property_type <> 'choice' then options = '[]'::jsonb
    else jsonb_array_length(options) between 1 and 100
      and not exists (
        select 1 from jsonb_array_elements(options) o
        where jsonb_typeof(o) <> 'object'
           or coalesce(o ->> 'value', '') !~ '^[a-z0-9][a-z0-9_]{0,59}$'
           or char_length(btrim(coalesce(o ->> 'label', ''))) not between 1 and 80
           or (select count(*) from jsonb_object_keys(o)) <> 2)
      and (select count(distinct o ->> 'value') from jsonb_array_elements(options) o) = jsonb_array_length(options)
      and (select count(distinct lower(btrim(o ->> 'label'))) from jsonb_array_elements(options) o) = jsonb_array_length(options)
  end
$$;

create table public.property_definitions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null constraint property_definitions_object check (object in ('client', 'person', 'matter')),
  -- What SQL names it by (`properties ->> 'key'`): nothing that could leave a quoted literal.
  key text not null constraint property_definitions_key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null constraint property_definitions_label check (char_length(label) between 1 and 80 and label = btrim(label)),
  type text not null constraint property_definitions_type check (type in ('text', 'number', 'money', 'date', 'choice', 'person')),
  options jsonb not null default '[]'::jsonb
    constraint property_definitions_options check (private.valid_property_options(type, options)),
  group_name text not null default 'Custom properties'
    constraint property_definitions_group check (char_length(group_name) between 1 and 60 and group_name = btrim(group_name)),
  description text constraint property_definitions_description check (char_length(description) <= 300),
  position integer not null default 0,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint property_definitions_key_unique unique (workspace_id, object, key)
);
-- One live property per label in each kind of record, whatever its case.
create unique index property_definitions_label_idx on public.property_definitions (workspace_id, object, lower(label))
  where archived_at is null;
create index property_definitions_created_by_idx on public.property_definitions (created_by);
create index property_definitions_updated_by_idx on public.property_definitions (updated_by);

alter table public.property_definitions enable row level security;
create policy property_definitions_select on public.property_definitions for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy property_definitions_insert on public.property_definitions for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy property_definitions_update on public.property_definitions for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));

revoke all on public.property_definitions from anon, authenticated;
grant select on public.property_definitions to authenticated;
grant insert (workspace_id, object, key, label, type, options, group_name, description, position)
  on public.property_definitions to authenticated;
grant update (label, options, group_name, description, position, archived_at) on public.property_definitions to authenticated;
grant all on public.property_definitions to service_role;

-- The table a kind of record lives in.
create or replace function private.record_table(object text)
returns text language sql immutable set search_path = '' as $$
  select case object when 'client' then 'clients' when 'person' then 'people' when 'matter' then 'matters' end
$$;

-- Who changed it and when; a member's archive is dated now. An option still on a record stays, and a
-- kind of record keeps at most 100 live properties. Security definer: an option is in use whoever's
-- record it's on.
create or replace function private.guard_property_definition()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  gone text;
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    if old.archived_at is null and new.archived_at is not null and auth.uid() is not null then
      new.archived_at := now();
    end if;
    if new.type = 'choice' and new.options is distinct from old.options then
      execute format(
        'select o ->> ''label'' from jsonb_array_elements($1) o
         where not exists (select 1 from jsonb_array_elements($2) n where n ->> ''value'' = o ->> ''value'')
           and exists (select 1 from public.%I t where t.workspace_id = $3 and t.properties ->> $4 = o ->> ''value'')
         limit 1',
        private.record_table(new.object))
      into gone using old.options, new.options, new.workspace_id, new.key;
      if gone is not null then
        raise exception 'The option % is still on some records. Change them first, then remove it.', gone
          using errcode = '23514';
      end if;
    end if;
  end if;
  if new.archived_at is null and (tg_op = 'INSERT' or old.archived_at is not null)
     and (select count(*) from public.property_definitions d
          where d.workspace_id = new.workspace_id and d.object = new.object and d.archived_at is null and d.id <> new.id) >= 100 then
    raise exception 'A firm keeps at most 100 properties for each kind of record. Archive one first.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_property_definition() from public;

create trigger property_definitions_guard
  before insert or update on public.property_definitions
  for each row execute function private.guard_property_definition();

-- Made, changed, archived and restored, in the audit log. Reordering alone isn't a change worth a line.
create or replace function private.audit_property_definition()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  what text;
  action text;
begin
  if tg_op = 'INSERT' then
    action := 'created';
  elsif old.archived_at is null and new.archived_at is not null then
    action := 'archived';
  elsif old.archived_at is not null and new.archived_at is null then
    action := 'restored';
  elsif (old.label, old.options, old.group_name, old.description)
        is distinct from (new.label, new.options, new.group_name, new.description) then
    action := 'changed';
  else
    return null;
  end if;
  what := format('the %s property %s', new.object, new.label);
  perform private.audit(new.workspace_id, 'property.' || action,
    initcap(left(action, 1)) || substr(action, 2) || ' ' || what,
    'property', new.id::text,
    jsonb_build_object('object', new.object, 'key', new.key, 'label', new.label, 'type', new.type)
      || case when action = 'changed' then jsonb_build_object('from', jsonb_build_object(
           'label', old.label, 'options', old.options, 'group', old.group_name, 'description', old.description))
         else '{}'::jsonb end);
  return null;
end;
$$;
revoke all on function private.audit_property_definition() from public;

create trigger property_definitions_audit
  after insert or update on public.property_definitions
  for each row execute function private.audit_property_definition();

-- ───────────────────────────── 2. the values ─────────────────────────────
-- Whether a value is one this property holds. A person is a member of the firm now.
-- Invoker: called from the values check it reads as that check's owner; called by a member, it sees only
-- their own firm's members, so it can't tell them who's in another firm.
create or replace function private.custom_value_ok(property public.property_definitions, value jsonb)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
declare
  t text := jsonb_typeof(value);
  s text := value #>> '{}';
  n numeric;
begin
  case property.type
    when 'text' then
      return t = 'string' and char_length(s) between 1 and 500 and s = btrim(s);
    when 'number' then
      return t = 'number' and abs(s::numeric) < 1e15;
    when 'money' then
      n := case when t = 'number' then s::numeric end;
      return n is not null and abs(n) < 1e13 and n = round(n, 2);
    when 'date' then
      return t = 'string' and s ~ '^\d{4}-\d{2}-\d{2}$' and to_char(s::date, 'YYYY-MM-DD') = s;
    when 'choice' then
      return t = 'string' and exists (select 1 from jsonb_array_elements(property.options) o where o ->> 'value' = s);
    when 'person' then
      return t = 'string' and s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and exists (select 1 from public.workspace_members m where m.workspace_id = property.workspace_id and m.user_id = s::uuid);
    else
      return false;
  end case;
exception when others then
  -- A date like 2027-02-30, or a number past what numeric holds.
  return false;
end;
$$;
revoke all on function private.custom_value_ok(public.property_definitions, jsonb) from public, anon;
grant execute on function private.custom_value_ok(public.property_definitions, jsonb) to authenticated, service_role;

-- Each key a write sets, changes or clears is held to its live property. Keys it leaves alone stay as
-- they are, an archived property's too. Trigger argument: the kind of record.
create or replace function private.check_custom_values()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before jsonb := case when tg_op = 'UPDATE' then old.properties else '{}'::jsonb end;
  k text;
  d public.property_definitions;
begin
  for k in
    select x from jsonb_object_keys(new.properties) x
    union
    select x from jsonb_object_keys(before) x
  loop
    continue when (before -> k) is not distinct from (new.properties -> k);
    select * into d from public.property_definitions p
    where p.workspace_id = new.workspace_id and p.object = tg_argv[0] and p.key = k and p.archived_at is null;
    if not found then
      raise exception 'There''s no % property "%" to fill in.', tg_argv[0], left(k, 60) using errcode = '23514';
    end if;
    if new.properties ? k and not private.custom_value_ok(d, new.properties -> k) then
      raise exception '% can''t hold %.', d.label, left((new.properties -> k)::text, 60) using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.check_custom_values() from public;

create trigger clients_check_custom_values
  before insert or update of properties on public.clients
  for each row execute function private.check_custom_values('client');
create trigger people_check_custom_values
  before insert or update of properties on public.people
  for each row execute function private.check_custom_values('person');
create trigger matters_check_custom_values
  before insert or update of properties on public.matters
  for each row execute function private.check_custom_values('matter');

-- ───────────────────────────── 3. editing a custom value ─────────────────────────────
-- update_property's compare-and-set, for one key of `properties`. Clearing it takes the key away.
create or replace function private.update_custom_property(
  target_object text,
  target_id uuid,
  prop_key text,
  seen jsonb,
  wanted jsonb
)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.record_table(target_object);
  saved jsonb;
  now_holds jsonb;
  touched integer;
  last_by text;
  last_at timestamptz;
begin
  if tbl is null or prop_key !~ '^[a-z][a-z0-9_]{0,39}$' then
    raise exception 'Only a property of a client, a person or a matter can be edited here' using errcode = '22023';
  end if;

  -- One statement: the check and the write can't be split by someone else's save.
  execute format(
    'update public.%I t
        set properties = case when $1 = ''null''::jsonb then t.properties - $4 else jsonb_set(t.properties, array[$4], $1) end
      where t.id = $2 and t.deleted_at is null and coalesce(t.properties -> $4, ''null''::jsonb) = $3
      returning coalesce(t.properties -> $4, ''null''::jsonb)',
    tbl)
  into saved
  using wanted, target_id, seen, prop_key;
  get diagnostics touched = row_count;
  if touched = 1 then
    return jsonb_build_object('saved', true, 'value', saved);
  end if;

  execute format('select coalesce(t.properties -> $2, ''null''::jsonb) from public.%I t where t.id = $1 and t.deleted_at is null', tbl)
  into now_holds using target_id, prop_key;
  get diagnostics touched = row_count;
  if touched = 0 then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  if now_holds = wanted then
    return jsonb_build_object('saved', true, 'value', now_holds);
  end if;

  select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
  from public.property_changes pc
  left join public.profiles p on p.id = pc.changed_by
  where pc.object = target_object and pc.record_id = target_id and pc.property = 'properties.' || prop_key
  order by pc.changed_at desc, pc.id desc
  limit 1;

  return jsonb_build_object('saved', false, 'reason', 'changed', 'value', now_holds, 'by', last_by, 'at', last_at);
end;
$$;
revoke all on function private.update_custom_property(text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function private.update_custom_property(text, uuid, text, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── 4. update_property ─────────────────────────────
-- As 20261209001500's, with a firm's own properties: 'properties.<key>' is edited by update_custom_property.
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
  -- A firm's own property: one key of the record's `properties`, held to its definition by the database.
  if update_property.property like 'properties.%' then
    return private.update_custom_property(target_object, target_id, substr(update_property.property, 12), seen, wanted);
  end if;

  if target_object = 'client' and update_property.property in ('name', 'email', 'phone', 'status', 'responsible_id',
       'originating_id', 'practice_area', 'domain', 'industry', 'address', 'source', 'ai_consent', 'client_since') then
    tbl := 'clients';
  elsif target_object = 'person' and update_property.property in ('first_name', 'last_name', 'email', 'phone', 'title',
       'company', 'client_roles') then
    tbl := 'people';
  elsif target_object = 'matter' and update_property.property in ('name', 'number', 'practice_area', 'jurisdiction',
       'fee_terms', 'lead_id', 'originating_id', 'engagement_status', 'conflicts_status') then
    tbl := 'matters';
  else
    raise exception 'Only a listed property of a client, a person or a matter can be edited here' using errcode = '22023';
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

-- ───────────────────────────── 5. the index views ─────────────────────────────
-- As 20261223000400's, with each matter's and each person's own values last. client_index has a client's already.
create or replace view public.matter_index with (security_invoker = on) as
select
  m.id,
  m.workspace_id,
  m.number,
  m.name,
  m.name_folded as sort_name,
  m.status,
  m.client_id,
  c.name as client_name,
  c.kind as client_kind,
  c.name_folded as client_sort_name,
  m.practice_area,
  m.jurisdiction,
  m.fee_terms,
  m.lead_id,
  l.display_name as lead_name,
  m.originating_id,
  o.display_name as originating_name,
  m.conflicts_status,
  m.engagement_status,
  m.opened_on,
  m.closed_on,
  m.intake_stage_id,
  i.name as intake_stage,
  m.intake_entered_at,
  m.work_stage_id,
  w.name as work_stage,
  m.work_entered_at,
  shown.id as stage_id,
  shown.name as stage_name,
  shown.entered_at as stage_entered_at,
  shown.limit_days as stalled_after_days,
  -- Whole days on the firm's calendar since the matter entered the stage, past the stage's limit: on
  -- the limit's own day it hasn't stalled yet, and on the day after it has (core's isStalled).
  coalesce(
    (now() at time zone f.timezone)::date - (shown.entered_at at time zone f.timezone)::date > shown.limit_days,
    false
  ) as stalled,
  next_task.title as next_task_title,
  next_task.due_at as next_task_due,
  -- As on the record: the latest live note, call or meeting, completed task, or filed thread; never past now.
  (
    select max(least(a.at, now())) from (
      select x.occurred_at as at from public.activities x
        where x.matter_id = m.id and x.workspace_id = m.workspace_id and x.deleted_at is null
      union all
      select t.completed_at from public.tasks t
        where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.deleted_at is null and t.completed_at is not null
      union all
      select th.last_message_at from public.mail_threads th
        where th.matter_id = m.id and th.workspace_id = m.workspace_id
    ) a
  ) as last_activity_at,
  m.created_at,
  m.updated_at,
  m.search_text || ' ' || c.name_folded as search_text,
  -- How many names the last conflict search found: a board card asks for their review.
  coalesce(jsonb_array_length(m.conflicts_hits), 0) as conflicts_hit_count,
  -- A name joined the search after the last one ran: the card asks for a new search.
  m.conflicts_stale,
  -- Facts for filters (Slice 4): the roles of its parties on it now, its client's status, and its segments.
  coalesce(
    (select array_agg(distinct mp.role::text order by mp.role::text) from public.matter_parties mp
     where mp.matter_id = m.id and mp.removed_at is null),
    '{}'::text[]
  ) as party_roles,
  c.status as client_status,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'matter'
     where sm.record_id = m.id),
    '{}'::uuid[]
  ) as segment_ids,
  m.properties
from public.matters m
join public.workspaces f on f.id = m.workspace_id
join public.clients c on c.id = m.client_id
join public.pipeline_stages i on i.id = m.intake_stage_id
left join public.pipeline_stages w on w.id = m.work_stage_id
left join public.profiles l on l.id = m.lead_id
left join public.profiles o on o.id = m.originating_id
cross join lateral (
  select
    coalesce(w.id, i.id) as id,
    coalesce(w.name, i.name) as name,
    coalesce(m.work_entered_at, m.intake_entered_at) as entered_at,
    case when w.id is null then i.stalled_after_days else w.stalled_after_days end as limit_days
) shown
-- The next task: the soonest one still open, a dated one before one with no date.
left join lateral (
  select t.title, t.due_at
  from public.tasks t
  where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.completed_at is null and t.deleted_at is null
  order by t.due_at asc nulls last, t.created_at, t.id
  limit 1
) next_task on true
where m.deleted_at is null;

create or replace view public.person_index with (security_invoker = on) as
select
  p.id,
  'person'::text as record,
  p.workspace_id,
  concat_ws(' ', p.first_name, p.last_name) as name,
  p.name_folded as sort_name,
  p.email,
  p.phone,
  p.title,
  p.company,
  c.id as client_id,
  c.name as client_name,
  null::public.client_status as status,
  case when c.id is null then '{}'::text[] else p.client_roles end as contact_roles,
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.person_id = p.id and mp.removed_at is null),
    '{}'::text[]
  ) as party_roles,
  p.last_activity_at,
  p.created_at,
  p.search_text || coalesce(' ' || c.name_folded, '') as search_text,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'person'
     where sm.record_id = p.id),
    '{}'::uuid[]
  ) as segment_ids,
  p.properties
from public.people p
left join public.clients c on c.id = p.client_id and c.deleted_at is null
where p.deleted_at is null
union all
select
  c.id,
  'client'::text,
  c.workspace_id,
  c.name,
  c.name_folded,
  c.email,
  c.phone,
  null::text,
  null::text,
  null::uuid,
  null::text,
  c.status,
  '{}'::text[],
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.client_id = c.id and mp.removed_at is null),
    '{}'::text[]
  ),
  c.last_activity_at,
  c.created_at,
  c.search_text,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'person'
     where sm.record_id = c.id),
    '{}'::uuid[]
  ),
  -- A client's own properties are client properties, not a person's.
  '{}'::jsonb
from public.clients c
where c.kind = 'person' and c.deleted_at is null;
