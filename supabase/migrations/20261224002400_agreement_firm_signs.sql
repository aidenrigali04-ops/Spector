-- Agreements, part 5: the firm signs in Spector.
--
-- Anyone at the firm who is on an agreement (a recipient whose email is a member's) signs it here, from the
-- agreement's page, not through a link passed on to themselves. Their signing request is kept as "signs in
-- Spector" the moment it's made, so it never waits in the outbox; reminders, void and decline notices and the
-- completed copy aren't queued for them at all. And a lawyer who signs can sign first, as they send: they go to the
-- front of the signing order, and the client's link opens only once they've signed, so the client receives an
-- agreement the firm has already signed. A member it's their turn for hears so in their notifications.
--
-- A member walled off the agreement's matter can't open its page, so they sign by link like anyone outside the
-- firm, and everything is queued for them as for a client.
--
-- Whose turn it is has one rule, private.agreement_turn (signing order off, or everyone before them has signed),
-- and every page, list and count asks it through private.agreement_can_act. The database also refuses to open
-- anyone's link out of turn, so no path (a seed, an import, a bug) can show "Sign now" to someone who'd then be
-- told it isn't their turn.

-- ───────────────────────────── who signs in Spector ─────────────────────────────
alter table public.agreement_outbox drop constraint agreement_outbox_handled_how_check;
alter table public.agreement_outbox add constraint agreement_outbox_handled_how_check
  check (handled_how in ('copied', 'mailed', 'marked', 'in_app'));

-- Whether a member can read a matter: private.can_read_matter's rule, asked of them rather than of whoever is
-- signed in. Only the database's own functions call it: granted, and refusing inside.
create or replace function private.agreement_member_reads_matter(p_member uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can read' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = p_member
    where x.id = p_matter
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
      )
  );
end;
$$;
revoke all on function private.agreement_member_reads_matter(uuid, uuid) from public, anon;
grant execute on function private.agreement_member_reads_matter(uuid, uuid) to authenticated, service_role;

-- The member of the firm a recipient of an agreement is, by their email, when they can open the agreement (its
-- matter, and its client, as private.can_see_linked draws them); null for anyone outside the firm or behind its
-- wall. Only the database's own functions call it (a member calling it could ask about any firm's people).
create or replace function private.agreement_recipient_member(p_agreement uuid, p_email text)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
declare
  ag public.agreements;
  member uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who is at a firm' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement;
  select m.user_id into member
  from public.workspace_members m
  join public.profiles p on p.id = m.user_id
  where m.workspace_id = ag.workspace_id and lower(p.email) = lower(p_email)
  limit 1;
  if member is null
    or (ag.matter_id is not null and not private.agreement_member_reads_matter(member, ag.matter_id))
    or (exists (select 1 from public.matters x where x.client_id = ag.client_id)
        and not exists (select 1 from public.matters x
                        where x.client_id = ag.client_id and private.agreement_member_reads_matter(member, x.id))) then
    return null;
  end if;
  return member;
end;
$$;
revoke all on function private.agreement_recipient_member(uuid, text) from public, anon;
grant execute on function private.agreement_recipient_member(uuid, text) to authenticated, service_role;

-- Which of an agreement's recipients sign in Spector, for someone who can see it: what its page shows.
create or replace function private.agreement_in_app_recipients(p_agreement uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.id
  from public.agreements a
  join public.agreement_recipients r on r.agreement_id = a.id
  where a.id = p_agreement and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id)
    and private.agreement_recipient_member(a.id, r.email) is not null;
$$;
revoke all on function private.agreement_in_app_recipients(uuid) from public, anon;
grant execute on function private.agreement_in_app_recipients(uuid) to authenticated, service_role;

-- ───────────────────────────── telling them it's their turn ─────────────────────────────
-- A notice of kind 'sign' opens an agreement; it sits on the agreement's matter, else its client, so it's only
-- as readable as they are, and it goes with the agreement. `detail` names who signed just before, when someone did.
-- Built on the notices' rules as 20261224001400_calendar_people.sql left them (named; with the deadline's, the
-- invitation's and the answer's).
alter table public.notifications add column agreement_id uuid references public.agreements (id) on delete cascade;
create index notifications_agreement_idx on public.notifications (agreement_id) where agreement_id is not null;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline', 'invite', 'rsvp', 'sign'));
-- A stage notice still needs its stage and an answer its answer (notifications_answer says which); a sign notice
-- may carry a name too; nothing else carries one.
alter table public.notifications drop constraint notifications_stage_pair;
alter table public.notifications add constraint notifications_detail_kind check (kind in ('stage', 'rsvp', 'sign') or detail is null);
alter table public.notifications add constraint notifications_stage_detail check (kind not in ('stage', 'rsvp') or detail is not null);
alter table public.notifications add constraint notifications_sign_agreement check ((kind = 'sign') = (agreement_id is not null));

drop policy notifications_own_select on public.notifications;
drop policy notifications_own_update on public.notifications;
create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id)
    and (agreement_id is null or exists (select 1 from public.agreements a where a.id = agreement_id and a.deleted_at is null)));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id)
    and (agreement_id is null or exists (select 1 from public.agreements a where a.id = agreement_id and a.deleted_at is null)))
  with check (user_id = (select auth.uid()));

-- A member's signing request, as a notice: unless they're the one acting now (they sent it, or signed the step
-- before), or they've turned assignments off. From the member who sent it. Only the outbox's trigger calls it.
create or replace function private.agreement_notify_turn(m public.agreement_outbox, member uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
  just_signed text;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database makes notices' using errcode = 'insufficient_privilege';
  end if;
  if member = auth.uid() or m.created_by is null then
    return;
  end if;
  if exists (select 1 from public.notification_preferences p
             where p.workspace_id = m.workspace_id and p.user_id = member and not p.assignments) then
    return;
  end if;
  select * into ag from public.agreements a where a.id = m.agreement_id;
  select r.name into just_signed from public.agreement_recipients r
  where r.agreement_id = ag.id and r.status in ('signed', 'approved') and r.completed_at = now()
  order by r.signing_order desc, r.created_at desc
  limit 1;
  -- Their own sending, run without them signed in (the seed, a job): nothing to tell them.
  if member = m.created_by and just_signed is null then
    return;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, detail, actor_id)
  values (ag.workspace_id, member, 'sign', case when ag.matter_id is null then 'client' else 'matter' end,
          coalesce(ag.matter_id, ag.client_id), ag.id, left(just_signed, 200), m.created_by);
end;
$$;
revoke all on function private.agreement_notify_turn(public.agreement_outbox, uuid) from public, anon;
grant execute on function private.agreement_notify_turn(public.agreement_outbox, uuid) to authenticated, service_role;

-- Once a member's turn is over (they signed, approved or declined, or the agreement was withdrawn, finished,
-- expired or taken back to a draft), its notice is read: it no longer asks anything of them.
create or replace function private.agreement_turn_over()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  if tg_table_name = 'agreements' then
    if old.status in ('sent', 'viewed') and new.status not in ('sent', 'viewed') then
      update public.notifications set read_at = now()
      where agreement_id = new.id and kind = 'sign' and read_at is null;
    end if;
  elsif old.status in ('sent', 'viewed') and new.status not in ('sent', 'viewed') then
    member := private.agreement_recipient_member(new.agreement_id, new.email);
    if member is not null then
      update public.notifications set read_at = now()
      where agreement_id = new.agreement_id and kind = 'sign' and user_id = member and read_at is null;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.agreement_turn_over() from public, anon, authenticated;

create trigger agreements_turn_over after update of status on public.agreements
  for each row execute function private.agreement_turn_over();
create trigger agreement_recipients_turn_over after update of status on public.agreement_recipients
  for each row execute function private.agreement_turn_over();

-- A message for someone at the firm: a signing request is theirs to open in Spector (kept, so the page can take
-- them to it, and they're told); anything else would be the firm writing to itself, and isn't queued.
create or replace function private.agreement_outbox_in_app()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  if new.recipient_id is null then
    return new;
  end if;
  member := private.agreement_recipient_member(new.agreement_id, new.to_email);
  if member is null then
    return new;
  end if;
  if new.kind = 'request' then
    new.handled_at := now();
    new.handled_how := 'in_app';
    new.handled_by := member;
    perform private.agreement_notify_turn(new, member);
    return new;
  end if;
  return null;
end;
$$;
revoke all on function private.agreement_outbox_in_app() from public, anon, authenticated;

create trigger agreement_outbox_in_app before insert on public.agreement_outbox
  for each row execute function private.agreement_outbox_in_app();

-- Reminders, as before, but never to someone at the firm: they sign in Spector, and the count says who was
-- actually reminded.
create or replace function private.agreement_queue_reminders(ag public.agreements, by_user uuid, p_quiet interval default null)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database queues reminders' using errcode = 'insufficient_privilege';
  end if;
  for r in
    select x.id, x.name, x.email, x.role,
           (select o.link_path from public.agreement_outbox o
            where o.recipient_id = x.id and o.kind = 'request' and o.link_path is not null
            order by o.created_at desc limit 1) as link
    from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status in ('sent', 'viewed')
      and private.agreement_recipient_member(ag.id, x.email) is null
      and (p_quiet is null or not exists (
        select 1 from public.agreement_outbox o
        where o.recipient_id = x.id and o.kind in ('request', 'reminder')
          and (o.created_at > now() - p_quiet or o.handled_at is null)))
    order by x.signing_order, x.created_at
  loop
    continue when r.link is null;
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body,
                                         link_path, created_by)
    values (ag.id, ag.workspace_id, r.id, 'reminder', r.name, r.email,
            format('Reminder: please %s %s', case when r.role = 'approver' then 'approve' else 'sign' end, ag.title),
            format('A reminder that %s is waiting for you to %s.', ag.title,
                   case when r.role = 'approver' then 'review and approve' else 'review and sign' end),
            r.link, by_user);
    n := n + 1;
  end loop;
  if n > 0 then
    perform private.agreement_log(ag, 'reminded', null, jsonb_build_object('reminded', n, 'auto', by_user is null),
      case when by_user is null then 'Spector' end);
  end if;
  return n;
end;
$$;
revoke all on function private.agreement_queue_reminders(public.agreements, uuid, interval) from public, anon;
grant execute on function private.agreement_queue_reminders(public.agreements, uuid, interval) to authenticated, service_role;

-- A member's place on an agreement: their recipient row (the first, in signing order, if the firm put them on
-- twice), or nothing. Only the database's own functions call it.
create or replace function private.agreement_my_recipient(ag public.agreements, me uuid)
returns public.agreement_recipients language plpgsql stable security invoker set search_path = '' as $$
declare
  mine public.agreement_recipients;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database looks up who signs' using errcode = 'insufficient_privilege';
  end if;
  select r.* into mine from public.agreement_recipients r
  where r.agreement_id = ag.id and r.role in ('signer', 'approver')
    and private.agreement_recipient_member(ag.id, r.email) = me
  order by r.signing_order, r.created_at
  limit 1;
  return mine;
end;
$$;
revoke all on function private.agreement_my_recipient(public.agreements, uuid) from public, anon;
grant execute on function private.agreement_my_recipient(public.agreements, uuid) to authenticated, service_role;

-- ───────────────────────────── whose turn it is ─────────────────────────────
-- Whether a recipient can sign or approve right now: the agreement is out for signature and not past its expiry,
-- their link is open, and it's their turn. What the agreement page's "Sign now", "Your turn" and Remind ask. Read
-- as the caller: it sees only the recipients they can.
create or replace function private.agreement_can_act(ag public.agreements, rec public.agreement_recipients)
returns boolean language sql stable security invoker set search_path = '' as $$
  select ag.status in ('sent', 'viewed') and ag.deleted_at is null and (ag.expires_at is null or ag.expires_at > now())
    and rec.role in ('signer', 'approver') and rec.status in ('sent', 'viewed')
    and private.agreement_turn(ag, rec);
$$;
revoke all on function private.agreement_can_act(public.agreements, public.agreement_recipients) from public, anon;
grant execute on function private.agreement_can_act(public.agreements, public.agreement_recipients) to authenticated, service_role;

-- No link opens out of turn: in an agreement signed in order, a signer or approver is sent their link (or opens
-- it) only once everyone before them has signed or approved.
create or replace function private.agreement_recipient_in_turn()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  if new.role not in ('signer', 'approver') or new.status not in ('sent', 'viewed') then
    return new;
  end if;
  select * into ag from public.agreements a where a.id = new.agreement_id;
  if ag.signing_order and exists (
    select 1 from public.agreement_recipients x
    where x.agreement_id = new.agreement_id and x.id <> new.id and x.role in ('signer', 'approver')
      and x.signing_order < new.signing_order and x.status not in ('signed', 'approved')
  ) then
    raise exception '%''s link can''t open before those ahead of them have signed.', new.name
      using errcode = 'P0001', hint = 'signing_out_of_turn';
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_recipient_in_turn() from public, anon, authenticated;

create trigger agreement_recipients_in_turn before insert or update of status, signing_order on public.agreement_recipients
  for each row execute function private.agreement_recipient_in_turn();

-- ───────────────────────────── signing in Spector ─────────────────────────────
-- The signed-in member's own link to sign an agreement they're on, when it's their turn: the agreement page's
-- "Sign now", and what the chat hands the lawyer (it never signs for them). Each refusal says why, with a hint.
create or replace function public.agreement_sign_in_app(p_agreement uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements;
  mine public.agreement_recipients;
  ahead text;
  link text;
begin
  if me is null then
    raise exception 'sign in to sign' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  mine := private.agreement_my_recipient(ag, me);
  if mine.id is null then
    raise exception 'You aren''t one of the people who sign it.' using errcode = 'P0001', hint = 'agreement_not_signer';
  end if;
  if mine.status in ('signed', 'approved') then
    raise exception 'You''ve already %.', case when mine.status = 'approved' then 'approved it' else 'signed it' end
      using errcode = 'P0001', hint = 'signing_done';
  end if;
  if ag.status not in ('sent', 'viewed') or (ag.expires_at is not null and ag.expires_at < now()) then
    raise exception 'This agreement isn''t out for signature.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  if mine.status = 'pending' or not private.agreement_turn(ag, mine) then
    select string_agg(x.name, ' and ' order by x.signing_order, x.created_at) into ahead
    from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status in ('sent', 'viewed', 'pending')
      and x.signing_order < mine.signing_order;
    raise exception 'It isn''t your turn yet: % %.', coalesce(ahead, 'someone before you'),
      case when ahead like '% and %' then 'sign first' else 'signs first' end
      using errcode = 'P0001', hint = 'signing_not_turn';
  end if;
  select o.link_path into link from public.agreement_outbox o
  where o.recipient_id = mine.id and o.kind = 'request' and o.link_path is not null
  order by o.created_at desc limit 1;
  if link is null then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  return jsonb_build_object('link_path', link, 'recipient_id', mine.id, 'role', mine.role);
end;
$$;
revoke all on function public.agreement_sign_in_app(uuid) from public, anon;
grant execute on function public.agreement_sign_in_app(uuid) to authenticated, service_role;

-- ───────────────────────────── sending, signing first ─────────────────────────────
-- As before (the refusal says what isn't ready, with hint 'agreement_not_ready'), and with p_sign_first a lawyer
-- who signs it goes to the front of the signing order: their link opens alone, and the next signers' open once
-- they've signed. The result carries their link, `sign_path`, to go straight to it.
drop function public.send_agreement(uuid, text, text, integer, integer);
create function public.send_agreement(
  p_agreement uuid, p_subject text default null, p_message text default null,
  p_expires_in_days integer default 30, p_remind_every_days integer default 3, p_sign_first boolean default false
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements;
  mine public.agreement_recipients;
  problem text;
  opened integer;
  sign_path text;
begin
  if me is null then
    raise exception 'sign in to send' using errcode = 'insufficient_privilege';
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
  if p_expires_in_days is null or p_expires_in_days not between 1 and 365 then
    raise exception 'An agreement expires in 1 to 365 days.' using errcode = '22023';
  end if;
  if p_remind_every_days is not null and p_remind_every_days not between 1 and 30 then
    raise exception 'Reminders go every 1 to 30 days.' using errcode = '22023';
  end if;

  -- Ready: someone signs; each party with fields has a recipient; each signer has a field; no empty value.
  if not exists (select 1 from public.agreement_recipients r where r.agreement_id = ag.id and r.role in ('signer', 'approver')) then
    problem := 'Add someone who signs.';
  end if;
  if problem is null then
    select format('No recipient signs as %s, who has fields to fill.', replace(f.role, '_', ' ')) into problem
    from private.agreement_fields(ag.content) f
    where not exists (select 1 from public.agreement_recipients r
                      where r.agreement_id = ag.id and r.role = 'signer' and r.role_key = f.role)
    limit 1;
  end if;
  if problem is null then
    select format('%s has nothing to sign: place a field for them.', r.name) into problem
    from public.agreement_recipients r
    where r.agreement_id = ag.id and r.role = 'signer'
      and not exists (select 1 from private.agreement_fields(ag.content) f where f.role = r.role_key)
    limit 1;
  end if;
  if problem is null then
    select format('%s is empty.', k) into problem
    from private.agreement_variable_keys(ag.content) k
    where coalesce(btrim(ag.variables ->> k), '') = ''
    limit 1;
  end if;
  if problem is not null then
    raise exception '%', problem using errcode = 'P0001', hint = 'agreement_not_ready';
  end if;

  if p_sign_first then
    mine := private.agreement_my_recipient(ag, me);
    if mine.id is null then
      raise exception 'You aren''t one of the people who sign it, so you can''t sign it first.'
        using errcode = 'P0001', hint = 'agreement_not_signer';
    end if;
    -- The lawyer first; everyone else after, in the order they had (all together, if there was no order).
    update public.agreement_recipients
    set signing_order = least(case when ag.signing_order then signing_order + 1 else 2 end, 50)
    where agreement_id = ag.id and id <> mine.id;
    update public.agreement_recipients set signing_order = 1 where id = mine.id;
    if not ag.signing_order then
      update public.agreements set signing_order = true where id = ag.id returning * into ag;
    end if;
  end if;

  update public.agreements set
    status = 'sent', sent_at = now(), sent_by = me,
    sent_content = jsonb_build_object('content', ag.content, 'variables', ag.variables),
    content_hash = encode(sha256(convert_to(jsonb_build_object('content', ag.content, 'variables', ag.variables)::text, 'UTF8')), 'hex'),
    expires_at = now() + make_interval(days => p_expires_in_days),
    remind_every_days = p_remind_every_days,
    email_subject = nullif(btrim(left(coalesce(p_subject, ''), 200)), ''),
    email_message = nullif(btrim(left(coalesce(p_message, ''), 4000)), ''),
    updated_at = now(), updated_by = me
  where id = ag.id
  returning * into ag;

  opened := private.agreement_open_links(ag, me);
  perform private.agreement_log(ag, 'sent', null,
    jsonb_strip_nulls(jsonb_build_object('hash', ag.content_hash, 'opened', opened, 'expires_at', ag.expires_at,
                                         'sign_first', case when p_sign_first then true end)));
  if p_sign_first then
    select o.link_path into sign_path from public.agreement_outbox o
    where o.recipient_id = mine.id and o.kind = 'request' and o.link_path is not null
    order by o.created_at desc limit 1;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('status', ag.status, 'opened', opened, 'hash', ag.content_hash,
                                              'expires_at', ag.expires_at, 'sign_path', sign_path));
end;
$$;
revoke all on function public.send_agreement(uuid, text, text, integer, integer, boolean) from public, anon;
grant execute on function public.send_agreement(uuid, text, text, integer, integer, boolean) to authenticated, service_role;

-- ───────────────────────────── the sweep and the outbox ─────────────────────────────
-- The sweep, as before, but a member signing in Spector is never a reason to lock an agreement for reminders:
-- they're never reminded.
create or replace function public.agreement_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
  expired integer := 0;
  reminded integer := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object('expired', 0, 'reminded', 0);
  end if;
  for ag in
    select a.* from public.agreements a
    where a.status in ('sent', 'viewed') and a.deleted_at is null
      and a.workspace_id in (select m.workspace_id from public.workspace_members m where m.user_id = auth.uid())
      and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id)
      and ((a.expires_at is not null and a.expires_at < now())
        or (a.remind_every_days is not null and exists (
          select 1 from public.agreement_recipients x
          where x.agreement_id = a.id and x.role in ('signer', 'approver') and x.status in ('sent', 'viewed')
            and private.agreement_recipient_member(a.id, x.email) is null
            and not exists (
              select 1 from public.agreement_outbox o
              where o.recipient_id = x.id and o.kind in ('request', 'reminder')
                and (o.created_at > now() - make_interval(days => a.remind_every_days) or o.handled_at is null)))))
    for update of a skip locked
  loop
    if ag.expires_at is not null and ag.expires_at < now() then
      update public.agreements set status = 'expired' where id = ag.id returning * into ag;
      perform private.agreement_log(ag, 'expired', null, '{}'::jsonb, 'Spector');
      expired := expired + 1;
    elsif ag.remind_every_days is not null then
      reminded := reminded + private.agreement_queue_reminders(ag, null, make_interval(days => ag.remind_every_days));
    end if;
  end loop;
  return jsonb_build_object('expired', expired, 'reminded', reminded);
end;
$$;
revoke all on function public.agreement_sweep() from public, anon;
grant execute on function public.agreement_sweep() to authenticated, service_role;

-- Marking a message passed on, as before; a request kept for someone who signs in Spector stays theirs, as it was.
create or replace function public.agreement_outbox_handled(p_message uuid, p_how text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  m public.agreement_outbox;
  ag public.agreements;
begin
  if me is null or p_how not in ('copied', 'mailed', 'marked') then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.agreement_outbox o where o.id = p_message;
  select * into ag from public.agreements a where a.id = m.agreement_id;
  if m.id is null or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'message not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  if m.handled_how = 'in_app' then
    return;
  end if;
  update public.agreement_outbox set handled_at = coalesce(handled_at, now()), handled_by = coalesce(handled_by, me),
    handled_how = case when handled_how = 'mailed' then 'mailed' else p_how end
  where id = m.id;
  if p_how = 'copied' and m.link_path is not null then
    perform private.agreement_log(ag, 'link_copied', m.recipient_id, jsonb_build_object('to', m.to_email));
  end if;
end;
$$;
revoke all on function public.agreement_outbox_handled(uuid, text) from public, anon;
grant execute on function public.agreement_outbox_handled(uuid, text) to authenticated, service_role;
