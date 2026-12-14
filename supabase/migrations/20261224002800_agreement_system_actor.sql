-- Agreements, part 8: what Spector does is Spector's.
--
-- The sweep runs inside a member's page load, so what it did (expiring an agreement past its date, queueing the
-- automatic reminders) was credited to that member: the trail's actor, the agreement's updated_by and the firm's
-- audit log all read `auth.uid()`. The sweep (20261224002400's, which never locks an agreement for reminders to
-- someone who signs in Spector) now picks and locks what's due as the member (they decide which agreements it may
-- see), then sets aside the member's identity while it works and puts it back before it returns.
--
-- The firm's audit log credited a change with no member behind it (a decline or a completion through a signing
-- link, an expiry) to whoever sent the agreement. It now falls back to the sender only for what a member does
-- (sending, voiding, reverting); the rest is Spector's, as `private.audit` labels a change with no actor.

create or replace function public.agreement_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  due uuid[];
  ag public.agreements;
  expired integer := 0;
  reminded integer := 0;
begin
  if member is null then
    return jsonb_build_object('expired', 0, 'reminded', 0);
  end if;
  -- What's due among the agreements the member can see: locked now, with rows another load is sweeping skipped.
  select coalesce(array_agg(d.id), '{}') into due from (
    select a.id from public.agreements a
    where a.status in ('sent', 'viewed') and a.deleted_at is null
      and a.workspace_id in (select m.workspace_id from public.workspace_members m where m.user_id = member)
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
  ) d;
  if cardinality(due) = 0 then
    return jsonb_build_object('expired', 0, 'reminded', 0);
  end if;

  -- No member while it works: the trail, updated_by and the audit log say Spector.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);

  for ag in select a.* from public.agreements a where a.id = any (due) order by a.id loop
    if ag.expires_at is not null and ag.expires_at < now() then
      update public.agreements set status = 'expired', updated_by = null where id = ag.id returning * into ag;
      perform private.agreement_log(ag, 'expired', null, '{}'::jsonb, 'Spector');
      expired := expired + 1;
    elsif ag.remind_every_days is not null then
      reminded := reminded + private.agreement_queue_reminders(ag, null, make_interval(days => ag.remind_every_days));
    end if;
  end loop;

  -- The member again, for whatever their transaction does next.
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return jsonb_build_object('expired', expired, 'reminded', reminded);
end;
$$;
revoke all on function public.agreement_sweep() from public, anon;
grant execute on function public.agreement_sweep() to authenticated, service_role;

-- 20261224002200's, but for whom a change with no member behind it is credited to.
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
    -- Sent, voided and reverted are a member's; signing, declining and expiring are not.
    case when new.status in ('sent', 'voided', 'draft') then coalesce(new.sent_by, old.sent_by, new.owner_id) end,
    p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_status() from public, anon, authenticated;
