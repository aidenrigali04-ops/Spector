-- From the shell branch's 20261207000100_folded_names.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- Review of M1 slice 1: names are folded once, when they're written.
--
-- The conflict search folded every client's, person's and organization party's name for every word
-- of every search, and the index's default order folded every client's name on every page. The
-- fold's translate() over its Latin table is what costs: one conflict search took 18 seconds at
-- 10,000 clients, and the first page of the index 1.4 seconds (PGlite). Folded names are now
-- stored beside the names, so both compare stored text, and an index serves the default order a
-- page at a time.

-- A stored generated column isn't computed yet when a BEFORE trigger runs, so comparing it would
-- count every update as an edit. The comparison now leaves out every generated column of the table
-- (search_text, and the folded names below), not a list that has to keep up with them.
create or replace function private.set_updated_at_on_edit()
returns trigger language plpgsql set search_path = '' as $$
declare
  ignored text[] := array['updated_at', 'last_activity_at'] || array(
    select a.attname::text from pg_catalog.pg_attribute a
    where a.attrelid = tg_relid and a.attgenerated <> '' and not a.attisdropped
  );
begin
  if (to_jsonb(new) - ignored) is distinct from (to_jsonb(old) - ignored) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

alter table public.clients
  add column name_folded text generated always as (private.fold(name)) stored;
alter table public.people
  add column name_folded text generated always as (private.fold(first_name || coalesce(' ' || last_name, ''))) stored;
alter table public.matter_parties
  add column organization_folded text generated always as (private.fold(organization)) stored;

-- The index's default order: the firm's live clients by folded name, then id.
create index clients_live_name_folded_idx on public.clients (workspace_id, name_folded, id) where deleted_at is null;

-- Same columns as before; sort_name now reads the stored folded name.
create or replace view public.client_index with (security_invoker = on) as
select
  c.id,
  c.workspace_id,
  c.kind,
  c.name,
  c.name_folded as sort_name,
  c.email,
  c.phone,
  c.domain,
  c.status,
  c.practice_area,
  c.industry,
  c.source,
  c.address,
  c.ai_consent,
  c.client_since,
  c.responsible_id,
  r.display_name as responsible_name,
  c.originating_id,
  o.display_name as originating_name,
  c.last_activity_at,
  c.created_at,
  c.updated_at,
  c.properties,
  c.search_text,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'open') as open_matters,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'intake') as intake_matters,
  (select count(*) from public.tasks t
    where t.client_id = c.id and t.completed_at is null and t.deleted_at is null and t.due_at < now()) as overdue_tasks,
  (select count(*) from public.mail_threads th
    where th.client_id = c.id and th.last_message_at < now() - interval '2 days'
      and (select mm.direction = 'inbound' and not private.is_firm_address(th.workspace_id, mm.from_address)
           from public.mail_messages mm
           where mm.thread_id = th.id order by mm.sent_at desc limit 1)) as unanswered_emails,
  coalesce((select string_agg(m.number, ' ' order by m.number) from public.matters m where m.client_id = c.id), '')
    as matter_numbers
from public.clients c
left join public.profiles r on r.id = c.responsible_id
left join public.profiles o on o.id = c.originating_id
where c.deleted_at is null;

-- Same search as before, over the stored folded names.
create or replace function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text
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
  select kind, record_id, name, matter_id, matter_name, matter_number, role, status
  from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.clients c
    where c.workspace_id = ws and c.deleted_at is null
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and c.deleted_at is null
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      (select count(*) from needles n where p.name_folded like n.pattern)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    where p.workspace_id = ws and p.deleted_at is null
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      (select count(*) from needles n where mp.organization_folded like n.pattern)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, matched)
  where matched > 0
  order by matched desc, kind, name, matter_number nulls first
  limit 50
$$;
