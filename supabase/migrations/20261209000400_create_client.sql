-- From the shell branch's 20261207000000_create_client.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters, slice 1: Create client, with a conflict search before saving.
--
-- The conflict search now looks in one firm, and word by word. One firm: someone who belongs to
-- two firms must never see, or record, one firm's clients and parties while working in the other.
-- Word by word: "Jones Bakery" has to find Robert Jones, adverse party on Smith v. Jones, or the
-- check goes quiet just as the lawyer finishes typing the name. Names that match more of the words
-- come first. Filler words ("The", "LLC", "Group") are left out, unless they are all there is.
--
-- Creating a client from the app goes through create_client: it saves the client and, in the same
-- transaction, the conflict search on its name as the database ran it for the person creating it,
-- so a client.conflicts_checked audit event carries the search as evidence. The app makes the client's id
-- when the form opens, so the same form sent twice creates one client.

drop function public.conflict_search(text);

create function public.conflict_search(q text, ws uuid)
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
      (select count(*) from needles n where private.fold(c.name) like n.pattern)
    from public.clients c
    where c.workspace_id = ws and c.deleted_at is null
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      (select count(*) from needles n where private.fold(c.name) like n.pattern)
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and c.deleted_at is null
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      (select count(*) from needles n where private.fold(p.first_name || coalesce(' ' || p.last_name, '')) like n.pattern)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    where p.workspace_id = ws and p.deleted_at is null
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      (select count(*) from needles n where private.fold(mp.organization) like n.pattern)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, matched)
  where matched > 0
  order by matched desc, kind, name, matter_number nulls first
  limit 50
$$;

revoke all on function public.conflict_search(text, uuid) from public, anon;
grant execute on function public.conflict_search(text, uuid) to anon, authenticated, service_role;

-- The conflict search create_client ran is logged by private.audit_client (20261209000100).

-- Creates a client as the signed-in person (the firm's rules apply), with the conflict search on its
-- name kept in the audit event. Sent twice with the same id, it creates one client.
create function public.create_client(
  p_id uuid,
  p_firm uuid,
  p_kind public.client_kind,
  p_name text,
  p_status public.client_status default 'lead',
  p_email text default null,
  p_phone text default null,
  p_responsible uuid default null,
  p_practice_area text default null
)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  hits jsonb;
  violated text;
begin
  if p_status = 'former' then
    raise exception 'A new client is a lead or a client, not a former client' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into hits
  from public.conflict_search(p_name, p_firm) h;
  perform set_config('spector.conflict_check', jsonb_build_object('query', btrim(p_name), 'hits', hits)::text, true);

  -- Not ON CONFLICT: that checks the new row against the read wall, which can't see it yet. A
  -- second send that races the first meets the primary key and finds the first's client below.
  if not exists (select 1 from public.clients c where c.id = p_id) then
    begin
      insert into public.clients (id, workspace_id, kind, name, status, email, phone, responsible_id, practice_area, created_by)
      values (
        p_id, p_firm, p_kind, btrim(p_name), p_status,
        nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''), p_responsible, nullif(btrim(p_practice_area), ''), (select auth.uid())
      );
    exception when unique_violation then
      get stacked diagnostics violated = constraint_name;
      if violated is distinct from 'clients_pkey' then
        raise;
      end if;
    end;
  end if;

  perform set_config('spector.conflict_check', '', true);

  -- Sent twice, the second call finds the first's client. An id in use anywhere else finds nothing.
  if not exists (select 1 from public.clients c where c.id = p_id and c.workspace_id = p_firm) then
    raise exception 'The client was not created' using errcode = 'P0002';
  end if;
  return p_id;
end;
$$;

revoke all on function public.create_client(uuid, uuid, public.client_kind, text, public.client_status, text, text, uuid, text)
  from public, anon;
grant execute on function public.create_client(uuid, uuid, public.client_kind, text, public.client_status, text, text, uuid, text)
  to anon, authenticated, service_role;
