-- Agreements (PandaDoc): templates, agreements, their recipients and their audit trail.
--
-- What the database keeps true about agreements, whatever a request says:
--
-- 1. Walls. An agreement is filed under a client, and optionally on one of that client's matters, and it sits
--    behind their walls as documents do (private.can_see_linked). Its recipients and its trail follow it. A
--    member can't file one on a matter or under a client they can't read: it fails as a missing one does.
-- 2. An agreement filed on a matter is that matter's client's, and nothing new is filed under a deleted client
--    or on a deleted matter.
-- 3. Only a draft changes. Its body, variables, settings and recipients are a member's to edit while it is a
--    draft; once sent they are frozen, and a member who wants to change it reverts it to a draft first.
-- 4. Its status moves only through the agreement_* functions, never by a member's update: a member can't mark
--    an agreement signed. Who sent, voided or completed it, and when, are the database's to say.
-- 5. Only lawyers (owners, admins and attorneys) send, remind and void. Paralegals and staff prepare.
-- 6. The trail (agreement_events) is append-only and written only by the database. Each line names the
--    agreement, and reads through its wall.
-- 7. Removing is soft: a removed agreement keeps its row and comes back for 30 days. Removing and restoring are
--    audited, behind the agreement's wall.
-- 8. A member can't write an agreement in a colleague's name. Its owner is one of the firm's people.
-- 9. Spector's six starter templates ship here. Their body is a small markup (@spector/core/agreements reads it:
--    "# " headings, "- " list items, {{Variable.Key}} and [[field:role]]), so it reads as the letter it is.

-- ───────────────────────────── who sends ─────────────────────────────
-- A lawyer of the firm: its owners, admins and attorneys.
create or replace function private.agreement_can_send(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
      and m.role::text in ('owner', 'admin', 'attorney')
  );
$$;
revoke all on function private.agreement_can_send(uuid) from public;
grant execute on function private.agreement_can_send(uuid) to authenticated, service_role;

-- ───────────────────────────── templates ─────────────────────────────
-- Spector's starters have no firm and every signed-in member reads them. A firm's own come with Slice 5.
create table public.agreement_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  category text not null check (category in ('engagement', 'fees', 'confidentiality', 'conflicts', 'other')),
  description text not null default '' check (length(description) <= 300),
  -- The parties who sign, in signing order: [{"key": "client", "label": "Client", "kind": "signer"}, …].
  roles jsonb not null check (jsonb_typeof(roles) = 'array' and jsonb_array_length(roles) between 1 and 10),
  body text not null check (length(body) between 1 and 60000),
  source text not null check (source in ('firm', 'spector')),
  created_at timestamptz not null default now(),
  check ((source = 'spector') = (workspace_id is null))
);
create index agreement_templates_workspace_idx on public.agreement_templates (workspace_id);
create unique index agreement_templates_starter_name_idx on public.agreement_templates (name) where workspace_id is null;

alter table public.agreement_templates enable row level security;
revoke all on public.agreement_templates from anon, authenticated;
grant select on public.agreement_templates to authenticated;
create policy agreement_templates_select on public.agreement_templates for select to authenticated
  using (workspace_id is null or (select private.is_workspace_member(workspace_id)));

-- ───────────────────────────── agreements ─────────────────────────────
create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid,
  title text not null default 'Untitled agreement' check (length(title) between 1 and 200),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'viewed', 'completed', 'declined', 'expired', 'voided')),
  -- The editor's document (ProseMirror JSON, with variable and field nodes) and its plain text.
  content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb
    check (jsonb_typeof(content) = 'object'),
  body_text text not null default '' check (length(body_text) <= 200000),
  -- {"Client.Name": "Bellhaven Marine Supply Inc.", …}: each variable's value, as text.
  variables jsonb not null default '{}'::jsonb check (jsonb_typeof(variables) = 'object'),
  search_text text generated always as (private.fold(title) || ' ' || private.fold(body_text)) stored,
  template_id uuid references public.agreement_templates (id) on delete set null,
  -- What it's worth to the firm (a fee, a retainer), in cents, when it has a value.
  value_cents bigint check (value_cents is null or value_cents between 0 and 100000000000),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  -- Recipients sign one after another, in their order, or all at once.
  signing_order boolean not null default false,
  expires_at timestamptz,
  -- Auto-reminders: the first this many days after sending, then every this many days. Null: none.
  remind_every_days integer default 3 check (remind_every_days is null or remind_every_days between 1 and 30),
  email_subject text check (email_subject is null or length(email_subject) between 1 and 200),
  email_message text check (email_message is null or length(email_message) <= 4000),
  owner_id uuid not null default auth.uid() references auth.users (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id),
  -- Counts saves of a draft. A save names the revision it read; if someone saved since, it is refused.
  revision integer not null default 0,
  sent_at timestamptz,
  sent_by uuid references auth.users (id),
  completed_at timestamptz,
  voided_at timestamptz,
  voided_by uuid references auth.users (id),
  void_reason text check (void_reason is null or length(void_reason) between 1 and 500),
  -- What was sent: the body with its variables filled in, and its SHA-256, frozen at sending.
  sent_content jsonb,
  content_hash text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  check ((status = 'draft') = (sent_at is null)),
  check ((status = 'voided') = (voided_at is not null))
);
create index agreements_recent_idx on public.agreements (workspace_id, updated_at desc);
create index agreements_status_idx on public.agreements (workspace_id, status);
create index agreements_client_idx on public.agreements (client_id, workspace_id);
create index agreements_matter_idx on public.agreements (matter_id, workspace_id) where matter_id is not null;
create index agreements_owner_idx on public.agreements (owner_id);
create index agreements_created_by_idx on public.agreements (created_by);
create index agreements_updated_by_idx on public.agreements (updated_by) where updated_by is not null;
create index agreements_template_idx on public.agreements (template_id) where template_id is not null;
create index agreements_sent_by_idx on public.agreements (sent_by) where sent_by is not null;
create index agreements_voided_by_idx on public.agreements (voided_by) where voided_by is not null;
create index agreements_deleted_by_idx on public.agreements (deleted_by) where deleted_by is not null;

-- Title, as people see it: trimmed, never empty, at most 200 characters.
create or replace function private.agreement_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := regexp_replace(left(regexp_replace(coalesce(new.title, ''), '^\s+|\s+$', '', 'g'), 200), '\s+$', '');
  if new.title = '' then
    new.title := 'Untitled agreement';
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_normalize() from public, anon, authenticated;
create trigger agreements_normalize before insert or update of title on public.agreements
  for each row execute function private.agreement_normalize();

-- Filing, as a document's (20261222000000): a matter names its client, another client's matter is refused, a
-- walled matter or client fails as a missing one does, and nothing new goes under a deleted one.
create or replace function private.agreement_check_filing()
returns trigger language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  matter_client uuid;
  matter_deleted timestamptz;
  new_matter boolean := tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id;
  new_client boolean := tg_op = 'INSERT' or new.client_id is distinct from old.client_id;
begin
  if me is not null and new.matter_id is not null and new_matter then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null then
    select m.client_id, m.deleted_at into matter_client, matter_deleted from public.matters m
    where m.id = new.matter_id and m.workspace_id = new.workspace_id;
    if not found then
      raise exception 'An agreement is filed on a matter of its own firm.' using errcode = '23503';
    end if;
    if new.client_id is null then
      new.client_id := matter_client;
    elsif new.client_id <> matter_client then
      raise exception 'An agreement is filed on a matter of its own client.' using errcode = '23514';
    end if;
  end if;
  if me is not null then
    if new_client and new.client_id is not null and not private.can_read_client(new.client_id) then
      raise exception 'client not found' using errcode = '23503';
    end if;
    if new.matter_id is not null and matter_deleted is not null and new_matter then
      raise exception 'An agreement isn''t filed on a deleted matter.' using errcode = '23514';
    end if;
    if new_client and exists (select 1 from public.clients c
                              where c.id = new.client_id and c.workspace_id = new.workspace_id and c.deleted_at is not null) then
      raise exception 'An agreement isn''t filed under a deleted client.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_check_filing() from public, anon, authenticated;
create trigger agreements_check_filing before insert or update of client_id, matter_id on public.agreements
  for each row execute function private.agreement_check_filing();

-- A member's new agreement is a draft, theirs, now. Only a draft's own columns change by a member's update, and
-- each such change is a new revision; the lifecycle columns move only inside the agreement_* functions. A
-- member's own statement runs as `authenticated`; inside a security-definer function it runs as the function's
-- owner, so that is how the guard tells them apart (as 20261210000000's invitation guards do). A setting a
-- member could set themselves would be no guard at all.
create or replace function private.agreement_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  member boolean := me is not null and current_user in ('anon', 'authenticated');
  -- A draft's own: what a member edits.
  editable constant text[] := '{title,content,body_text,variables,client_id,matter_id,template_id,value_cents,currency,signing_order,expires_at,remind_every_days,email_subject,email_message}';
  -- Saying who and when, and the generated column: never an edit by themselves.
  quiet constant text[] := '{updated_at,updated_by,search_text,revision}';
  lifecycle_cols constant text[] := '{status,sent_at,sent_by,completed_at,voided_at,voided_by,void_reason,sent_content,content_hash}';
  edited boolean;
begin
  if tg_op = 'INSERT' then
    if member then
      new.status := 'draft';
      new.created_at := now();
      new.updated_at := now();
      new.updated_by := me;
      new.revision := 0;
      new.sent_at := null;
      new.sent_by := null;
      new.completed_at := null;
      new.voided_at := null;
      new.voided_by := null;
      new.void_reason := null;
      new.sent_content := null;
      new.content_hash := null;
      new.deleted_at := null;
      new.deleted_by := null;
    else
      new.updated_by := coalesce(new.updated_by, new.created_by);
    end if;
    return new;
  end if;

  if member then
    -- Filed once: moving one would carry it across a wall unseen. A new agreement is filed elsewhere instead.
    if new.client_id is distinct from old.client_id or new.matter_id is distinct from old.matter_id then
      raise exception 'An agreement stays filed where it was made.' using errcode = '42501';
    end if;
    -- A sent agreement is a record: only a lawyer removes or restores one.
    if new.deleted_at is distinct from old.deleted_at and old.status <> 'draft'
       and not private.agreement_can_send(old.workspace_id) then
      raise exception 'Only a lawyer removes or restores an agreement that was sent.' using errcode = '42501';
    end if;
    if (to_jsonb(new) - editable - quiet - '{deleted_at,deleted_by}'::text[])
       is distinct from (to_jsonb(old) - editable - quiet - '{deleted_at,deleted_by}'::text[]) then
      if exists (select 1 from jsonb_object_keys(to_jsonb(new)) k
                 where k = any (lifecycle_cols) and to_jsonb(new) -> k is distinct from to_jsonb(old) -> k) then
        raise exception 'An agreement''s status changes only by sending, signing, voiding or reverting it.' using errcode = '42501';
      end if;
      if new.owner_id is distinct from old.owner_id then
        raise exception 'Who owns an agreement can''t be changed.' using errcode = '42501';
      end if;
      if new.created_at is distinct from old.created_at then
        raise exception 'When an agreement was made can''t be changed.' using errcode = '42501';
      end if;
    end if;
    edited := (to_jsonb(new) - quiet - '{deleted_at,deleted_by}'::text[])
              is distinct from (to_jsonb(old) - quiet - '{deleted_at,deleted_by}'::text[]);
    if edited and old.status <> 'draft' then
      raise exception 'A sent agreement can''t be edited. Revert it to a draft first.' using errcode = 'P0001',
        hint = 'agreement_not_draft';
    end if;
    if edited then
      new.revision := old.revision + 1;
      new.updated_at := now();
      new.updated_by := me;
    elsif new.updated_at is distinct from old.updated_at or new.updated_by is distinct from old.updated_by
          or new.revision is distinct from old.revision then
      raise exception 'Who last changed an agreement, and when, can''t be set.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- The server, or a lifecycle function: who and when follow the change.
  if (to_jsonb(new) - quiet - '{deleted_at,deleted_by}'::text[])
     is distinct from (to_jsonb(old) - quiet - '{deleted_at,deleted_by}'::text[]) then
    new.updated_at := now();
    new.updated_by := coalesce(me, new.updated_by);
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_guard() from public, anon, authenticated;
create trigger agreements_guard before insert or update on public.agreements
  for each row execute function private.agreement_guard();

create trigger agreements_keep_attribution before update on public.agreements
  for each row execute function private.keep_attribution();
create trigger agreements_stamp_deletion before update of deleted_at, deleted_by on public.agreements
  for each row execute function private.stamp_deletion();
create trigger zz_agreements_owner_id_fkey before insert or update of owner_id, workspace_id on public.agreements
  for each row execute function private.require_firm_member('owner_id', 'agreements_owner_id_fkey');

-- A removed agreement comes back for 30 days, as a document does.
create or replace function private.agreement_check_restore()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null and new.deleted_at is null
     and auth.uid() is not null and old.deleted_at < now() - interval '30 days' then
    raise exception 'expired' using errcode = 'P0001', hint = 'A removed agreement can be restored for 30 days.';
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_check_restore() from public, anon, authenticated;
create trigger agreements_check_restore before update of deleted_at on public.agreements
  for each row execute function private.agreement_check_restore();

alter table public.agreements enable row level security;
revoke all on public.agreements from anon, authenticated;
grant select, insert, update on public.agreements to authenticated;
create policy agreements_linked_all on public.agreements for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)));
-- Nobody writes an agreement in someone else's name.
create policy agreements_insert_as_self on public.agreements as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid()));

-- A draft's recipients are part of it: changing one moves its last change, as the member who changed it.
create or replace function private.agreement_touch(ag uuid)
returns void language sql security definer set search_path = '' as $$
  update public.agreements set updated_at = now(), updated_by = coalesce(auth.uid(), updated_by)
  where id = ag and status = 'draft' and deleted_at is null
    and (auth.uid() is null or private.can_see_linked(workspace_id, client_id, matter_id));
$$;
revoke all on function private.agreement_touch(uuid) from public, anon;
grant execute on function private.agreement_touch(uuid) to authenticated, service_role;

-- ───────────────────────────── recipients ─────────────────────────────
create table public.agreement_recipients (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- The client-record person they are, when they're one.
  person_id uuid,
  name text not null check (length(name) between 1 and 200),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 320),
  role text not null default 'signer' check (role in ('signer', 'approver', 'cc')),
  -- Which of the template's parties they sign as ("client", "firm"), so the template's fields find them.
  role_key text check (role_key is null or role_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  signing_order integer not null default 1 check (signing_order between 1 and 50),
  color integer not null default 0 check (color between 0 and 7),
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'viewed', 'signed', 'approved', 'declined')),
  viewed_at timestamptz,
  completed_at timestamptz,
  decline_reason text check (decline_reason is null or length(decline_reason) between 1 and 1000),
  -- The signing link's secret, hashed (SHA-256, hex). The link itself is shown once, when it is made.
  token_hash text unique check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade,
  foreign key (person_id, workspace_id) references public.people (id, workspace_id)
);
create index agreement_recipients_agreement_idx on public.agreement_recipients (agreement_id, workspace_id, signing_order);
create index agreement_recipients_workspace_idx on public.agreement_recipients (workspace_id);
create index agreement_recipients_person_idx on public.agreement_recipients (person_id, workspace_id) where person_id is not null;
create unique index agreement_recipients_email_idx on public.agreement_recipients (agreement_id, lower(email));

-- Recipients change only while their agreement is a draft, and their signing state moves only inside the
-- agreement_* functions (or the server's signing page). Security invoker, so it knows a member's own statement.
create or replace function private.agreement_recipient_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  ag_id uuid := case when tg_op = 'DELETE' then old.agreement_id else new.agreement_id end;
  st text;
begin
  if auth.uid() is null or current_user not in ('anon', 'authenticated') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select a.status into st from public.agreements a where a.id = ag_id;
  if st is distinct from 'draft' then
    raise exception 'A sent agreement''s recipients can''t be changed. Revert it to a draft first.' using errcode = 'P0001',
      hint = 'agreement_not_draft';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.viewed_at := null;
    new.completed_at := null;
    new.decline_reason := null;
    new.token_hash := null;
    new.created_at := now();
  elsif tg_op = 'UPDATE' then
    if new.agreement_id is distinct from old.agreement_id or new.workspace_id is distinct from old.workspace_id then
      raise exception 'A recipient stays on their agreement.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status or new.viewed_at is distinct from old.viewed_at
       or new.completed_at is distinct from old.completed_at or new.decline_reason is distinct from old.decline_reason
       or new.token_hash is distinct from old.token_hash or new.created_at is distinct from old.created_at then
      raise exception 'A recipient''s signing state changes only as they sign.' using errcode = '42501';
    end if;
  end if;
  perform private.agreement_touch(ag_id);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.agreement_recipient_guard() from public, anon, authenticated;
create trigger agreement_recipients_guard before insert or update or delete on public.agreement_recipients
  for each row execute function private.agreement_recipient_guard();

-- A recipient who is a client-record person must be one the member can read.
create or replace function private.agreement_recipient_person()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and new.person_id is not null
     and (tg_op = 'INSERT' or new.person_id is distinct from old.person_id)
     and not private.can_read_person(new.person_id) then
    raise exception 'person not found' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_recipient_person() from public, anon, authenticated;
create trigger agreement_recipients_person before insert or update of person_id on public.agreement_recipients
  for each row execute function private.agreement_recipient_person();

alter table public.agreement_recipients enable row level security;
revoke all on public.agreement_recipients from anon, authenticated;
grant select, insert, update, delete on public.agreement_recipients to authenticated;
create policy agreement_recipients_through_agreement on public.agreement_recipients for all to authenticated
  using (exists (select 1 from public.agreements a
                 where a.id = agreement_recipients.agreement_id and a.workspace_id = agreement_recipients.workspace_id))
  with check (exists (select 1 from public.agreements a
                      where a.id = agreement_recipients.agreement_id and a.workspace_id = agreement_recipients.workspace_id));

-- ───────────────────────────── the trail ─────────────────────────────
-- Every step an agreement takes: made, sent, viewed, signed, declined, completed, voided, reminded, removed,
-- restored. Written by the database alone. ip and user_agent are a recipient's, from the signing page.
create table public.agreement_events (
  id bigint generated always as identity primary key,
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  recipient_id uuid references public.agreement_recipients (id) on delete set null,
  kind text not null check (kind in (
    'created', 'sent', 'viewed', 'signed', 'approved', 'declined', 'completed', 'voided', 'reverted',
    'reminded', 'expired', 'deleted', 'restored', 'link_copied')),
  actor_id uuid references auth.users (id),
  -- Who it was, as the trail shows them: a member's name, or a recipient's name and email.
  actor_label text,
  at timestamptz not null default now(),
  ip text check (ip is null or length(ip) <= 64),
  user_agent text check (user_agent is null or length(user_agent) <= 500),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_events_agreement_idx on public.agreement_events (agreement_id, workspace_id, at);
create index agreement_events_workspace_idx on public.agreement_events (workspace_id);
create index agreement_events_recipient_idx on public.agreement_events (recipient_id) where recipient_id is not null;
create index agreement_events_actor_idx on public.agreement_events (actor_id) where actor_id is not null;

alter table public.agreement_events enable row level security;
revoke all on public.agreement_events from anon, authenticated;
grant select on public.agreement_events to authenticated;
create policy agreement_events_through_agreement on public.agreement_events for select to authenticated
  using (exists (select 1 from public.agreements a
                 where a.id = agreement_events.agreement_id and a.workspace_id = agreement_events.workspace_id));

-- A member's name, as the trail shows it. Invoker: called by a member it reads only the profiles they may.
create or replace function private.agreement_member_label(u uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select coalesce(nullif(p.display_name, ''), p.email, 'Someone') from public.profiles p where p.id = u;
$$;
revoke all on function private.agreement_member_label(uuid) from public, anon;
grant execute on function private.agreement_member_label(uuid) to authenticated, service_role;

create or replace function private.agreement_log(
  ag public.agreements, p_kind text, p_recipient uuid default null, p_details jsonb default '{}'::jsonb,
  p_actor_label text default null, p_ip text default null, p_user_agent text default null
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  -- Members may execute this (every function is theirs to execute), but only the database's own definer code
  -- (the triggers here and the signing functions) runs it as the owner; a member calling it is refused.
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database writes the trail' using errcode = 'insufficient_privilege';
  end if;
  insert into public.agreement_events (agreement_id, workspace_id, recipient_id, kind, actor_id, actor_label, ip, user_agent, details)
  values (ag.id, ag.workspace_id, p_recipient, p_kind, me,
          coalesce(p_actor_label, case when me is not null then private.agreement_member_label(me) end),
          p_ip, left(p_user_agent, 500), p_details);
end;
$$;
revoke all on function private.agreement_log(public.agreements, text, uuid, jsonb, text, text, text) from public, anon;
grant execute on function private.agreement_log(public.agreements, text, uuid, jsonb, text, text, text) to authenticated, service_role;

-- Made, removed and restored: the trail, and the firm's audit log behind the agreement's wall.
create or replace function private.audit_agreement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.agreement_log(new, 'created', null, '{}'::jsonb,
      private.agreement_member_label(coalesce(auth.uid(), new.created_by)));
    perform private.audit(new.workspace_id, 'agreement.created', format('Created the agreement %s', new.title),
      'agreement', new.id::text, '{}'::jsonb, new.created_by, p_matter => new.matter_id, p_client => new.client_id);
    return null;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    perform private.agreement_log(new, 'deleted');
    perform private.audit(new.workspace_id, 'agreement.deleted', format('Removed the agreement %s', new.title),
      'agreement', new.id::text, '{}'::jsonb, new.deleted_by, p_matter => new.matter_id, p_client => new.client_id);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform private.agreement_log(new, 'restored');
    perform private.audit(new.workspace_id, 'agreement.restored', format('Restored the agreement %s', new.title),
      'agreement', new.id::text, jsonb_build_object('deleted_at', old.deleted_at),
      p_matter => new.matter_id, p_client => new.client_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_agreement() from public, anon, authenticated;
create trigger agreements_audit_insert after insert on public.agreements
  for each row execute function private.audit_agreement();
create trigger agreements_audit_update after update of deleted_at on public.agreements
  for each row execute function private.audit_agreement();

-- ───────────────────────────── the index ─────────────────────────────
-- One row per agreement the reader may see, with its client, matter, owner, recipients (in signing order, each
-- with their state) and the last step in its trail. Removed ones are listed too, with deleted_at: readers
-- filter. Security invoker, so it shows only what the reader may see.
create view public.agreement_index with (security_invoker = on) as
select
  a.id,
  a.workspace_id,
  a.title,
  a.status,
  a.client_id,
  c.name as client_name,
  a.matter_id,
  m.number as matter_number,
  m.name as matter_title,
  a.owner_id,
  coalesce(nullif(op.display_name, ''), op.email) as owner_name,
  a.value_cents,
  a.currency,
  a.template_id,
  a.signing_order,
  a.expires_at,
  a.sent_at,
  a.completed_at,
  a.created_at,
  a.updated_at,
  a.deleted_at,
  a.search_text,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'email', r.email, 'role', r.role, 'status', r.status,
      'signing_order', r.signing_order, 'color', r.color) order by r.signing_order, r.created_at)
    from public.agreement_recipients r where r.agreement_id = a.id and r.workspace_id = a.workspace_id
  ), '[]'::jsonb) as recipients,
  -- The last step: the trail's last line, or an edit of the draft made after it (a second's grace, so the
  -- recipients written with a new agreement don't read as an edit).
  case when ev.at is null or a.updated_at > ev.at + interval '1 second' then 'edited' else ev.kind end as last_event_kind,
  greatest(a.updated_at, coalesce(ev.at, a.updated_at)) as last_event_at,
  case when ev.at is null or a.updated_at > ev.at + interval '1 second'
       then coalesce(nullif(up.display_name, ''), up.email) else ev.actor_label end as last_event_actor,
  greatest(a.updated_at, coalesce(ev.at, a.updated_at)) as last_activity_at
from public.agreements a
join public.clients c on c.id = a.client_id and c.workspace_id = a.workspace_id
left join public.matters m on m.id = a.matter_id and m.workspace_id = a.workspace_id
left join public.profiles op on op.id = a.owner_id
left join public.profiles up on up.id = a.updated_by
left join lateral (
  select e.kind, e.at, e.actor_label from public.agreement_events e
  where e.agreement_id = a.id and e.workspace_id = a.workspace_id
  order by e.at desc, e.id desc limit 1
) ev on true;
revoke all on public.agreement_index from anon;
grant select on public.agreement_index to authenticated;

-- ───────────────────────────── Spector's starters ─────────────────────────────
insert into public.agreement_templates (id, workspace_id, name, category, description, roles, body, source) values
('a9ee0000-0000-4000-8000-000000000001', null, 'Engagement letter', 'engagement',
 'Scope, fees, responsibilities and how the engagement ends, signed by the client and the firm.',
 '[{"key":"client","label":"Client","kind":"signer"},{"key":"firm","label":"Firm","kind":"signer"}]',
$body$# Engagement letter

{{Agreement.Date}}

{{Contact.Name}}
{{Client.Name}}
{{Client.Address}}

Re: {{Matter.Name}}

Dear {{Contact.Name}}:

Thank you for choosing {{Firm.Name}}. This letter confirms the terms on which we will represent {{Client.Name}}.

## Scope of the engagement

We will represent you in {{Matter.Name}}. Our work covers {{Engagement.Scope}}. It does not cover any other matter unless we agree in writing.

## Fees and billing

{{Lawyer.Name}} will lead the matter. We bill for our time at our standard hourly rates, currently {{Fee.HourlyRate}} per hour for {{Lawyer.Name}}. We ask for a retainer of {{Fee.Retainer}}, held in our trust account and applied to our final invoice. We send invoices monthly, and each is due within 30 days.

## Your responsibilities

You agree to give us complete and accurate information, to cooperate with us and to pay our invoices on time.

## Ending the engagement

You may end our representation at any time. We may withdraw as the rules of professional conduct allow. Our representation ends when we finish the work described above.

Please sign below to confirm these terms.

**Client**

[[signature:client]]

[[name:client]]

[[date:client]]

**{{Firm.Name}}**

[[signature:firm]]

[[name:firm]]

[[date:firm]]
$body$, 'spector'),
('a9ee0000-0000-4000-8000-000000000002', null, 'Hourly fee agreement', 'fees',
 'Hourly rates by role, a retainer held in trust, monthly invoices and costs.',
 '[{"key":"client","label":"Client","kind":"signer"},{"key":"firm","label":"Firm","kind":"signer"}]',
$body$# Hourly fee agreement

This agreement is made on {{Agreement.Date}} between {{Client.Name}} ("Client") and {{Firm.Name}} ("Firm") for {{Matter.Name}}.

## Rates

The Firm bills for time in tenths of an hour at these rates:

- Partners: {{Fee.PartnerRate}} per hour
- Associates: {{Fee.AssociateRate}} per hour
- Paralegals: {{Fee.ParalegalRate}} per hour

## Retainer

Client pays a retainer of {{Fee.Retainer}}. The Firm holds it in trust and applies it to the final invoice.

## Costs

Client pays costs the Firm incurs, such as filing fees, court reporters and expert fees, at what they cost the Firm.

## Invoices

The Firm sends an invoice each month. Each is due within 30 days.

[[initials:client]] Client has read and understands the rates above.

**Client**

[[signature:client]]

[[date:client]]

**Firm**

[[signature:firm]]

[[date:firm]]
$body$, 'spector'),
('a9ee0000-0000-4000-8000-000000000003', null, 'Flat fee agreement', 'fees',
 'One fee for a defined piece of work, when it is earned and what it covers.',
 '[{"key":"client","label":"Client","kind":"signer"}]',
$body$# Flat fee agreement

{{Client.Name}} ("Client") engages {{Firm.Name}} ("Firm") for {{Matter.Name}}.

## The work

The Firm will {{Engagement.Scope}}.

## The fee

The fee for this work is {{Fee.Flat}}, due when Client signs this agreement. The fee covers the work described above and nothing else. Work outside it is billed at the Firm's hourly rates, after Client agrees in writing.

## When the fee is earned

The fee is earned as the work is done. If the engagement ends early, Client is refunded any part of the fee not yet earned.

**Client**

[[signature:client]]

[[name:client]]

[[date:client]]
$body$, 'spector'),
('a9ee0000-0000-4000-8000-000000000004', null, 'Contingency fee agreement', 'fees',
 'A percentage of what is recovered, how costs are handled and what happens if nothing is.',
 '[{"key":"client","label":"Client","kind":"signer"},{"key":"firm","label":"Firm","kind":"signer"}]',
$body$# Contingency fee agreement

{{Client.Name}} ("Client") retains {{Firm.Name}} ("Firm") to pursue {{Matter.Name}}.

## The fee

The Firm's fee is {{Fee.ContingencyPercent}} of any amount recovered, by settlement or judgment. If nothing is recovered, Client owes no fee.

## Costs

The Firm advances the case's costs. They are repaid from any recovery before the fee is calculated. If nothing is recovered, Client does not repay them.

## Settlement

The Firm will not settle without Client's consent.

## Closing statement

When the matter ends, the Firm gives Client a written statement showing the recovery, the fee, the costs and what Client receives.

[[checkbox:client:I have read this agreement and received a copy]]

**Client**

[[signature:client]]

[[date:client]]

**Firm**

[[signature:firm]]

[[date:firm]]
$body$, 'spector'),
('a9ee0000-0000-4000-8000-000000000005', null, 'Mutual NDA', 'confidentiality',
 'Both parties keep each other''s confidential information private, for a set term.',
 '[{"key":"party_a","label":"First party","kind":"signer"},{"key":"party_b","label":"Second party","kind":"signer"}]',
$body$# Mutual nondisclosure agreement

This agreement is made on {{Agreement.Date}} between {{Client.Name}} and {{Counterparty.Name}}, each a "Party".

## Confidential information

Each Party may share information with the other that is marked confidential or that a reasonable person would understand to be confidential.

## Obligations

Each Party will use the other's confidential information only to {{Nda.Purpose}}, will protect it with reasonable care and will not disclose it to anyone without the other's written consent.

## Exclusions

These obligations do not apply to information that is public, already known to the receiving Party, independently developed, or required to be disclosed by law.

## Term

This agreement lasts {{Nda.TermYears}} years from the date above.

**{{Client.Name}}**

[[signature:party_a]]

[[name:party_a]]

[[date:party_a]]

**{{Counterparty.Name}}**

[[signature:party_b]]

[[name:party_b]]

[[date:party_b]]
$body$, 'spector'),
('a9ee0000-0000-4000-8000-000000000006', null, 'Conflict waiver', 'conflicts',
 'Discloses a conflict of interest and records the client''s informed consent.',
 '[{"key":"client","label":"Client","kind":"signer"}]',
$body$# Conflict of interest disclosure and waiver

{{Agreement.Date}}

Dear {{Contact.Name}}:

{{Firm.Name}} has been asked to represent {{Client.Name}} in {{Matter.Name}}.

## The conflict

{{Conflict.Description}}

## Why we believe we can still represent you

We believe we can represent you competently and diligently despite this conflict. Information from each client will be kept confidential.

## Your consent

You may consult another lawyer about this waiver. By signing, you confirm that you understand the conflict and consent to our representation.

[[checkbox:client:I consent to the representation described above]]

[[signature:client]]

[[name:client]]

[[date:client]]
$body$, 'spector');
