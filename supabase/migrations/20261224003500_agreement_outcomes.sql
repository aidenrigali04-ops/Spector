-- Agreements, what came of it: those whose agreement it is (they own it, sent it or sign it: the home's "Mine") are
-- told in Spector when everyone has signed, when someone declines, and when it expires before everyone signed. Until
-- now a lawyer found out by opening the agreement.
--
-- And what's past its date expires, and reminders come due, on the hour: the sweep ran only as a member opened a
-- page of Agreements, so nobody would hear of an expiry until someone went looking.

-- ───────────────────────────── the notices ─────────────────────────────
-- On the agreement's matter, else its client, as a turn to sign is. `detail` names who signed last or who declined
-- (an expiry has nobody); the reason someone gave is on the trail, read with the notice.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline', 'invite', 'rsvp', 'sign', 'approval',
                  'agreement_signed', 'agreement_declined', 'agreement_expired'));
alter table public.notifications drop constraint notifications_detail_kind;
alter table public.notifications add constraint notifications_detail_kind
  check (kind in ('stage', 'rsvp', 'sign', 'approval', 'agreement_signed', 'agreement_declined') or detail is null);
alter table public.notifications drop constraint notifications_sign_agreement;
alter table public.notifications add constraint notifications_sign_agreement
  check ((kind in ('sign', 'approval', 'agreement_signed', 'agreement_declined', 'agreement_expired')) = (agreement_id is not null));

-- A switch of its own: a lawyer who turns assignments off still wants to know a client signed.
alter table public.notification_preferences add column agreements boolean not null default true;
grant insert (agreements), update (agreements) on public.notification_preferences to authenticated;

-- As an agreement reaches its end. Told: whoever owns it, sent it or signs it, still at the firm, unless they turned
-- it off or it was their own signature or refusal that ended it. A wall hides the notice as it hides the agreement
-- (notifications_own_select). Taken back to a draft, the notice of how it ended is read: someone has dealt with it.
create or replace function private.agreement_outcome()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  last public.agreement_recipients;
  ended_by uuid;
begin
  if new.status = 'draft' then
    update public.notifications set read_at = now()
    where agreement_id = new.id and kind in ('agreement_declined', 'agreement_expired') and read_at is null;
    return null;
  end if;
  if new.status in ('completed', 'declined') then
    select * into last from public.agreement_recipients r
    where r.agreement_id = new.id and r.completed_at = now()
      and r.status = any (case when new.status = 'declined' then array['declined'] else array['signed', 'approved'] end)
    order by r.signing_order desc, r.created_at desc
    limit 1;
    -- A signing link carries no session: someone at the firm is known by the email they sign with.
    ended_by := coalesce(private.agreement_recipient_member(new.id, last.email), auth.uid());
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, detail, actor_id)
  select new.workspace_id, m.user_id,
         case new.status when 'completed' then 'agreement_signed' else 'agreement_' || new.status end,
         case when new.matter_id is null then 'client' else 'matter' end, coalesce(new.matter_id, new.client_id),
         new.id, left(last.name, 200), ended_by
  from public.workspace_members m
  where m.workspace_id = new.workspace_id and m.user_id is distinct from ended_by
    and (m.user_id in (new.owner_id, new.sent_by)
      or exists (select 1 from public.agreement_recipients r
                 where r.agreement_id = new.id and r.role in ('signer', 'approver')
                   and private.agreement_recipient_member(new.id, r.email) = m.user_id))
    and not exists (select 1 from public.notification_preferences p
                    where p.workspace_id = new.workspace_id and p.user_id = m.user_id and not p.agreements);
  return null;
end;
$$;
revoke all on function private.agreement_outcome() from public, anon, authenticated;
create trigger agreements_outcome after update of status on public.agreements
  for each row when (new.status is distinct from old.status and new.deleted_at is null
                     and new.status in ('completed', 'declined', 'expired', 'draft'))
  execute function private.agreement_outcome();

-- ───────────────────────────── the sweep, on the hour too ─────────────────────────────
-- Something to do on an agreement out for signature: it's past its date, or someone whose turn it is (not someone
-- at the firm, who signs in Spector) hasn't heard in as many days as its reminders run. 20261224002800's rule.
-- Given the columns it reads, not the row, so asking it of many never opens their texts.
create or replace function private.agreement_due(p_agreement uuid, p_expires_at timestamptz, p_remind_every_days integer)
returns boolean language sql stable security invoker set search_path = '' as $$
  select (p_expires_at is not null and p_expires_at < now())
    or (p_remind_every_days is not null and exists (
      select 1 from public.agreement_recipients x
      where x.agreement_id = p_agreement and x.role in ('signer', 'approver') and x.status in ('sent', 'viewed')
        and private.agreement_recipient_member(p_agreement, x.email) is null
        and not exists (
          select 1 from public.agreement_outbox o
          where o.recipient_id = x.id and o.kind in ('request', 'reminder')
            and (o.created_at > now() - make_interval(days => p_remind_every_days) or o.handled_at is null))));
$$;
revoke all on function private.agreement_due(uuid, timestamptz, integer) from public, anon;
grant execute on function private.agreement_due(uuid, timestamptz, integer) to authenticated, service_role;

-- Expires or reminds each agreement given, all locked already, with no member signed in: the trail, updated_by and
-- the audit log say Spector. One that can't be done is left as it was, with a warning, and the rest go on.
create or replace function private.agreement_sweep_these(due uuid[])
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
  expired integer := 0;
  reminded integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database sweeps agreements' using errcode = 'insufficient_privilege';
  end if;
  for ag in select a.* from public.agreements a where a.id = any (due) order by a.id loop
    begin
      if ag.expires_at is not null and ag.expires_at < now() then
        update public.agreements set status = 'expired', updated_by = null where id = ag.id returning * into ag;
        perform private.agreement_log(ag, 'expired', null, '{}'::jsonb, 'Spector');
        expired := expired + 1;
      elsif ag.remind_every_days is not null then
        reminded := reminded + private.agreement_queue_reminders(ag, null, make_interval(days => ag.remind_every_days));
      end if;
    exception when others then
      raise warning 'agreement % was not swept: %', ag.id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('expired', expired, 'reminded', reminded);
end;
$$;
revoke all on function private.agreement_sweep_these(uuid[]) from public, anon;
grant execute on function private.agreement_sweep_these(uuid[]) to authenticated, service_role;

-- As a member's page loads, as before: what's due among the agreements they can see, so the page is right to the
-- minute. Their identity is set aside while it works and put back before it returns.
create or replace function public.agreement_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  due uuid[];
  done jsonb;
begin
  if member is null then
    return jsonb_build_object('expired', 0, 'reminded', 0);
  end if;
  -- Locked now, with rows another sweep is working on skipped.
  select coalesce(array_agg(d.id), '{}') into due from (
    select a.id from public.agreements a
    where a.status in ('sent', 'viewed') and a.deleted_at is null
      and a.workspace_id in (select m.workspace_id from public.workspace_members m where m.user_id = member)
      and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id)
      and private.agreement_due(a.id, a.expires_at, a.remind_every_days)
    for update of a skip locked
  ) d;
  if cardinality(due) = 0 then
    return jsonb_build_object('expired', 0, 'reminded', 0);
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);
  done := private.agreement_sweep_these(due);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return done;
end;
$$;
revoke all on function public.agreement_sweep() from public, anon;
grant execute on function public.agreement_sweep() to authenticated, service_role;

-- The job: every firm's, as many as a run does well within its hour (the rest wait for the next), so nobody opening
-- a link waits long on its locks. Only the server runs it (granted to members like every function, and refused inside, as
-- public.send_deadline_reminders is).
create or replace function public.sweep_all_agreements()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  due uuid[];
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'Only the server sweeps every firm''s agreements.' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(array_agg(d.id), '{}') into due from (
    select a.id from public.agreements a
    where a.status in ('sent', 'viewed') and a.deleted_at is null
      and private.agreement_due(a.id, a.expires_at, a.remind_every_days)
    order by a.expires_at, a.id
    limit 500
    for update of a skip locked
  ) d;
  return private.agreement_sweep_these(due);
end;
$$;
revoke all on function public.sweep_all_agreements() from public, anon;
grant execute on function public.sweep_all_agreements() to authenticated, service_role;

-- Every hour, where pg_cron is there (the hosted database and the local stack), at a minute of its own.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cron$select cron.schedule('spector-agreements-sweep', '20 * * * *', 'select public.sweep_all_agreements()')$cron$;
  end if;
end $$;
