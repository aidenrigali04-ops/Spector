-- Agreements, part 9: changing who signs, once it's sent.
--
-- PandaDoc's "change recipient": a lawyer puts someone else in a recipient's place on an agreement out for
-- signature (the client's contact changed, the email was wrong) without taking it back to a draft, so nobody who
-- already signed has to sign again. What changes and what doesn't:
-- - Only someone still to sign or approve (or a CC) can be changed; a signature already given stays, and so does
--   the agreement's text and its fingerprint: the text was frozen when it was sent.
-- - A different email is a different person. The old one's link stops working, messages not yet passed on to them
--   are dropped, and the ones that were stay as the record of what they were sent, no longer theirs to act on. If
--   their link had been passed on, they're told they needn't sign (unless they're at the firm: nothing is queued
--   for the firm itself). If it was their turn, the new person gets a link of their own at once; if not, when
--   their turn comes. Someone at the firm signs in Spector, as anyone does.
-- - The same email is the same person, with their name corrected: their link keeps working.
-- Each change is on the trail (from whom to whom, and why) and in the firm's audit log. What the old person did on
-- the trail (opened it, had their link copied) stays there under their name, no longer the recipient's, so the new
-- person's own first look is recorded as theirs.
--
-- A link is now changed while its agreement stays open, so the token is checked again once the agreement is locked:
-- a request on the old link that waited for the lock while it was changed finds nothing, rather than the new
-- person (it could have signed or declined as them).

-- The recipient a token opens, and their agreement, locked: 20261224002100's, with the token checked again under
-- the lock. An open agreement past its expiry expires here.
create or replace function private.agreement_by_token(p_token text, out rec public.agreement_recipients, out ag public.agreements)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select * into rec from public.agreement_recipients r where r.token_hash = private.agreement_token_hash(p_token);
  if rec.id is null then
    return;
  end if;
  select * into ag from public.agreements a where a.id = rec.agreement_id and a.deleted_at is null for update;
  if ag.id is null then
    rec := null;
    return;
  end if;
  -- Read again under the lock: a second request for the same link (a double click) sees what the first did, and a
  -- link changed meanwhile (a revert, a recipient changed) opens nothing.
  select * into rec from public.agreement_recipients r
  where r.id = rec.id and r.token_hash = private.agreement_token_hash(p_token) for update;
  if rec.id is null then
    rec := null;
    ag := null;
    return;
  end if;
  if ag.status in ('sent', 'viewed') and ag.expires_at is not null and ag.expires_at < now() then
    update public.agreements set status = 'expired' where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'expired');
  end if;
end;
$$;
revoke all on function private.agreement_by_token(text) from public, anon;
grant execute on function private.agreement_by_token(text) to authenticated, service_role;

alter table public.agreement_events drop constraint agreement_events_kind_check;
alter table public.agreement_events add constraint agreement_events_kind_check check (kind in (
  'created', 'sent', 'viewed', 'signed', 'approved', 'declined', 'completed', 'voided', 'reverted',
  'reminded', 'expired', 'deleted', 'restored', 'link_copied', 'reassigned'));

alter table public.agreement_outbox drop constraint agreement_outbox_kind_check;
alter table public.agreement_outbox add constraint agreement_outbox_kind_check
  check (kind in ('request', 'reminder', 'completed', 'declined', 'voided', 'reassigned'));

-- A lawyer changes a recipient of an agreement out for signature. Each refusal says why, with a hint. Returns the
-- recipient, what became of their link ('new': sent now; 'kept': the same person; 'later': when it's their turn;
-- 'none': a CC has none) and whether they sign in Spector.
create or replace function public.change_agreement_recipient(
  p_agreement uuid, p_recipient uuid, p_name text, p_email text, p_person uuid default null, p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  rec public.agreement_recipients;
  new_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  new_email text := nullif(btrim(coalesce(p_email, '')), '');
  why text := nullif(btrim(left(coalesce(p_reason, ''), 500)), '');
  same boolean;
  new_person uuid;
  had_turn boolean;
  passed_on boolean;
  firm text;
  token text;
  link text;
begin
  if ag.status not in ('sent', 'viewed') or (ag.expires_at is not null and ag.expires_at < now()) then
    raise exception 'Only an agreement out for signature can have a recipient changed. Revert it to a draft to change it.'
      using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  select * into rec from public.agreement_recipients r where r.id = p_recipient and r.agreement_id = ag.id for update;
  if not found then
    raise exception 'recipient not found' using errcode = 'P0002', hint = 'recipient_not_found';
  end if;
  if rec.status in ('signed', 'approved', 'declined') then
    raise exception '% has already %: that stays as it is.', rec.name,
      case rec.status when 'approved' then 'approved it' when 'declined' then 'declined it' else 'signed it' end
      using errcode = 'P0001', hint = 'recipient_done';
  end if;
  if new_name is null or length(new_name) > 200 then
    raise exception 'Give their name.' using errcode = 'P0001', hint = 'recipient_invalid';
  end if;
  if new_email is null or length(new_email) > 320 or new_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Give a valid email.' using errcode = 'P0001', hint = 'recipient_invalid';
  end if;
  if exists (select 1 from public.agreement_recipients x
             where x.agreement_id = ag.id and x.id <> rec.id and lower(x.email) = lower(new_email)) then
    raise exception '% is already on this agreement.', new_email using errcode = 'P0001', hint = 'recipient_duplicate';
  end if;
  same := lower(new_email) = lower(rec.email);
  new_person := case when p_person is not null then p_person when same then rec.person_id end;
  if same and new_name = rec.name and new_email = rec.email and new_person is not distinct from rec.person_id then
    raise exception 'Nothing to change.' using errcode = 'P0001', hint = 'recipient_unchanged';
  end if;
  had_turn := rec.status in ('sent', 'viewed');

  if same then
    -- Their name corrected: the same person, the same link. Messages still to pass on carry the new name.
    update public.agreement_recipients set name = new_name, email = new_email, person_id = new_person where id = rec.id;
    update public.agreement_outbox set to_name = new_name, to_email = new_email
    where recipient_id = rec.id and handled_at is null;
    link := case when rec.role = 'cc' then 'none' when had_turn then 'kept' else 'later' end;
  else
    -- Passed on to them by the firm (not kept for them to sign in Spector) since it was last sent.
    passed_on := exists (
      select 1 from public.agreement_outbox o
      where o.recipient_id = rec.id and o.kind in ('request', 'reminder') and o.handled_at is not null
        and o.handled_how is distinct from 'in_app' and o.created_at >= ag.sent_at);
    -- Their turn is over (their link closes, and a colleague's notice is read) before they're replaced.
    if had_turn then
      update public.agreement_recipients set status = 'pending', token_hash = null, viewed_at = null where id = rec.id;
    end if;
    -- What wasn't passed on to them goes; what was stays, as the record of what they were sent, no longer theirs.
    delete from public.agreement_outbox o where o.recipient_id = rec.id and o.handled_at is null;
    update public.agreement_outbox set recipient_id = null where recipient_id = rec.id;
    -- What they did stays on the trail under their own name, no longer the recipient's.
    update public.agreement_events set recipient_id = null where agreement_id = ag.id and recipient_id = rec.id;
    select w.name into firm from public.workspaces w where w.id = ag.workspace_id;
    if passed_on and private.agreement_recipient_member(ag.id, rec.email) is null then
      insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body,
                                           created_by)
      values (ag.id, ag.workspace_id, null, 'reassigned', rec.name, rec.email, format('No longer needed: %s', ag.title),
              format('%s no longer needs you to %s %s. The link you were sent no longer opens it.', coalesce(firm, 'The firm'),
                     case when rec.role = 'approver' then 'approve' else 'sign' end, ag.title),
              auth.uid());
    end if;
    update public.agreement_recipients set name = new_name, email = new_email, person_id = new_person where id = rec.id;
    if rec.role = 'cc' then
      link := 'none';
    elsif had_turn then
      -- It was their turn, so it's the new person's: a link of their own, as agreement_open_links makes one.
      token := private.agreement_new_token();
      update public.agreement_recipients set status = 'sent', token_hash = private.agreement_token_hash(token)
      where id = rec.id;
      insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body,
                                           link_path, created_by)
      values (ag.id, ag.workspace_id, rec.id, 'request', new_name, new_email,
              coalesce(nullif(ag.email_subject, ''), format('Please %s: %s', case when rec.role = 'approver' then 'approve' else 'sign' end, ag.title)),
              coalesce(nullif(ag.email_message, ''),
                       format('%s has sent you %s to %s.', coalesce(firm, 'Your lawyer'), ag.title,
                              case when rec.role = 'approver' then 'review and approve' else 'review and sign' end)),
              '/sign/' || token, auth.uid());
      link := 'new';
    else
      link := 'later';
    end if;
  end if;

  perform private.agreement_log(ag, 'reassigned', rec.id, jsonb_strip_nulls(jsonb_build_object(
    'from_name', rec.name, 'from_email', rec.email, 'to_name', new_name, 'to_email', new_email, 'reason', why,
    'link', link)));
  return jsonb_build_object('recipient_id', rec.id, 'link', link,
                            'in_app', private.agreement_recipient_member(ag.id, new_email) is not null);
end;
$$;
revoke all on function public.change_agreement_recipient(uuid, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.change_agreement_recipient(uuid, uuid, text, text, uuid, text) to authenticated, service_role;

-- The firm's audit log hears of each change, credited to the lawyer who made it.
create or replace function private.audit_agreement_reassigned()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  select * into ag from public.agreements a where a.id = new.agreement_id;
  perform private.audit(new.workspace_id, 'agreement.recipient_changed',
    format('Changed %s to %s on the agreement %s', new.details ->> 'from_name', new.details ->> 'to_name', ag.title),
    'agreement', ag.id::text,
    jsonb_strip_nulls(jsonb_build_object('from', new.details ->> 'from_email', 'to', new.details ->> 'to_email',
                                         'reason', new.details ->> 'reason')),
    p_matter => ag.matter_id, p_client => ag.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_reassigned() from public, anon, authenticated;
create trigger agreement_events_audit_reassigned after insert on public.agreement_events
  for each row when (new.kind = 'reassigned') execute function private.audit_agreement_reassigned();
