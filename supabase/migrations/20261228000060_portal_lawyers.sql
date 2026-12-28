-- Client portal: "Your lawyer" on the first page (docs/phases/phase-3-client-portal.md). No AI.
--
-- 1. Who: the lead attorney of each matter the firm acts for them on, of those the portal shows them. It acts from when
--    their engagement is signed, or the matter is open, until it's closed. For a client with no such lead, the client's
--    responsible attorney, once the firm acts for them or has them down as a client. An inquiry has nobody: the firm
--    hasn't said it acts for them. A matter whoever gave them the portal can't read says nothing here either, and
--    neither does a lead its wall keeps out.
-- 2. How to reach them: only what's out already. The phone is the firm's own, while its public page is published. An
--    email is there when the lawyer's published profile shows it; the one they sign in with is never told otherwise.
--
-- A function of its own, as meetings have, so that public.portal_home stays as it is.

create or replace function public.portal_lawyers(p_address text, p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  return (
    with mine as materialized (
      select c.id, c.workspace_id, c.status, c.responsible_id
      from public.portal_access a join public.clients c on c.id = a.client_id and c.deleted_at is null
      where a.account_id = acc.id and private.portal_shows(acc.id, c.id, null)
    ),
    acts as materialized (
      select c.id as client_id, m.id, m.lead_id
      from mine c join public.matters m on m.client_id = c.id and m.deleted_at is null
      where m.status <> 'closed' and (m.status = 'open' or m.engagement_status = 'signed') and private.portal_shows(acc.id, c.id, m.id)
    ),
    leads as materialized (
      select distinct x.client_id, x.lead_id as user_id
      from acts x where x.lead_id is not null and private.agreement_member_reads_matter(x.lead_id, x.id)
    ),
    lawyers as (
      select p.id, p.display_name as name, array_agg(x.client_id order by x.client_id) as clients
      from (
        select l.client_id, l.user_id from leads l
        union
        select c.id, c.responsible_id from mine c
        where c.responsible_id is not null and (c.status = 'client' or exists (select 1 from acts x where x.client_id = c.id))
          and not exists (select 1 from leads l where l.client_id = c.id)
      ) x
      join public.profiles p on p.id = x.user_id and btrim(coalesce(p.display_name, '')) <> ''
      where exists (select 1 from public.workspace_members w
                    where w.workspace_id = acc.workspace_id and w.user_id = x.user_id and w.role::text in ('owner', 'admin', 'attorney'))
      group by p.id, p.display_name
    )
    select jsonb_build_object(
      'phone', (select f.phone from public.firm_pages f where f.workspace_id = acc.workspace_id and f.published),
      'lawyers', coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'clients', l.clients,
          'email', (select v.content ->> 'email' from public.member_profile_versions v
                    where v.user_id = l.id and v.workspace_id = acc.workspace_id and v.status = 'published'))
        order by l.name, l.id), '[]'))
    from lawyers l
  );
end;
$$;
revoke all on function public.portal_lawyers(text, text) from public, anon;
grant execute on function public.portal_lawyers(text, text) to authenticated, service_role;
