-- From the shell branch's 20261206000400_unanswered_from_outside.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters, slice 1: an email needs attention only while the last word in its thread
-- came from outside the firm. A colleague's reply answers it, including one that reached the
-- mailbox owner as a copy and so reads as inbound in their mailbox.

-- Whether `candidate` is one of the firm's own addresses: a member's sign-in address or one of the
-- firm's mailboxes. A signed-in person only gets an answer for their own firm, so nobody can test
-- addresses against another firm's people. The server (no signed-in person) may always ask.
-- (The parameter isn't called `address`: in a SQL function a column of that name would win.)
create or replace function private.is_firm_address(ws uuid, candidate text)
returns boolean language sql stable security definer set search_path = '' as $$
  select ((select auth.uid()) is null or private.is_workspace_member(ws)) and (
    exists (
      select 1 from public.workspace_members m
      join auth.users u on u.id = m.user_id
      where m.workspace_id = ws and lower(u.email) = lower(btrim(candidate))
    )
    or exists (
      select 1 from public.mailboxes mb
      where mb.workspace_id = ws and lower(mb.address) = lower(btrim(candidate))
    )
  )
$$;
revoke all on function private.is_firm_address(uuid, text) from public;
grant execute on function private.is_firm_address(uuid, text) to authenticated, service_role;

-- Same columns as before; only unanswered_emails changes.
create or replace view public.client_index with (security_invoker = on) as
select
  c.id,
  c.workspace_id,
  c.kind,
  c.name,
  private.fold(c.name) as sort_name,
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

