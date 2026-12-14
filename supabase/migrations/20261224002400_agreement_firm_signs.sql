-- Agreements, part 5: the firm signs in Spector.
--
-- Anyone at the firm who is on an agreement (a recipient whose email is a member's) signs it here, from the
-- agreement's page, not through a link passed on to themselves. Their signing request is kept as "signs in
-- Spector" the moment it's made, so it never waits in the outbox; reminders, void and decline notices and the
-- completed copy aren't queued for them at all. And a lawyer who signs can sign first, as they send: they go to the
-- front of the signing order, and the client's link opens only once they've signed, so the client receives an
-- agreement the firm has already signed.

-- ───────────────────────────── who signs in Spector ─────────────────────────────
alter table public.agreement_outbox drop constraint agreement_outbox_handled_how_check;
alter table public.agreement_outbox add constraint agreement_outbox_handled_how_check
  check (handled_how in ('copied', 'mailed', 'marked', 'in_app'));

-- The member of a firm a recipient is, by their email, or null for anyone outside it. Only the database's own
-- functions call it (a member calling it could ask about any firm's people): granted, and refusing inside.
create or replace function private.agreement_recipient_member(p_workspace uuid, p_email text)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who is at a firm' using errcode = 'insufficient_privilege';
  end if;
  return (select m.user_id
          from public.workspace_members m
          join public.profiles p on p.id = m.user_id
          where m.workspace_id = p_workspace and lower(p.email) = lower(p_email)
          limit 1);
end;
$$;
revoke all on function private.agreement_recipient_member(uuid, text) from public, anon;
grant execute on function private.agreement_recipient_member(uuid, text) to authenticated, service_role;

-- A message for someone at the firm: a signing request is theirs to open in Spector (kept, so the page can take
-- them to it); anything else would be the firm writing to itself, and isn't queued.
create or replace function private.agreement_outbox_in_app()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
begin
  if new.recipient_id is null then
    return new;
  end if;
  member := private.agreement_recipient_member(new.workspace_id, new.to_email);
  if member is null then
    return new;
  end if;
  if new.kind = 'request' then
    new.handled_at := now();
    new.handled_how := 'in_app';
    new.handled_by := member;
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
      and private.agreement_recipient_member(ag.workspace_id, x.email) is null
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
    and private.agreement_recipient_member(ag.workspace_id, r.email) = me
  order by r.signing_order, r.created_at
  limit 1;
  return mine;
end;
$$;
revoke all on function private.agreement_my_recipient(public.agreements, uuid) from public, anon;
grant execute on function private.agreement_my_recipient(public.agreements, uuid) to authenticated, service_role;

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
  if mine.status = 'pending' then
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
