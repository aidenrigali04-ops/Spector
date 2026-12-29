-- M6 Agreements, Slice 29: a retainer asked for in the agreement.
--
-- Whoever sends an agreement can have the client asked for a retainer once everyone has signed: an amount, and how many
-- days after signing it's due. The request is Invoicing's own (public.retainer_requests, 20261228001563), made by the
-- database as the last person signs, so nobody has to remember it. All of it goes into trust, as every retainer does.
--
-- Also here: a fee table with something left to fill in stops the sending in the database too, as an empty variable does.

-- Every table this changes, at once and before anything else, as 20261228001561 does: one after another, they'd deadlock
-- with people working.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      -- On Supabase, `create policy` takes the strongest lock there is on auth.users and other tables of its own.
      create table private.first_policy ();
      create policy first on private.first_policy using (true);
      drop table private.first_policy;
      lock table public.notifications in access exclusive mode;
      lock table public.agreements, public.retainer_requests, public.workspaces in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── what is asked ─────────────────────────────
create table public.agreement_retainers (
  agreement_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  -- From the day everyone has signed, which nobody knows when it's sent.
  due_in_days integer not null check (due_in_days between 0 and 365),
  -- Whether the request is emailed: email was on when the agreement was sent.
  by_email boolean not null default false,
  -- Who set it up: the request is theirs, whoever signs last.
  set_by uuid not null references auth.users (id),
  set_at timestamptz not null default now(),
  -- The request, once it's made; or why it couldn't be.
  retainer_id uuid,
  stopped_by text check (stopped_by in ('left', 'billing', 'access', 'closed', 'matter', 'nobody', 'other')),
  check (retainer_id is null or stopped_by is null),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade,
  foreign key (retainer_id, workspace_id) references public.retainer_requests (id, workspace_id) on delete cascade
);
create index agreement_retainers_agreement on public.agreement_retainers (agreement_id, workspace_id);
create index agreement_retainers_request on public.agreement_retainers (retainer_id, workspace_id);
create index agreement_retainers_set_by on public.agreement_retainers (set_by);
create index agreement_retainers_firm on public.agreement_retainers (workspace_id);
alter table public.agreement_retainers enable row level security;
revoke all on public.agreement_retainers from anon, authenticated;
grant select on public.agreement_retainers to authenticated;
-- An amount asked of a client is billing: seen by whoever sees the matter's, and written by the functions below alone.
create policy agreement_retainers_read on public.agreement_retainers for select to authenticated using (
  exists (select 1 from public.agreements a where a.id = agreement_id and private.can_see_invoice_on(a.workspace_id, a.matter_id))
);
-- Someone who can only look at the matter changes nothing on it (20261228001551).
create trigger a_view_only before insert or update or delete on public.agreement_retainers
  for each row execute function private.refuse_viewer('parent', 'agreements', 'agreement_id');

-- The signers who are asked: who signs as the client (a second one is 'client_2'), and isn't at the firm. A guarantor or
-- the other side is never asked for the client's retainer.
create or replace function private.agreement_client_signers(p_agreement uuid)
returns setof public.agreement_recipients language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who signs for the client' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.* from public.agreement_recipients r
    where r.agreement_id = p_agreement and r.role = 'signer' and r.role_key ~ '^client(_[0-9]+)?$'
      and not exists (
        select 1 from public.workspace_members wm join public.profiles p on p.id = wm.user_id
        where wm.workspace_id = r.workspace_id and lower(p.email) = lower(r.email))
    order by r.signing_order, r.created_at, r.id;
end;
$$;
revoke all on function private.agreement_client_signers(uuid) from public, anon;
grant execute on function private.agreement_client_signers(uuid) to authenticated, service_role;

-- Who the request goes to, as public.retainer_ask takes them: up to ten.
create or replace function private.agreement_retainer_to(p_agreement uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'email', s.email)), '[]'::jsonb)
          from (select * from private.agreement_client_signers(p_agreement) limit 10) s);
end;
$$;
revoke all on function private.agreement_retainer_to(uuid) from public, anon;
grant execute on function private.agreement_retainer_to(uuid) to authenticated, service_role;

-- Sets what a draft asks for as it's sent, or with no amount, that it asks for nothing. The sender's: a lawyer who sees the
-- matter's billing and can do more than view it.
create or replace function public.agreement_retainer_set(p_agreement uuid, p_amount_cents bigint, p_due_in_days integer default 7, p_by_email boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ag public.agreements;
  m record;
begin
  if me is null then
    raise exception 'sign in to ask for a retainer' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null for update;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  if not private.agreement_can_send(ag.workspace_id) then
    raise exception 'Only a lawyer sends agreements.' using errcode = 'insufficient_privilege';
  end if;
  if ag.status <> 'draft' then
    raise exception 'This agreement was already sent.' using errcode = 'P0001', hint = 'agreement_not_draft';
  end if;
  if p_amount_cents is null then
    delete from public.agreement_retainers where agreement_id = ag.id;
    return;
  end if;
  if ag.matter_id is null then
    raise exception 'A retainer is held for a matter, and this agreement isn''t on one.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;
  select x.status, x.deleted_at into m from public.matters x where x.id = ag.matter_id;
  if m.deleted_at is not null or not private.can_see_invoice_on(ag.workspace_id, ag.matter_id) or private.views_matter_only(ag.matter_id) then
    raise exception 'You can''t bill on this matter, so you can''t ask for its retainer.' using errcode = 'insufficient_privilege';
  end if;
  if m.status = 'closed' then
    raise exception 'This matter is closed. Reopen it to ask for a retainer.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;
  if p_amount_cents not between 1 and 9999999999 then
    raise exception 'A retainer is for more than nothing, and up to $99,999,999.99.' using errcode = '22023';
  end if;
  if p_due_in_days is null or p_due_in_days not between 0 and 365 then
    raise exception 'A retainer is due within a year of signing.' using errcode = '22023';
  end if;
  if not exists (select 1 from private.agreement_client_signers(ag.id)) then
    raise exception 'Nobody signs this as the client, so there''s no one to ask for a retainer.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;
  -- An agreement takes some addresses that a request doesn't: found now, not once the client has signed.
  begin
    perform private.retainer_recipients(private.agreement_retainer_to(ag.id));
  exception when check_violation then
    raise exception 'A retainer can''t be asked for at the email address of someone who signs as the client. Check it for quotes and brackets.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end;
  insert into public.agreement_retainers (agreement_id, workspace_id, amount_cents, due_in_days, by_email, set_by)
  values (ag.id, ag.workspace_id, p_amount_cents, p_due_in_days, coalesce(p_by_email, false), me)
  on conflict (agreement_id) do update
    set amount_cents = excluded.amount_cents, due_in_days = excluded.due_in_days, by_email = excluded.by_email,
        set_by = excluded.set_by, set_at = now(), retainer_id = null, stopped_by = null;
end;
$$;
revoke all on function public.agreement_retainer_set(uuid, bigint, integer, boolean) from public, anon;
grant execute on function public.agreement_retainer_set(uuid, bigint, integer, boolean) to authenticated, service_role;

-- ───────────────────────────── asking, for someone who isn't signed in ─────────────────────────────
-- What stops this person asking for a retainer on this matter, or null: private.can_see_invoice_on for someone named, since
-- a client's signature carries no member's session.
create or replace function private.retainer_asker_stopped(p_by uuid, p_matter uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  m record;
  their_role text;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can do' using errcode = 'insufficient_privilege';
  end if;
  select x.workspace_id, x.status, x.deleted_at into m from public.matters x where x.id = p_matter;
  if m.workspace_id is null or m.deleted_at is not null then
    return 'matter';
  end if;
  select wm.role::text into their_role from public.workspace_members wm where wm.workspace_id = m.workspace_id and wm.user_id = p_by;
  return case
    when their_role is null then 'left'
    when not private.agreement_member_reads_matter(p_by, p_matter) or private.member_views_only(p_by, p_matter) then 'access'
    when their_role not in ('owner', 'admin', 'billing', 'attorney') then 'billing'
    when m.status = 'closed' then 'closed'
  end;
end;
$$;
revoke all on function private.retainer_asker_stopped(uuid, uuid) from public, anon;
grant execute on function private.retainer_asker_stopped(uuid, uuid) to authenticated, service_role;

-- public.retainer_ask (20261228001563) from its fields on, for whoever asks: the member there, or whoever set up the
-- agreement here. Its callers check that they may. p_details goes on the request's timeline with what was asked.
create or replace function private.retainer_ask_as(p_by uuid, p_matter uuid, p_key uuid, p_fields jsonb, p_details jsonb default '{}'::jsonb)
returns public.retainer_requests language plpgsql security invoker set search_path = '' as $$
declare
  m record;
  r public.retainer_requests;
  v_amount bigint;
  v_due date;
  v_note text := nullif(btrim(coalesce(p_fields ->> 'note', '')), '');
  v_to jsonb;
  v_email boolean;
  today date;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks for someone' using errcode = 'insufficient_privilege';
  end if;
  select x.id, x.workspace_id into m from public.matters x where x.id = p_matter;
  today := private.billing_today(m.workspace_id);
  begin
    v_amount := (p_fields ->> 'amount_cents')::bigint;
    v_due := (p_fields ->> 'due_on')::date;
    v_email := coalesce((p_fields ->> 'email')::boolean, false);
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'check the amount and the day' using errcode = 'check_violation';
  end;
  if v_amount is null or v_amount not between 1 and 999999999999 then
    raise exception 'a request is for more than nothing' using errcode = 'check_violation';
  end if;
  if v_due is null or v_due < today or v_due > today + 366 then
    raise exception 'the day to pay by is today or later, within a year' using errcode = 'check_violation';
  end if;
  if length(v_note) > 1000 then
    raise exception 'a note is up to 1,000 characters' using errcode = 'check_violation';
  end if;
  v_to := private.retainer_recipients(p_fields -> 'recipients');
  if v_email and jsonb_array_length(v_to) = 0 then
    raise exception 'a request is emailed to at least one person' using errcode = 'check_violation';
  end if;
  insert into public.retainer_requests (workspace_id, matter_id, amount_cents, asked_on, due_on, note, recipients, idempotency_key, created_by, created_at)
  values (m.workspace_id, m.id, v_amount, today, v_due, v_note, v_to, p_key, p_by, private.billing_now(m.workspace_id))
  on conflict (workspace_id, idempotency_key) do nothing
  returning * into r;
  if r.id is null then
    select * into r from public.retainer_requests x where x.workspace_id = m.workspace_id and x.idempotency_key = p_key;
    if r.matter_id <> m.id then
      raise exception 'that key was used for another request' using errcode = 'check_violation';
    end if;
    return r;
  end if;
  -- Not private.retainer_says, whose actor is whoever is signed in.
  insert into public.retainer_events (retainer_id, workspace_id, type, actor_id, at, details)
  values (r.id, r.workspace_id, 'asked', p_by, private.billing_now(r.workspace_id),
          jsonb_strip_nulls(coalesce(p_details, '{}'::jsonb) || jsonb_build_object('amount_cents', r.amount_cents, 'due_on', r.due_on)));
  if v_email then
    insert into public.email_outbox (workspace_id, retainer_id, kind, to_recipients, requested_by)
    values (r.workspace_id, r.id, 'retainer', r.recipients, p_by);
  end if;
  return r;
end;
$$;
revoke all on function private.retainer_ask_as(uuid, uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function private.retainer_ask_as(uuid, uuid, uuid, jsonb, jsonb) to authenticated, service_role;

-- As it was, with everything after who may ask moved to private.retainer_ask_as.
create or replace function public.retainer_ask(p_matter uuid, p_key uuid, p_fields jsonb)
returns public.retainer_requests language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  if (select auth.uid()) is null or p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'asking for a retainer takes a member, a key and its fields' using errcode = 'check_violation';
  end if;
  select x.id, x.workspace_id, x.status into m from public.matters x where x.id = p_matter and x.deleted_at is null;
  if m.id is null or not private.can_see_invoice_on(m.workspace_id, m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  -- One already made is still returned to whoever made it.
  if m.status = 'closed' and not exists (select 1 from public.retainer_requests x where x.workspace_id = m.workspace_id and x.idempotency_key = p_key) then
    raise exception 'a closed matter takes no request' using errcode = 'check_violation';
  end if;
  return private.retainer_ask_as((select auth.uid()), m.id, p_key, p_fields);
end;
$$;
revoke all on function public.retainer_ask(uuid, uuid, jsonb) from public, anon;
grant execute on function public.retainer_ask(uuid, uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── a notice when it couldn't be asked for ─────────────────────────────
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind', 'notifications_record_needed')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[', 'ARRAY[''retainer_unasked''::text, '));
  end loop;
end $$;
-- It names the agreement and its matter for someone who can open them, and never the amount.
do $$
declare
  def text := (select pg_catalog.pg_get_constraintdef(oid) from pg_catalog.pg_constraint
               where conrelid = 'public.notifications'::regclass and conname = 'notifications_sign_agreement');
begin
  if def is null or def !~ '^CHECK \(.*\)$' then
    raise exception 'notifications has no rule on agreements to add to';
  end if;
  alter table public.notifications drop constraint notifications_sign_agreement;
  execute 'alter table public.notifications add constraint notifications_sign_agreement check (kind = ''retainer_unasked'' or ' || substring(def from 7) || ')';
end $$;
alter table public.notifications add constraint notifications_retainer_says check (
  case kind when 'retainer_unasked' then (object is null or object = 'matter') and (agreement_id is null) = (record_id is null)
    and detail in ('left', 'billing', 'access', 'closed', 'matter', 'nobody', 'other') else true end is true);

-- Tells whoever set it up. When they can't ask for it any more, also whoever hears of the matter's billing, who can; and
-- with nobody to tell, the firm's owners and admins.
create or replace function private.tell_retainer_unasked(p_by uuid, p_agreement uuid, p_matter uuid, p_workspace uuid, p_why text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  told uuid[];
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database tells of a retainer' using errcode = 'insufficient_privilege';
  end if;
  told := array(
    select wm.user_id from public.workspace_members wm
    where wm.workspace_id = p_workspace
      and (wm.user_id = p_by or (p_why in ('left', 'billing', 'access') and wm.user_id in (select private.dispute_hearers(p_matter)))));
  if cardinality(told) = 0 then
    told := array(select wm.user_id from public.workspace_members wm where wm.workspace_id = p_workspace and wm.role in ('owner', 'admin'));
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, detail)
  select p_workspace, t.who, 'retainer_unasked', case when t.sees then 'matter' end, case when t.sees then p_matter end, case when t.sees then p_agreement end, p_why
  from (
    select who, exists (select 1 from public.matters m where m.id = p_matter and m.deleted_at is null) and private.agreement_member_reads_matter(who, p_matter) as sees
    from unnest(told) who
  ) t;
end;
$$;
revoke all on function private.tell_retainer_unasked(uuid, uuid, uuid, uuid, text) from public, anon;
grant execute on function private.tell_retainer_unasked(uuid, uuid, uuid, uuid, text) to authenticated, service_role;

-- Invoicing's request for what an agreement asks, in someone's name: due that many days from today, with the agreement's
-- id as its key, so an agreement never asks twice. Its callers check that they may.
create or replace function private.agreement_retainer_make(p_by uuid, p_agreement uuid, p_email boolean)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ask public.agreement_retainers;
  v_matter uuid;
  r public.retainer_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks for an agreement''s retainer' using errcode = 'insufficient_privilege';
  end if;
  select * into ask from public.agreement_retainers x where x.agreement_id = p_agreement;
  select a.matter_id into v_matter from public.agreements a where a.id = p_agreement;
  r := private.retainer_ask_as(p_by, v_matter, p_agreement,
    jsonb_build_object(
      'amount_cents', ask.amount_cents,
      'due_on', private.billing_today(ask.workspace_id) + ask.due_in_days,
      'email', p_email,
      'recipients', private.agreement_retainer_to(p_agreement)),
    jsonb_build_object('agreement_id', p_agreement));
  update public.agreement_retainers set retainer_id = r.id, stopped_by = null where agreement_id = p_agreement;
  return r.id;
end;
$$;
revoke all on function private.agreement_retainer_make(uuid, uuid, boolean) from public, anon;
grant execute on function private.agreement_retainer_make(uuid, uuid, boolean) to authenticated, service_role;

-- Everyone has signed: the client is asked, once. Nothing here undoes a signature: whatever goes wrong, the agreement is
-- completed, and whoever set the retainer up is told to ask for it themselves.
create or replace function private.agreement_ask_retainer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ask public.agreement_retainers;
  why text;
begin
  begin
    select * into ask from public.agreement_retainers x where x.agreement_id = new.id and x.retainer_id is null;
    if ask.agreement_id is null then
      return null;
    end if;
    begin
      why := private.retainer_asker_stopped(ask.set_by, new.matter_id);
      -- The client's place was given to someone at the firm after it was sent.
      if why is null and not exists (select 1 from private.agreement_client_signers(new.id)) then
        why := 'nobody';
      end if;
      if why is null then
        perform private.agreement_retainer_make(ask.set_by, new.id, ask.by_email);
      end if;
    exception when others then
      why := 'other';
      raise warning 'Could not ask for the retainer on agreement %: % (%)', new.id, sqlerrm, sqlstate;
    end;
    if why is not null then
      update public.agreement_retainers set stopped_by = why where agreement_id = new.id;
      -- On its own: a notice that can't be written leaves what stopped it on the agreement's page.
      begin
        perform private.tell_retainer_unasked(ask.set_by, new.id, new.matter_id, new.workspace_id, why);
      exception when others then
        raise warning 'Could not tell of the retainer on agreement %: % (%)', new.id, sqlerrm, sqlstate;
      end;
    end if;
  exception when others then
    raise warning 'Could not keep what became of the retainer on agreement %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function private.agreement_ask_retainer() from public, anon, authenticated;
create trigger agreements_ask_retainer after update of status on public.agreements
  for each row when (new.status = 'completed' and old.status is distinct from new.status)
  execute function private.agreement_ask_retainer();

-- One that couldn't be asked for as it was signed, asked for now by someone who can: from the agreement's page, in their
-- own name, due the same number of days from today. Asked for already, it's that request.
create or replace function public.agreement_retainer_ask(p_agreement uuid, p_by_email boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ag public.agreements;
  ask public.agreement_retainers;
  why text;
  made uuid;
begin
  if me is null then
    raise exception 'sign in to ask for a retainer' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null for update;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  why := private.retainer_asker_stopped(me, ag.matter_id);
  if why = 'closed' then
    raise exception 'This matter is closed. Reopen it to ask for the retainer.' using errcode = 'P0001', hint = 'agreement_not_ready';
  elsif why is not null then
    raise exception 'You can''t bill on this matter, so you can''t ask for its retainer.' using errcode = 'insufficient_privilege';
  end if;
  select * into ask from public.agreement_retainers x where x.agreement_id = ag.id;
  if ask.retainer_id is not null then
    return ask.retainer_id;
  end if;
  if ask.agreement_id is null or ag.status <> 'completed' then
    raise exception 'This agreement has no retainer to ask for now.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;
  if not exists (select 1 from private.agreement_client_signers(ag.id)) then
    raise exception 'Nobody outside the firm signed this as the client. Ask for the retainer on the matter.' using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;
  made := private.agreement_retainer_make(me, ag.id, coalesce(p_by_email, false));
  update public.notifications n set read_at = now() where n.agreement_id = ag.id and n.kind = 'retainer_unasked' and n.read_at is null;
  return made;
end;
$$;
revoke all on function public.agreement_retainer_ask(uuid, boolean) from public, anon;
grant execute on function public.agreement_retainer_ask(uuid, boolean) to authenticated, service_role;

-- ───────────────────────────── what the client is shown ─────────────────────────────
-- For a client's own signing link: what they'll be asked for, and once everyone has signed, the request as it stands. Null
-- for anyone else's link, and when there's nothing to ask or it couldn't be asked for.
create or replace function public.agreement_retainer_for_signing(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hit record;
  ask public.agreement_retainers;
  r public.retainer_requests;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  if (hit.rec).id is null or (hit.ag).status not in ('sent', 'viewed', 'completed')
     or not exists (select 1 from private.agreement_client_signers((hit.ag).id) s where s.id = (hit.rec).id) then
    return null;
  end if;
  select * into ask from public.agreement_retainers x where x.agreement_id = (hit.ag).id;
  if ask.agreement_id is null or ((hit.ag).status = 'completed' and ask.retainer_id is null) then
    return null;
  end if;
  select * into r from public.retainer_requests x where x.id = ask.retainer_id;
  return jsonb_build_object(
    'amount_cents', ask.amount_cents, 'due_in_days', ask.due_in_days,
    'request', case when r.id is not null then jsonb_build_object(
      'id', r.id, 'status', r.status, 'due_on', r.due_on, 'left_cents', private.retainer_left_cents(r.id)) end);
end;
$$;
revoke all on function public.agreement_retainer_for_signing(text) from public, anon;
grant execute on function public.agreement_retainer_for_signing(text) to authenticated, service_role;

-- ───────────────────────────── a fee table is filled in before it's sent ─────────────────────────────
-- What packages/core/src/agreements/fee-table.ts lists as a table's gaps (feeTableGaps), in the same words: a row that
-- doesn't say what it's for, one with no price that can be read, and a variable in it with no value.
create or replace function private.agreement_fees_ready()
returns trigger language plpgsql set search_path = '' as $$
declare
  t jsonb;
  r jsonb;
  k text;
  -- 'strict' and the type checks keep a body that isn't a document from failing here in words of its own.
  body jsonb := case when jsonb_typeof(new.content -> 'content') = 'array' then new.content -> 'content' else '[]'::jsonb end;
begin
  for t in select x #> '{attrs,rows}' from jsonb_array_elements(body) x where x ->> 'type' = 'agreementFeeTable' loop
    continue when jsonb_typeof(t) is distinct from 'array';
    for r in select x from jsonb_array_elements(t) x loop
      -- A row with nothing in it isn't one.
      continue when coalesce(btrim(r ->> 'service'), '') = '' and coalesce(btrim(r ->> 'detail'), '') = '' and r ->> 'cents' is null;
      for k in select g[1] from regexp_matches(coalesce(r ->> 'service', '') || ' ' || coalesce(r ->> 'detail', ''),
                                               '\[([A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*)\]', 'g') g loop
        if coalesce(btrim(new.variables ->> k), '') = '' then
          raise exception '% is empty.', k using errcode = 'P0001', hint = 'agreement_not_ready';
        end if;
      end loop;
      if coalesce(btrim(r ->> 'service'), '') = '' then
        raise exception 'A row in the fee table doesn''t say what it''s for.' using errcode = 'P0001', hint = 'agreement_not_ready';
      end if;
      if coalesce(r ->> 'cents', '') !~ '^\d{1,10}$' or coalesce(r ->> 'charge', '') not in ('flat', 'hourly', 'each')
         or (r ->> 'charge' = 'each' and coalesce(r ->> 'quantity', '') !~ '^[1-9]\d{0,2}$') then
        raise exception '% has no price in the fee table.', btrim(r ->> 'service') using errcode = 'P0001', hint = 'agreement_not_ready';
      end if;
    end loop;
  end loop;
  return new;
end;
$$;
revoke all on function private.agreement_fees_ready() from public, anon, authenticated;
create trigger agreements_fees_ready before update of status on public.agreements
  for each row when (old.status = 'draft' and new.status = 'sent')
  execute function private.agreement_fees_ready();
