-- Phase 1, Slice 3: guided setup. A firm's owner walks through four steps (profile, brand, data, team) once,
-- and a checklist on Home keeps what is left (docs/phases/phase-1-guided-setup.md).
--
-- 1. Whether a step is done is never stored: public.firm_setup works it out from the firm's own data, so the
--    checklist can't drift from what the firm has. The step list lives in @spector/core's firm/setup.ts.
-- 2. The only state is two times on the firm's row: when setup was first opened (Home sends the owner there
--    once, before that) and when the checklist was hidden. Owners and admins set them: the column grant below,
--    under the existing workspaces_update_admin policy. The audit trigger fires on the profile's columns only.
-- 3. Firms that already exist count as opened, so nobody is sent through setup by a migration.

alter table public.workspaces
  add column setup_started_at timestamptz,
  add column setup_hidden_at timestamptz;

update public.workspaces set setup_started_at = now() where kind = 'org';

grant update (setup_started_at, setup_hidden_at) on public.workspaces to authenticated;

-- What the firm's setup has done, for a member of the firm; no row for anyone else or a personal workspace.
-- Clients (not deleted ones) and the team are counted firm-wide (a walled matter can't hide them), and only as yes or no.
create or replace function public.firm_setup(ws uuid)
returns table (profile boolean, brand boolean, data boolean, team boolean, started_at timestamptz, hidden_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_workspace_member(ws) then
    return;
  end if;
  return query
    select
      w.size is not null and cardinality(w.states) > 0 and cardinality(w.practice_areas) > 0,
      exists (select 1 from public.brand_kits k where k.workspace_id = w.id and k.stage = 'published'),
      exists (select 1 from public.clients c where c.workspace_id = w.id and c.deleted_at is null),
      (select count(*) from public.workspace_members m where m.workspace_id = w.id) > 1
        or exists (select 1 from public.member_invites i where i.workspace_id = w.id),
      w.setup_started_at,
      w.setup_hidden_at
    from public.workspaces w
    where w.id = ws and w.kind = 'org';
end;
$$;
revoke all on function public.firm_setup(uuid) from public;
grant execute on function public.firm_setup(uuid) to authenticated, service_role;
