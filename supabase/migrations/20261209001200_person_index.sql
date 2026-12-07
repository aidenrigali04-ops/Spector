-- From the shell branch's 20261207000800_person_index.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: People, as HubSpot's contacts index.
--
-- Everyone the firm deals with, in one list: the people at its clients, the parties and counsel on
-- its matters, and its individual clients, who have a client record rather than a person record.
-- One row per live person and per live individual client. Read as the signed-in member
-- (security_invoker), so a firm sees only its own, as with every other table.
--
-- A person's client is their live client only: someone whose client was deleted shows no client,
-- and no roles there, until it's restored. An individual client's status says where they stand
-- (lead, client, former); a person has none of their own. Search covers the name, email, phone
-- digits and company, and for a contact their client's name.

create view public.person_index with (security_invoker = on) as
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
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp where mp.person_id = p.id),
    '{}'::text[]
  ) as party_roles,
  p.last_activity_at,
  p.created_at,
  p.search_text || coalesce(' ' || c.name_folded, '') as search_text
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
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp where mp.client_id = c.id),
    '{}'::text[]
  ),
  c.last_activity_at,
  c.created_at,
  c.search_text
from public.clients c
where c.kind = 'person' and c.deleted_at is null;

revoke all on public.person_index from anon;
grant select on public.person_index to authenticated, service_role;

-- The list's default order, a page at a time: the firm's live people by folded name.
create index people_live_name_folded_idx on public.people (workspace_id, name_folded, id) where deleted_at is null;
