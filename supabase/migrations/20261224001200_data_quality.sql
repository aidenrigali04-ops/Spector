-- M1 Clients and matters, Task 33c: the data quality list's dismissals.
--
-- The list itself is read from the records (formatting, people with no role at their client, clients gone
-- quiet); only what someone in the firm dismissed is kept here, with the value they dismissed, so a suggestion
-- comes back if the value changes. Members who can see the record read, add and remove dismissals, adding only
-- in their own name. No one edits one: a dismissal is taken back and made again.

create table public.data_quality_dismissals (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person')),
  record_id uuid not null,
  -- 'format:<property>' for a formatting suggestion, 'roles' for a person with no role, 'stale' for a quiet client.
  issue text not null check (issue ~ '^(format:[a-z_]+|roles|stale)$'),
  -- The value dismissed: the text as written, the empty roles, or when the client was last active.
  value jsonb not null,
  dismissed_by uuid not null default auth.uid() references auth.users (id),
  dismissed_at timestamptz not null default now(),
  primary key (object, record_id, issue)
);
create index data_quality_dismissals_workspace_idx on public.data_quality_dismissals (workspace_id);
create index data_quality_dismissals_dismissed_by_idx on public.data_quality_dismissals (dismissed_by);

-- The record is the firm's, and the member can see it.
create or replace function private.can_see_firm_record(ws uuid, kind text, rec uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws)
    and case kind
      when 'client' then exists (select 1 from public.clients c where c.id = rec and c.workspace_id = ws)
      when 'person' then exists (select 1 from public.people p where p.id = rec and p.workspace_id = ws)
      else false
    end
    and private.can_see_record(ws, kind, rec);
$$;
revoke all on function private.can_see_firm_record(uuid, text, uuid) from public, anon;
grant execute on function private.can_see_firm_record(uuid, text, uuid) to authenticated, service_role;

alter table public.data_quality_dismissals enable row level security;
revoke all on public.data_quality_dismissals from anon;
revoke update, truncate on public.data_quality_dismissals from authenticated;
create policy data_quality_dismissals_select on public.data_quality_dismissals for select to authenticated
  using ((select private.can_see_firm_record(workspace_id, object, record_id)));
create policy data_quality_dismissals_insert on public.data_quality_dismissals for insert to authenticated
  with check (dismissed_by = (select auth.uid()) and (select private.can_see_firm_record(workspace_id, object, record_id)));
create policy data_quality_dismissals_delete on public.data_quality_dismissals for delete to authenticated
  using ((select private.can_see_firm_record(workspace_id, object, record_id)));
