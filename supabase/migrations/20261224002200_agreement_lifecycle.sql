-- Agreements, after sending: void one (with a reason; everyone who had a link hears it's withdrawn), revert one to a
-- draft (its links and signatures gone, to be edited and sent again), remind whoever is still to sign, and the
-- sweep that expires what's past its date and queues the reminders that have come due. All a lawyer's but the
-- sweep, which any member's page load runs for the agreements they can see; each step is on the trail.

-- ───────────────────────────── a lawyer's agreement, locked ─────────────────────────────
-- Invoker: from the definer functions below it runs as their owner; a member calling it is refused here.
create or replace function private.agreement_for_lawyer(p_agreement uuid)
returns public.agreements language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database runs this' using errcode = 'insufficient_privilege';
  end if;
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null for update;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  if not private.agreement_can_send(ag.workspace_id) then
    raise exception 'Only a lawyer can do that.' using errcode = 'insufficient_privilege';
  end if;
  return ag;
end;
$$;
revoke all on function private.agreement_for_lawyer(uuid) from public, anon;
grant execute on function private.agreement_for_lawyer(uuid) to authenticated, service_role;

-- ───────────────────────────── reminders ─────────────────────────────
-- A reminder in the outbox for each signer and approver still to sign, carrying their link. Automatic ones
-- (`p_quiet` set) skip anyone sent a request or reminder more recently than that, or with one the firm hasn't
-- passed on yet. Invoker, as above. Returns how many it queued.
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

-- A lawyer reminds everyone still to sign, now.
create or replace function public.remind_agreement(p_agreement uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  n integer;
begin
  if ag.status not in ('sent', 'viewed') then
    raise exception 'Only an agreement out for signature can be reminded.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  if ag.expires_at is not null and ag.expires_at < now() then
    raise exception 'This agreement has expired.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  n := private.agreement_queue_reminders(ag, auth.uid());
  if n = 0 then
    raise exception 'Nobody is waiting to sign.' using errcode = 'P0001', hint = 'agreement_nobody_waiting';
  end if;
  return n;
end;
$$;
revoke all on function public.remind_agreement(uuid) from public, anon;
grant execute on function public.remind_agreement(uuid) to authenticated, service_role;

-- ───────────────────────────── voiding ─────────────────────────────
-- A lawyer withdraws an agreement out for signature, saying why. Messages not yet passed on are dropped (their
-- links no longer sign anything); everyone who was sent a link gets a notice, and their link shows it withdrawn.
create or replace function public.void_agreement(p_agreement uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  why text := nullif(btrim(left(coalesce(p_reason, ''), 500)), '');
  firm text;
begin
  if ag.status not in ('sent', 'viewed') then
    raise exception 'Only an agreement out for signature can be voided.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  if ag.expires_at is not null and ag.expires_at < now() then
    raise exception 'This agreement has expired: there''s nothing to void.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  if why is null then
    raise exception 'Say why you''re voiding it.' using errcode = 'P0001', hint = 'agreement_reason';
  end if;
  select w.name into firm from public.workspaces w where w.id = ag.workspace_id;
  update public.agreements set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = why,
    updated_at = now(), updated_by = auth.uid()
  where id = ag.id returning * into ag;
  insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body,
                                       link_path, created_by)
  select ag.id, ag.workspace_id, x.id, 'voided', x.name, x.email, format('Withdrawn: %s', ag.title),
         format('%s has withdrawn %s. There''s nothing for you to sign.', coalesce(firm, 'The firm'), ag.title),
         (select o.link_path from public.agreement_outbox o
          where o.recipient_id = x.id and o.kind = 'request' and o.created_at >= ag.sent_at order by o.created_at desc limit 1),
         auth.uid()
  from public.agreement_recipients x
  -- Sent a link this time round: a link passed on before a revert opens nothing now.
  where x.agreement_id = ag.id and exists (
    select 1 from public.agreement_outbox o
    where o.recipient_id = x.id and o.kind in ('request', 'reminder') and o.handled_at is not null and o.created_at >= ag.sent_at);
  delete from public.agreement_outbox o
  where o.agreement_id = ag.id and o.kind in ('request', 'reminder') and o.handled_at is null;
  perform private.agreement_log(ag, 'voided', null, jsonb_build_object('reason', why));
end;
$$;
revoke all on function public.void_agreement(uuid, text) from public, anon;
grant execute on function public.void_agreement(uuid, text) to authenticated, service_role;

-- ───────────────────────────── reverting to a draft ─────────────────────────────
-- A lawyer takes back a sent, declined, expired or voided agreement to change it: what was signed is cleared, every
-- link stops working, and messages not yet passed on are dropped. A completed agreement is a signed record: it is
-- duplicated instead.
create or replace function public.revert_agreement(p_agreement uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  signed integer;
begin
  if ag.status = 'draft' then
    return;
  end if;
  if ag.status = 'completed' then
    raise exception 'A completed agreement is a signed record. Duplicate it to make changes.' using errcode = 'P0001',
      hint = 'agreement_completed';
  end if;
  select count(*) into signed from public.agreement_recipients x
  where x.agreement_id = ag.id and x.status in ('signed', 'approved');
  delete from public.agreement_field_values where agreement_id = ag.id;
  update public.agreement_recipients set status = 'pending', token_hash = null, viewed_at = null, completed_at = null,
    decline_reason = null
  where agreement_id = ag.id;
  delete from public.agreement_outbox o where o.agreement_id = ag.id and o.handled_at is null;
  update public.agreements set status = 'draft', sent_at = null, sent_by = null, completed_at = null, voided_at = null,
    voided_by = null, void_reason = null, sent_content = null, content_hash = null, expires_at = null,
    updated_at = now(), updated_by = auth.uid()
  where id = ag.id returning * into ag;
  perform private.agreement_log(ag, 'reverted', null, jsonb_build_object('signatures_cleared', signed));
end;
$$;
revoke all on function public.revert_agreement(uuid) from public, anon;
grant execute on function public.revert_agreement(uuid) to authenticated, service_role;

-- ───────────────────────────── the sweep ─────────────────────────────
-- Run as a member's pages load (there's no scheduler): for the agreements they can see, what's past its date
-- expires, and each one out for signature with reminders on gets one for whoever hasn't heard in that many days.
-- Only rows with something to do are locked, and rows another load is already sweeping are skipped. Returns what
-- it did.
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

-- ───────────────────────────── expiry ─────────────────────────────
-- However an agreement expires (the sweep, or a signer's link opened late), the messages nobody passed on go: their
-- links open an expired agreement, so there's nothing left to send.
create or replace function private.agreement_expired_outbox()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.agreement_outbox o
  where o.agreement_id = new.id and o.kind in ('request', 'reminder') and o.handled_at is null;
  return null;
end;
$$;
revoke all on function private.agreement_expired_outbox() from public, anon, authenticated;
create trigger agreements_expired_outbox after update of status on public.agreements
  for each row when (new.status = 'expired' and old.status is distinct from 'expired')
  execute function private.agreement_expired_outbox();

-- ───────────────────────────── the firm's audit log ─────────────────────────────
-- Voided and reverted reach it too, credited to whoever did them.
create or replace function private.audit_agreement_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is not distinct from old.status
     or new.status not in ('sent', 'completed', 'declined', 'expired', 'voided', 'draft') then
    return null;
  end if;
  perform private.audit(new.workspace_id, 'agreement.' || case when new.status = 'draft' then 'reverted' else new.status end,
    format('%s the agreement %s', case new.status when 'draft' then 'Reverted to a draft' else initcap(new.status) end, new.title),
    'agreement', new.id::text,
    jsonb_strip_nulls(jsonb_build_object('hash', coalesce(new.content_hash, old.content_hash), 'reason', new.void_reason)),
    coalesce(new.sent_by, old.sent_by, new.owner_id),
    p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_status() from public, anon, authenticated;
