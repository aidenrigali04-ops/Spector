-- From the shell branch's 20261207000700_follows_and_deleted.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: follow a record, and what the firm deleted.
--
-- 1. Follows. A member follows a client, person or matter to hear about it (the notices come with
--    Messages). Each member's follows are their own: no one else reads, adds or removes them. Only
--    a live record the member can see in their own firm can be followed; anything else is refused
--    exactly as a record that doesn't exist. Leaving the firm, or the record being removed for
--    good, ends the follow.
-- 2. A client's record reads a client deleted in the last 90 days, with who deleted it, so its
--    address can say so and offer Restore. The index still lists only live clients: client_index
--    becomes the live part of client_records, so the two can't drift apart.
-- 3. Recently deleted: the firm's clients and people deleted in the last 90 days, and when each
--    is removed for good. Restoring is allowed for exactly as long (see check_deletion).

-- ───────────────────────────── 1. follows ─────────────────────────────
create table public.follows (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  object text not null check (object in ('client', 'person', 'matter')),
  record_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, object, record_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index follows_record_idx on public.follows (object, record_id);
create index follows_member_idx on public.follows (workspace_id, user_id);

-- Run as the member, not as the owner: a record their firm's walls hide from them can't be
-- followed, and the refusal reads the same as for one that was never there.
create or replace function private.check_follow()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.clients c
      where new.object = 'client' and c.id = new.record_id and c.workspace_id = new.workspace_id and c.deleted_at is null
    union all
    select 1 from public.people p
      where new.object = 'person' and p.id = new.record_id and p.workspace_id = new.workspace_id and p.deleted_at is null
    union all
    select 1 from public.matters m
      where new.object = 'matter' and m.id = new.record_id and m.workspace_id = new.workspace_id
  ) then
    raise exception 'There''s no such record to follow.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function private.check_follow() from public, anon, authenticated;

create trigger follows_check before insert or update on public.follows
  for each row execute function private.check_follow();

-- A record removed for good takes everyone's follows of it along.
create or replace function private.forget_follows()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows f
  where f.object = case tg_table_name when 'clients' then 'client' when 'people' then 'person' else 'matter' end
    and f.record_id = old.id;
  return null;
end;
$$;
revoke all on function private.forget_follows() from public, anon, authenticated;

create trigger clients_forget_follows after delete on public.clients
  for each row execute function private.forget_follows();
create trigger people_forget_follows after delete on public.people
  for each row execute function private.forget_follows();
create trigger matters_forget_follows after delete on public.matters
  for each row execute function private.forget_follows();

alter table public.follows enable row level security;
create policy follows_select_own on public.follows for select to authenticated
  using (user_id = (select auth.uid()));
create policy follows_insert_own on public.follows for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
create policy follows_delete_own on public.follows for delete to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.follows from anon;

-- ───────────────────────────── 2. a deleted client's record ─────────────────────────────
create index clients_deleted_at_idx on public.clients (workspace_id, deleted_at) where deleted_at is not null;
create index people_deleted_at_idx on public.people (workspace_id, deleted_at) where deleted_at is not null;

create view public.client_records with (security_invoker = on) as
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
    as matter_numbers,
  c.deleted_at,
  c.deleted_by,
  d.display_name as deleted_by_name
from public.clients c
left join public.profiles r on r.id = c.responsible_id
left join public.profiles o on o.id = c.originating_id
left join public.profiles d on d.id = c.deleted_by
where c.deleted_at is null or c.deleted_at >= now() - interval '90 days';

revoke all on public.client_records from anon;
grant select on public.client_records to authenticated, service_role;

create or replace view public.client_index with (security_invoker = on) as
select
  id, workspace_id, kind, name, sort_name, email, phone, domain, status, practice_area, industry, source, address,
  ai_consent, client_since, responsible_id, responsible_name, originating_id, originating_name, last_activity_at,
  created_at, updated_at, properties, search_text, open_matters, intake_matters, overdue_tasks, unanswered_emails,
  matter_numbers
from public.client_records
where deleted_at is null;

-- ───────────────────────────── 3. recently deleted ─────────────────────────────
create view public.deleted_records with (security_invoker = on) as
select 'client'::text as object, c.id, c.workspace_id, c.name, c.deleted_at, d.display_name as deleted_by_name,
  c.deleted_at + interval '90 days' as purge_after
from public.clients c
left join public.profiles d on d.id = c.deleted_by
where c.deleted_at >= now() - interval '90 days'
union all
select 'person'::text, p.id, p.workspace_id, concat_ws(' ', p.first_name, p.last_name), p.deleted_at, d.display_name,
  p.deleted_at + interval '90 days'
from public.people p
left join public.profiles d on d.id = p.deleted_by
where p.deleted_at >= now() - interval '90 days';

revoke all on public.deleted_records from anon;
grant select on public.deleted_records to authenticated, service_role;
