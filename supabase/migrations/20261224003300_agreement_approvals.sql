-- Approval before sending (PandaDoc's approval workflows): whoever drafts an agreement (a paralegal, a junior
-- associate) asks a lawyer who can open it to approve it before it goes out. While they wait, and once they've
-- asked for changes, it can't be sent; their approval is of the agreement as they saw it (its text, its values and
-- who it goes to), so any change after it asks again. Asking is optional; once answered, the answer holds (asking
-- again and withdrawing that brings it back). The
-- approver is told in Spector, and so is whoever asked, when they decide. Every step is on the trail.

-- ───────────────────────────── the request, and its answer ─────────────────────────────
create table public.agreement_approvals (
  agreement_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  requested_by uuid references auth.users (id) on delete set null,
  approver_id uuid references auth.users (id) on delete set null,
  note text check (length(note) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'changes')),
  decision_note text check (length(decision_note) between 1 and 1000),
  -- The agreement as the approver decided on it (private.agreement_fingerprint); none while it waits.
  fingerprint text check (fingerprint ~ '^[0-9a-f]{64}$'),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  -- The decision a request asked again replaced, to bring back if that request is withdrawn: a decision stands.
  prior jsonb check (prior is null or jsonb_typeof(prior) = 'object'),
  check ((status = 'pending') = (decided_at is null)),
  check ((status = 'pending') = (fingerprint is null)),
  check (status <> 'changes' or decision_note is not null),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_approvals_agreement_idx on public.agreement_approvals (agreement_id, workspace_id);
create index agreement_approvals_workspace_idx on public.agreement_approvals (workspace_id);
create index agreement_approvals_requested_by_idx on public.agreement_approvals (requested_by);
create index agreement_approvals_approver_idx on public.agreement_approvals (approver_id);
alter table public.agreement_approvals enable row level security;
revoke all on public.agreement_approvals from anon, authenticated;
grant select on public.agreement_approvals to authenticated;
-- Read with the agreement; written only by the functions below.
create policy agreement_approvals_select on public.agreement_approvals for select to authenticated
  using (exists (select 1 from public.agreements a
                 where a.id = agreement_id and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id)));

alter table public.agreement_events drop constraint agreement_events_kind_check;
alter table public.agreement_events add constraint agreement_events_kind_check check (kind in (
  'created', 'sent', 'viewed', 'signed', 'approved', 'declined', 'completed', 'voided', 'reverted',
  'reminded', 'expired', 'deleted', 'restored', 'link_copied', 'reassigned', 'hosted',
  'access_set', 'verified', 'access_locked',
  'approval_requested', 'approval_given', 'approval_changes', 'approval_withdrawn'));

-- What an approval is of: the text, its values and who it goes to (by name, email and part). Not the title, the
-- signing order, the message or the expiry, which sending sets and which change nothing anyone signs.
create or replace function private.agreement_fingerprint(ag public.agreements)
returns text language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database fingerprints agreements' using errcode = 'insufficient_privilege';
  end if;
  return encode(sha256(convert_to(jsonb_build_object(
    'content', ag.content,
    'variables', ag.variables,
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'email', lower(r.email), 'role', r.role,
                                                                'role_key', r.role_key)
                                             order by lower(r.email), r.role, r.role_key, r.name)
                            from public.agreement_recipients r where r.agreement_id = ag.id), '[]'::jsonb)
  )::text, 'UTF8')), 'hex');
end;
$$;
revoke all on function private.agreement_fingerprint(public.agreements) from public, anon;
grant execute on function private.agreement_fingerprint(public.agreements) to authenticated, service_role;

-- A lawyer of the firm who can open the agreement (its matter's wall, as signing in Spector draws it).
create or replace function private.agreement_can_approve(ag public.agreements, p_member uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who approves' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = ag.workspace_id and m.user_id = p_member and m.role::text in ('owner', 'admin', 'attorney')
      and private.agreement_recipient_member(ag.id, p.email) = p_member
  );
end;
$$;
revoke all on function private.agreement_can_approve(public.agreements, uuid) from public, anon;
grant execute on function private.agreement_can_approve(public.agreements, uuid) to authenticated, service_role;

-- The agreement, locked, for someone who can see it; refused once it's in the trash.
create or replace function private.agreement_for_member(p_agreement uuid)
returns public.agreements language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database fetches agreements this way' using errcode = 'insufficient_privilege';
  end if;
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null for update;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  return ag;
end;
$$;
revoke all on function private.agreement_for_member(uuid) from public, anon;
grant execute on function private.agreement_for_member(uuid) to authenticated, service_role;

-- A notice of kind 'approval', on the agreement's matter (else its client), like a signing request: to the
-- approver when they're asked (no detail), to whoever asked once it's decided ('approved' or 'changes'). Not to
-- the one acting, nor to someone who turned assignments off.
create or replace function private.agreement_approval_notice(ag public.agreements, p_to uuid, p_detail text, p_from uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database makes notices' using errcode = 'insufficient_privilege';
  end if;
  if p_to is null or p_to = p_from then
    return;
  end if;
  -- Someone who has left the firm (whoever asked, say) isn't told anything.
  if not exists (select 1 from public.workspace_members m where m.workspace_id = ag.workspace_id and m.user_id = p_to) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences p
             where p.workspace_id = ag.workspace_id and p.user_id = p_to and not p.assignments) then
    return;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, detail, actor_id)
  values (ag.workspace_id, p_to, 'approval', case when ag.matter_id is null then 'client' else 'matter' end,
          coalesce(ag.matter_id, ag.client_id), ag.id, p_detail, p_from);
end;
$$;
revoke all on function private.agreement_approval_notice(public.agreements, uuid, text, uuid) from public, anon;
grant execute on function private.agreement_approval_notice(public.agreements, uuid, text, uuid) to authenticated, service_role;

alter table public.notifications drop constraint notifications_detail_kind;
alter table public.notifications add constraint notifications_detail_kind
  check (kind in ('stage', 'rsvp', 'sign', 'approval') or detail is null);
alter table public.notifications add constraint notifications_approval_detail
  check (kind <> 'approval' or detail is null or detail in ('approved', 'changes'));
alter table public.notifications drop constraint notifications_sign_agreement;
alter table public.notifications add constraint notifications_sign_agreement
  check ((kind in ('sign', 'approval')) = (agreement_id is not null));
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline', 'invite', 'rsvp', 'sign', 'approval'));

-- ───────────────────────────── who can approve ─────────────────────────────
-- The lawyers who could approve an agreement, for someone who can see it: everyone but themselves.
create or replace function public.agreement_approvers(p_agreement uuid)
returns table (user_id uuid, name text, role text) language plpgsql stable security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  select * into ag from public.agreements a where a.id = p_agreement and a.deleted_at is null;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    raise exception 'agreement not found' using errcode = 'P0002', hint = 'agreement_not_found';
  end if;
  return query
    select m.user_id, private.agreement_member_label(m.user_id), m.role::text
    from public.workspace_members m
    where m.workspace_id = ag.workspace_id and m.user_id is distinct from auth.uid()
      and private.agreement_can_approve(ag, m.user_id)
    order by 2, 1;
end;
$$;
revoke all on function public.agreement_approvers(uuid) from public, anon;
grant execute on function public.agreement_approvers(uuid) to authenticated, service_role;

-- Where an agreement's approval stands, for someone who can see it: who asked whom and when, the answer, and
-- whether the agreement is still as it was approved. Null when nobody has asked.
create or replace function public.agreement_approval_state(p_agreement uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ag public.agreements;
  x public.agreement_approvals;
  now_fp text;
begin
  select * into ag from public.agreements a where a.id = p_agreement;
  if not found or not private.can_see_linked(ag.workspace_id, ag.client_id, ag.matter_id) then
    return null;
  end if;
  now_fp := private.agreement_fingerprint(ag);
  select * into x from public.agreement_approvals a where a.agreement_id = ag.id;
  if not found then
    return jsonb_build_object('status', null, 'fingerprint', now_fp);
  end if;
  return jsonb_build_object(
    'status', x.status,
    'requested_by', x.requested_by, 'requested_by_name', private.agreement_member_label(x.requested_by),
    'approver_id', x.approver_id, 'approver_name', private.agreement_member_label(x.approver_id),
    'note', x.note, 'decision_note', x.decision_note,
    'requested_at', x.requested_at, 'decided_at', x.decided_at,
    'current', x.status = 'approved' and x.fingerprint = now_fp,
    -- Still a lawyer who can open it: one who isn't any more can't decide, so the request waits for a withdrawal.
    'approver_can_decide', x.status = 'pending' and x.approver_id is not null and private.agreement_can_approve(ag, x.approver_id),
    'fingerprint', now_fp);
end;
$$;
revoke all on function public.agreement_approval_state(uuid) from public, anon;
grant execute on function public.agreement_approval_state(uuid) to authenticated, service_role;

-- ───────────────────────────── asking ─────────────────────────────
-- Anyone who can see a draft asks a lawyer who can open it (not themselves) to approve it, with a note if they
-- like. Not while someone is already asked, nor when it's approved as it stands; after changes were asked for, or
-- once it changed since it was approved, asking again starts over (of anyone).
create or replace function public.request_agreement_approval(p_agreement uuid, p_approver uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements := private.agreement_for_member(p_agreement);
  was public.agreement_approvals;
  approver_name text;
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 1000)), '');
begin
  if ag.status <> 'draft' then
    raise exception 'Only a draft is approved before it''s sent.' using errcode = 'P0001', hint = 'agreement_not_draft';
  end if;
  if p_approver is not distinct from me then
    raise exception 'Ask someone else: approving your own draft checks nothing.' using errcode = 'P0001', hint = 'approval_self';
  end if;
  if p_approver is null or not private.agreement_can_approve(ag, p_approver) then
    raise exception 'Only a lawyer who can open this agreement approves it.' using errcode = 'P0001', hint = 'approval_approver';
  end if;
  approver_name := private.agreement_member_label(p_approver);
  select * into was from public.agreement_approvals x where x.agreement_id = ag.id for update;
  if found and was.status = 'pending' then
    raise exception 'Already waiting for % to approve it.', coalesce(private.agreement_member_label(was.approver_id), 'someone')
      using errcode = 'P0001', hint = 'approval_pending';
  end if;
  if found and was.status = 'approved' and was.fingerprint = private.agreement_fingerprint(ag) then
    raise exception '% already approved it as it is.', coalesce(private.agreement_member_label(was.approver_id), 'Someone')
      using errcode = 'P0001', hint = 'approval_current';
  end if;
  insert into public.agreement_approvals (agreement_id, workspace_id, requested_by, approver_id, note, status, requested_at, prior)
  values (ag.id, ag.workspace_id, me, p_approver, v_note, 'pending', now(),
          -- Asked again after a decision: kept, so withdrawing this request can't undo it.
          case when was.status in ('approved', 'changes') then jsonb_build_object(
            'requested_by', was.requested_by, 'approver_id', was.approver_id, 'note', was.note,
            'status', was.status, 'decision_note', was.decision_note, 'fingerprint', was.fingerprint,
            'requested_at', was.requested_at, 'decided_at', was.decided_at) end)
  on conflict (agreement_id) do update set
    requested_by = excluded.requested_by, approver_id = excluded.approver_id, note = excluded.note, status = 'pending',
    decision_note = null, fingerprint = null, requested_at = excluded.requested_at, decided_at = null, prior = excluded.prior;
  perform private.agreement_log(ag, 'approval_requested', null,
    jsonb_strip_nulls(jsonb_build_object('approver', approver_name, 'approver_id', p_approver, 'note', v_note)));
  -- Whatever the last round told anyone is over; the approver hears of this one.
  update public.notifications set read_at = now() where agreement_id = ag.id and kind = 'approval' and read_at is null;
  perform private.agreement_approval_notice(ag, p_approver, null, me);
  return jsonb_build_object('status', 'pending', 'approver_id', p_approver, 'approver_name', approver_name);
end;
$$;
revoke all on function public.request_agreement_approval(uuid, uuid, text) from public, anon;
grant execute on function public.request_agreement_approval(uuid, uuid, text) to authenticated, service_role;

-- ───────────────────────────── deciding ─────────────────────────────
-- Only the lawyer asked decides, while they still are one who can open it: approve, or ask for changes (saying
-- what). With p_fingerprint (what their page showed) it's refused if the agreement changed since, so nobody
-- approves a version they didn't read.
create or replace function public.decide_agreement_approval(
  p_agreement uuid, p_approve boolean, p_note text default null, p_fingerprint text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements := private.agreement_for_member(p_agreement);
  x public.agreement_approvals;
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 1000)), '');
  fp text;
  outcome text := case when p_approve then 'approved' else 'changes' end;
begin
  select * into x from public.agreement_approvals a where a.agreement_id = ag.id for update;
  if not found or x.status <> 'pending' or ag.status <> 'draft' then
    raise exception 'Nobody is waiting for an approval on this agreement.' using errcode = 'P0001', hint = 'approval_not_pending';
  end if;
  if x.approver_id is distinct from me then
    raise exception '% was asked to approve it, not you.', coalesce(private.agreement_member_label(x.approver_id), 'Someone else')
      using errcode = 'P0001', hint = 'approval_not_yours';
  end if;
  if not private.agreement_can_approve(ag, me) then
    raise exception 'Only a lawyer who can open this agreement approves it.' using errcode = 'P0001', hint = 'approval_approver';
  end if;
  if p_approve is null then
    raise exception 'Approve it, or ask for changes.' using errcode = '22023';
  end if;
  fp := private.agreement_fingerprint(ag);
  if p_fingerprint is not null and p_fingerprint <> fp then
    raise exception 'It changed while you were reading it: have another look first.' using errcode = 'P0001', hint = 'approval_changed';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Say what to change, so they know.' using errcode = 'P0001', hint = 'approval_note_needed';
  end if;
  update public.agreement_approvals
  set status = outcome, decision_note = v_note, fingerprint = fp, decided_at = now(), prior = null
  where agreement_id = ag.id;
  perform private.agreement_log(ag, case when p_approve then 'approval_given' else 'approval_changes' end, null,
    jsonb_strip_nulls(jsonb_build_object('name', private.agreement_member_label(me), 'note', v_note,
                                         'requested_by', private.agreement_member_label(x.requested_by), 'fingerprint', fp)));
  update public.notifications set read_at = now() where agreement_id = ag.id and kind = 'approval' and read_at is null;
  perform private.agreement_approval_notice(ag, x.requested_by, outcome, me);
  return jsonb_build_object('status', outcome, 'fingerprint', fp);
end;
$$;
revoke all on function public.decide_agreement_approval(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_agreement_approval(uuid, boolean, text, text) to authenticated, service_role;

-- Whoever asked, or an owner or admin, takes back a request still waiting. A first request leaves the agreement
-- as if nobody had asked; one asked again after a decision brings that decision back (changes asked for, or an
-- approval of what it was then), so asking again and withdrawing never gets round an answer.
create or replace function public.withdraw_agreement_approval(p_agreement uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements := private.agreement_for_member(p_agreement);
  x public.agreement_approvals;
begin
  select * into x from public.agreement_approvals a where a.agreement_id = ag.id for update;
  if not found or x.status <> 'pending' then
    raise exception 'Nobody is waiting for an approval on this agreement.' using errcode = 'P0001', hint = 'approval_not_pending';
  end if;
  if x.requested_by is distinct from me and not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ag.workspace_id and m.user_id = me and m.role::text in ('owner', 'admin')
  ) then
    raise exception 'Only whoever asked, or an owner or admin, withdraws the request.' using errcode = 'P0001', hint = 'approval_not_yours';
  end if;
  if x.prior is null then
    delete from public.agreement_approvals a where a.agreement_id = ag.id;
  else
    update public.agreement_approvals a set
      -- Someone since removed from Spector altogether is no one.
      requested_by = (select u.id from auth.users u where u.id = (x.prior ->> 'requested_by')::uuid),
      approver_id = (select u.id from auth.users u where u.id = (x.prior ->> 'approver_id')::uuid),
      note = x.prior ->> 'note', status = x.prior ->> 'status', decision_note = x.prior ->> 'decision_note',
      fingerprint = x.prior ->> 'fingerprint', requested_at = (x.prior ->> 'requested_at')::timestamptz,
      decided_at = (x.prior ->> 'decided_at')::timestamptz, prior = null
    where a.agreement_id = ag.id;
  end if;
  perform private.agreement_log(ag, 'approval_withdrawn', null,
    jsonb_strip_nulls(jsonb_build_object('approver', private.agreement_member_label(x.approver_id),
                                         'restored', x.prior ->> 'status')));
  update public.notifications set read_at = now() where agreement_id = ag.id and kind = 'approval' and read_at is null;
  return jsonb_build_object('status', x.prior ->> 'status');
end;
$$;
revoke all on function public.withdraw_agreement_approval(uuid) from public, anon;
grant execute on function public.withdraw_agreement_approval(uuid) to authenticated, service_role;

-- ───────────────────────────── the gate ─────────────────────────────
-- A draft with a request goes out only approved, and only as it was approved. On the agreement itself, so no way
-- of sending gets round it.
create or replace function private.agreement_approval_gate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  x public.agreement_approvals;
  who text;
begin
  select * into x from public.agreement_approvals a where a.agreement_id = new.id;
  if not found then
    return new;
  end if;
  who := coalesce(private.agreement_member_label(x.approver_id), 'The approver');
  if x.status = 'pending' then
    raise exception 'Waiting for % to approve it before it''s sent.', who using errcode = 'P0001', hint = 'agreement_not_approved';
  elsif x.status = 'changes' then
    raise exception '% asked for changes: “%” Ask again once it''s changed.', who,
      case when length(x.decision_note) > 200 then left(x.decision_note, 199) || '…' else x.decision_note end
      using errcode = 'P0001', hint = 'agreement_not_approved';
  elsif x.fingerprint is distinct from private.agreement_fingerprint(new) then
    raise exception 'It changed after % approved it: ask again.', who using errcode = 'P0001', hint = 'agreement_not_approved';
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_approval_gate() from public, anon, authenticated;
create trigger agreements_approval_gate before update of status on public.agreements
  for each row when (old.status = 'draft' and new.status <> 'draft') execute function private.agreement_approval_gate();

-- The firm's audit log: who asked whom, and what they decided.
create or replace function private.audit_agreement_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  select * into ag from public.agreements a where a.id = new.agreement_id;
  perform private.audit(new.workspace_id, 'agreement.' || new.kind,
    case new.kind
      when 'approval_requested' then format('Asked %s to approve the agreement %s', new.details ->> 'approver', ag.title)
      when 'approval_given' then format('Approved the agreement %s to send', ag.title)
      when 'approval_changes' then format('Asked for changes to the agreement %s', ag.title)
      else format('Withdrew the request to approve the agreement %s', ag.title)
    end,
    'agreement', ag.id::text, '{}'::jsonb, fallback_actor => new.actor_id, p_matter => ag.matter_id, p_client => ag.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_approval() from public, anon, authenticated;
create trigger agreement_events_audit_approval after insert on public.agreement_events
  for each row when (new.kind in ('approval_requested', 'approval_given', 'approval_changes', 'approval_withdrawn'))
  execute function private.audit_agreement_approval();
