-- M1 Firm setup, slice 4b (V4): a share to look at and not work on, for what leaves the firm and for money.
--
-- The guard of 20261228001551 on agreements, what's asked of clients in the portal and who has a sign-in to it, intake
-- forms sent to them, packages to send, filed email, invoices with everything under them, time, expenses, rates, and
-- Spector's proposed steps. Nothing gives the level yet.
--
-- 1. A timer somebody left running on the matter is theirs to pause, or throw away. Its time isn't logged.
-- 2. The guard.
-- 3. Whoever can only look approves no agreement and no package.
-- 4. An agreement's messages carry its signers' links, and whoever has a link can sign with it: none is shown to
--    somebody who can only look, but their own.
-- 5. A billing run passes over the matters its maker can only look at, as it does those they can't open. Lists that
--    leave them out ask private.views_matter_only of each, so it answers at once for whoever views none.

-- Every table this changes, at once and before anything else, as in 20261228001551.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.agreements, public.agreement_access_codes, public.agreement_access_grants, public.agreement_approvals,
        public.agreement_events, public.agreement_field_values, public.agreement_host_sessions, public.agreement_recipients,
        public.portal_requests, public.portal_request_notes, public.portal_uploads, public.portal_access, public.portal_links, public.intake_links,
        public.release_requests, public.release_attachments, public.release_events, public.release_facts, public.release_handoffs, public.release_recipients,
        public.mail_threads, public.mail_messages, public.email_outbox,
        public.invoices, public.invoice_events, public.invoice_lines, public.invoice_pay_links, public.invoice_recipients,
        public.payments, public.payment_provider_events, public.payment_disputes, public.payment_dispute_files,
        public.credit_notes, public.credit_note_lines, public.refunds, public.client_credits, public.client_credit_uses,
        public.time_entries, public.timers, public.expenses, public.billing_rates,
        public.workflow_events, public.workflow_jobs, public.workflow_runs, public.workflow_proposals, public.workflow_proposal_revisions,
        public.workflow_decisions, public.workflow_receipts, public.workflow_outbox
        in share row exclusive mode;
      -- It gets a policy, which takes more.
      lock table public.agreement_outbox in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. their own timer ─────────────────────────────
-- As 20261228001556's, and one more: the timer they left running.
create or replace function private.says_for_themself(p_table text, p_op text, me uuid, p_new jsonb, p_old jsonb)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case p_table
    when 'event_guests' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['response', 'note', 'responded_at'] = p_old - array['response', 'note', 'responded_at']
    when 'event_occurrence_answers' then
      (p_new is null or (p_new ->> 'user_id')::uuid is not distinct from me) and (p_old is null or (p_old ->> 'user_id')::uuid is not distinct from me)
    when 'meeting_participants' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
        = p_old - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
    when 'meeting_consents' then
      p_op = 'INSERT' and exists (select 1 from public.meeting_participants p where p.id = (p_new ->> 'participant_id')::uuid and p.user_id = me)
    when 'meeting_notes' then
      (p_new is null or ((p_new ->> 'author_id')::uuid = me and p_new ->> 'visibility' = 'private'))
      and (p_old is null or ((p_old ->> 'author_id')::uuid = me and p_old ->> 'visibility' = 'private'))
    when 'timers' then
      p_op in ('UPDATE', 'DELETE') and (p_old ->> 'user_id')::uuid = me
      and (p_new is null or (p_new ->> 'user_id' = p_old ->> 'user_id' and p_new ->> 'matter_id' = p_old ->> 'matter_id'))
    else false
  end;
$$;
revoke all on function private.says_for_themself(text, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function private.says_for_themself(text, text, uuid, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── 2. the guard ─────────────────────────────
-- As 20261228001556's, for a parent that's a client's and no matter's too.
create or replace function private.refuse_viewer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r jsonb;
  m uuid;
  c uuid;
  up uuid;
begin
  if me is null or pg_trigger_depth() > 1
     or not exists (select 1 from public.access_grants g where g.grantee_id = me and g.level = 'viewer' and g.revoked_at is null)
     or current_setting('spector.settling_covers', true) = 'on'
     or exists (select 1 from public.record_merges rm where rm.merged_by = me and rm.txid = pg_catalog.txid_current()) then
    return coalesce(new, old);
  end if;
  if private.says_for_themself(tg_table_name, tg_op, me, case when tg_op <> 'DELETE' then to_jsonb(new) end, case when tg_op <> 'INSERT' then to_jsonb(old) end) then
    return coalesce(new, old);
  end if;
  foreach r in array array_remove(array[
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    case when tg_op <> 'INSERT' then to_jsonb(old) end
  ], null) loop
    m := null;
    c := null;
    case coalesce(tg_argv[0], 'row')
      when 'matter' then
        -- A matter that's being made has nobody on its team yet: its client says.
        m := case when tg_op <> 'INSERT' then (r ->> 'id')::uuid end;
        c := case when tg_op = 'INSERT' then (r ->> 'client_id')::uuid end;
      when 'client' then c := (r ->> 'id')::uuid;
      when 'record' then
        m := case r ->> 'object' when 'matter' then (r ->> 'record_id')::uuid end;
        c := case r ->> 'object' when 'client' then (r ->> 'record_id')::uuid end;
      when 'parent' then
        up := (r ->> tg_argv[2])::uuid;
        for i in 1 .. tg_nargs / 2 - 1 loop
          execute format('select p.%I from public.%I p where p.id = $1', tg_argv[2 * i + 2], tg_argv[2 * i - 1]) into up using up;
        end loop;
        execute format('select (to_jsonb(p) ->> ''matter_id'')::uuid, (to_jsonb(p) ->> ''client_id'')::uuid from public.%I p where p.id = $1', tg_argv[tg_nargs - 2]) into m, c using up;
      else
        m := (r ->> 'matter_id')::uuid;
        c := (r ->> 'client_id')::uuid;
    end case;
    if m is not null and private.views_matter_only(m) then
      raise exception 'You can view this matter, not change it.' using errcode = '42501', hint = 'view_only';
    elsif c is not null and (m is null or tg_argv[0] = 'matter') and private.views_client_only(c) then
      raise exception 'You can view this client, not change it.' using errcode = '42501', hint = 'view_only';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;
revoke all on function private.refuse_viewer() from public, anon, authenticated;

do $$
declare
  t text;
  p text[];
begin
  foreach t in array array[
    'agreements', 'release_requests', 'mail_threads', 'invoices', 'time_entries', 'timers', 'expenses', 'billing_rates',
    'workflow_events', 'workflow_jobs', 'workflow_runs', 'workflow_proposals', 'portal_requests', 'portal_uploads',
    'portal_access', 'intake_links'
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer()', t);
    execute format('create trigger a_view_only_after after insert or update on public.%I for each row execute function private.refuse_viewer()', t);
  end loop;
  foreach p slice 1 in array array[
    ['agreement_access_codes', 'agreements', 'agreement_id'],
    ['agreement_access_grants', 'agreements', 'agreement_id'],
    ['agreement_approvals', 'agreements', 'agreement_id'],
    ['agreement_events', 'agreements', 'agreement_id'],
    ['agreement_field_values', 'agreements', 'agreement_id'],
    ['agreement_host_sessions', 'agreements', 'agreement_id'],
    ['agreement_outbox', 'agreements', 'agreement_id'],
    ['agreement_recipients', 'agreements', 'agreement_id'],
    ['portal_request_notes', 'portal_requests', 'request_id'],
    ['portal_links', 'portal_access', 'access_id'],
    ['release_attachments', 'release_requests', 'release_id'],
    ['release_events', 'release_requests', 'release_id'],
    ['release_facts', 'release_requests', 'release_id'],
    ['release_handoffs', 'release_requests', 'release_id'],
    ['release_recipients', 'release_requests', 'release_id'],
    ['mail_messages', 'mail_threads', 'thread_id'],
    ['email_outbox', 'invoices', 'invoice_id'],
    ['invoice_events', 'invoices', 'invoice_id'],
    ['invoice_lines', 'invoices', 'invoice_id'],
    ['invoice_pay_links', 'invoices', 'invoice_id'],
    ['invoice_recipients', 'invoices', 'invoice_id'],
    ['payments', 'invoices', 'invoice_id'],
    ['payment_disputes', 'invoices', 'invoice_id'],
    ['credit_notes', 'invoices', 'invoice_id'],
    ['refunds', 'invoices', 'invoice_id'],
    ['client_credits', 'invoices', 'invoice_id'],
    ['workflow_proposal_revisions', 'workflow_proposals', 'proposal_id'],
    ['workflow_decisions', 'workflow_proposals', 'proposal_id'],
    ['workflow_receipts', 'workflow_proposals', 'proposal_id'],
    ['workflow_outbox', 'workflow_proposals', 'proposal_id']
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer(''parent'', %L, %L)', p[1], p[2], p[3]);
  end loop;
  -- One step further from the invoice.
  foreach p slice 1 in array array[
    ['payment_provider_events', 'payments', 'payment_id'],
    ['payment_dispute_files', 'payment_disputes', 'dispute_id'],
    ['credit_note_lines', 'credit_notes', 'credit_note_id'],
    ['client_credit_uses', 'client_credits', 'credit_id']
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer(''parent'', %L, %L, ''invoices'', ''invoice_id'')', p[1], p[2], p[3]);
  end loop;
end;
$$;

-- ───────────────────────────── 3. who approves ─────────────────────────────
-- Whoever can only look approves nothing: they aren't offered or asked, and a package they approved before is approved
-- again by somebody else before it goes. As 20261224003300's and 20261224003710's, saying that too.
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
      and not case when ag.matter_id is null then private.member_views_client_only(p_member, ag.client_id)
        else private.member_views_only(p_member, ag.matter_id) end
  );
end;
$$;

create or replace function private.release_can_approve(r public.release_requests, p_member uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who approves' using errcode = 'insufficient_privilege';
  end if;
  return p_member is not null and exists (
    select 1 from public.workspace_members m
    where m.workspace_id = r.workspace_id and m.user_id = p_member and m.role::text in ('owner', 'admin', 'attorney')
  ) and private.agreement_member_reads_matter(p_member, r.matter_id) and not private.member_views_only(p_member, r.matter_id);
end;
$$;

-- ───────────────────────────── 4. signers' links ─────────────────────────────
-- Passing a link on is work on the agreement, and signing with it is the signer's: the messages of one somebody can only
-- look at aren't theirs to read, but for those to them. Every other link in the database is kept as a hash.
create or replace function private.link_not_to_view(p_agreement uuid, p_recipient uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  a record;
begin
  -- Almost nobody has a share to view: it's settled without looking at the agreement.
  if not exists (select 1 from public.access_grants g where g.grantee_id = (select auth.uid()) and g.level = 'viewer' and g.revoked_at is null) then
    return false;
  end if;
  select x.matter_id, x.client_id into a from public.agreements x where x.id = p_agreement;
  if not found or not (case when a.matter_id is not null then private.views_matter_only(a.matter_id) else private.views_client_only(a.client_id) end) then
    return false;
  end if;
  return not exists (
    select 1 from public.agreement_recipients r join public.profiles p on lower(p.email) = lower(r.email)
    where r.id = p_recipient and r.agreement_id = p_agreement and p.id = (select auth.uid()));
end;
$$;
revoke all on function private.link_not_to_view(uuid, uuid) from public, anon;
grant execute on function private.link_not_to_view(uuid, uuid) to authenticated, service_role;

create policy agreement_outbox_not_to_view on public.agreement_outbox as restrictive for select to authenticated
  using (not private.link_not_to_view(agreement_id, recipient_id));

-- ───────────────────────────── 5. a billing run ─────────────────────────────
-- As 20261228001551's, and it answers at once for whoever has no share to view, which is almost everybody: a list asks
-- it of each of its matters.
create or replace function private.views_matter_only(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.access_grants g where g.grantee_id = (select auth.uid()) and g.level = 'viewer' and g.revoked_at is null)
    then private.member_views_only((select auth.uid()), m) else false end;
$$;

-- As 20261228001550's, without the matters whoever asks can only look at.
create or replace function private.run_work(p_workspace uuid, p_through date, p_matter uuid default null)
returns table (matter_id uuid, kind text, id uuid, day date, created_at timestamptz, minutes integer, amount_cents bigint)
language sql stable security definer set search_path = '' as $$
  with m as (
    select x.id, private.run_bills_time(x.fee_terms) as bills_time
    from public.matters x
    join public.clients c on c.id = x.client_id and c.deleted_at is null
    where x.workspace_id = p_workspace and x.deleted_at is null and (p_matter is null or x.id = p_matter)
      and private.can_see_invoice_on(x.workspace_id, x.id) and not private.views_matter_only(x.id)
  )
  select e.matter_id, 'time', e.id, e.work_date, e.created_at, e.minutes,
         case when e.billable = 'billable' then private.line_amount_cents('time', e.minutes, null, e.rate_cents, s.time_increment_minutes) else 0 end
  from m join public.time_entries e on e.matter_id = m.id and e.workspace_id = p_workspace
  join public.billing_settings s on s.workspace_id = p_workspace
  where m.bills_time and e.work_date <= p_through and e.billable <> 'non_billable'
    and not exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                    where l.time_entry_id = e.id and i.status <> 'void')
  union all
  select x.matter_id, 'expense', x.id, x.incurred_on, x.created_at, null, x.quantity * x.unit_cents
  from m join public.expenses x on x.matter_id = m.id and x.workspace_id = p_workspace
  where x.billable and x.incurred_on <= p_through
    and not exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                    where l.expense_id = x.id and i.status <> 'void');
$$;
