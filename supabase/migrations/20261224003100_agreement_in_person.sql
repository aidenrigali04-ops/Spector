-- Signing in person (PandaDoc's in-person signing): a client at the firm's office signs on the lawyer's device.
-- The lawyer starts it for a signer or approver whose turn it is; the database makes a link of its own for that
-- one sitting, which only the database ever sees hashed, and that opens for two hours. The signing page is the
-- same one the emailed link opens, and the trail says what happened in person and who hosted it. The emailed
-- link keeps working: if they'd rather finish at home, nothing is lost.

-- ───────────────────────────── a sitting ─────────────────────────────
-- One per recipient at a time (starting another replaces it). Kept apart from the recipient's row, so no member
-- can make one by editing a draft: nobody reads or writes it but the functions here.
create table public.agreement_host_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null,
  recipient_id uuid not null references public.agreement_recipients (id) on delete cascade,
  -- The recipient's own link (hashed) when it was started: once that link changes (a revert and a new send, the
  -- recipient changed, even changed back), the sitting no longer opens anything.
  link_hash text not null check (link_hash ~ '^[0-9a-f]{64}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  hosted_by uuid references auth.users (id) on delete set null,
  -- The host's name as it was, for the trail and the page ("hand the device back to …").
  host_name text not null check (length(host_name) between 1 and 200),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create unique index agreement_host_sessions_recipient_idx on public.agreement_host_sessions (recipient_id);
create index agreement_host_sessions_agreement_idx on public.agreement_host_sessions (agreement_id, workspace_id);
create index agreement_host_sessions_workspace_idx on public.agreement_host_sessions (workspace_id);
create index agreement_host_sessions_hosted_by_idx on public.agreement_host_sessions (hosted_by);
alter table public.agreement_host_sessions enable row level security;
revoke all on public.agreement_host_sessions from anon, authenticated;

alter table public.agreement_events drop constraint agreement_events_kind_check;
alter table public.agreement_events add constraint agreement_events_kind_check check (kind in (
  'created', 'sent', 'viewed', 'signed', 'approved', 'declined', 'completed', 'voided', 'reverted',
  'reminded', 'expired', 'deleted', 'restored', 'link_copied', 'reassigned', 'hosted'));

-- ───────────────────────────── a link opens a sitting too ─────────────────────────────
-- 20261224002900's, and a sitting's link opens its recipient as theirs does, while the sitting lasts and their own
-- link is the one it was started with (a revert, a new send or a changed recipient makes a new one, or none, and
-- closes the sitting for good). Which sitting opened it is kept for the transaction (`spector.in_person`), so the
-- trail can say so.
create or replace function private.agreement_by_token(p_token text, out rec public.agreement_recipients, out ag public.agreements)
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  sitting public.agreement_host_sessions;
begin
  perform private.agreement_server_only();
  perform set_config('spector.in_person', '', true);
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  h := private.agreement_token_hash(p_token);
  select * into rec from public.agreement_recipients r where r.token_hash = h;
  if rec.id is null then
    select * into sitting from public.agreement_host_sessions s where s.token_hash = h and s.expires_at > now();
    if sitting.id is not null then
      select * into rec from public.agreement_recipients r where r.id = sitting.recipient_id and r.token_hash = sitting.link_hash;
    end if;
  end if;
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
  if sitting.id is null then
    select * into rec from public.agreement_recipients r where r.id = rec.id and r.token_hash = h for update;
  else
    select * into rec from public.agreement_recipients r
    where r.id = rec.id and r.token_hash = sitting.link_hash
      and exists (select 1 from public.agreement_host_sessions s
                  where s.id = sitting.id and s.token_hash = h and s.expires_at > now())
    for update;
  end if;
  if rec.id is null then
    rec := null;
    ag := null;
    return;
  end if;
  if sitting.id is not null then
    perform set_config('spector.in_person', sitting.id::text, true);
  end if;
  if ag.status in ('sent', 'viewed') and ag.expires_at is not null and ag.expires_at < now() then
    update public.agreements set status = 'expired' where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'expired');
  end if;
end;
$$;
revoke all on function private.agreement_by_token(text) from public, anon;
grant execute on function private.agreement_by_token(text) to authenticated, service_role;

-- What a sitting's recipient does goes on the trail as done in person, with who hosted it.
create or replace function private.agreement_event_in_person()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sitting public.agreement_host_sessions;
  id_text text := current_setting('spector.in_person', true);
begin
  if id_text is null or id_text = '' or new.recipient_id is null then
    return new;
  end if;
  select * into sitting from public.agreement_host_sessions s where s.id = id_text::uuid;
  if sitting.recipient_id is distinct from new.recipient_id then
    return new;
  end if;
  new.details := coalesce(new.details, '{}'::jsonb) || jsonb_build_object('in_person', true, 'host', sitting.host_name);
  return new;
end;
$$;
revoke all on function private.agreement_event_in_person() from public, anon, authenticated;
create trigger agreement_events_in_person before insert on public.agreement_events
  for each row when (new.kind in ('viewed', 'signed', 'approved', 'declined'))
  execute function private.agreement_event_in_person();

-- ───────────────────────────── starting one ─────────────────────────────
-- A lawyer starts a sitting for a signer or approver whose turn it is. Not for a CC (nothing to sign) nor for
-- someone at the firm (they sign from their own account). Each refusal says why, with a hint. Returns the page
-- to open on this device and when it stops opening.
create or replace function public.agreement_start_in_person(p_agreement uuid, p_recipient uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  rec public.agreement_recipients;
  ahead text;
  ahead_count integer;
  token text := private.agreement_new_token();
  host text := coalesce(private.agreement_member_label(auth.uid()), 'Someone at the firm');
  until timestamptz := now() + interval '2 hours';
begin
  if ag.status not in ('sent', 'viewed') or (ag.expires_at is not null and ag.expires_at < now()) then
    raise exception 'Only an agreement out for signature can be signed in person.'
      using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  select * into rec from public.agreement_recipients r where r.id = p_recipient and r.agreement_id = ag.id for update;
  if not found then
    raise exception 'recipient not found' using errcode = 'P0002', hint = 'recipient_not_found';
  end if;
  if rec.role = 'cc' then
    raise exception '% gets a copy: there''s nothing for them to sign.', rec.name using errcode = 'P0001', hint = 'in_person_cc';
  end if;
  if rec.status in ('signed', 'approved', 'declined') then
    raise exception '% has already %.', rec.name,
      case rec.status when 'approved' then 'approved it' when 'declined' then 'declined it' else 'signed it' end
      using errcode = 'P0001', hint = 'recipient_done';
  end if;
  if private.agreement_recipient_member(ag.id, rec.email) is not null then
    raise exception '% is at the firm: they sign from their own account.', rec.name
      using errcode = 'P0001', hint = 'in_person_member';
  end if;
  if not private.agreement_can_act(ag, rec) then
    select string_agg(x.name, ', ' order by x.signing_order, x.created_at), count(*) into ahead, ahead_count
    from public.agreement_recipients x
    where x.agreement_id = ag.id and x.id <> rec.id and x.role in ('signer', 'approver')
      and x.signing_order < rec.signing_order and x.status not in ('signed', 'approved');
    raise exception 'It isn''t %''s turn yet: %.', rec.name,
      case when ahead_count = 0 then 'their link isn''t open'
           when ahead_count = 1 then ahead || ' signs first'
           else ahead || ' sign first' end
      using errcode = 'P0001', hint = 'in_person_not_turn';
  end if;
  delete from public.agreement_host_sessions s where s.recipient_id = rec.id;
  insert into public.agreement_host_sessions (workspace_id, agreement_id, recipient_id, link_hash, token_hash, hosted_by, host_name, expires_at)
  values (ag.workspace_id, ag.id, rec.id, rec.token_hash, private.agreement_token_hash(token), auth.uid(), left(host, 200), until);
  perform private.agreement_log(ag, 'hosted', rec.id, jsonb_build_object('name', rec.name, 'until', until));
  return jsonb_build_object('path', '/sign/' || token, 'expires_at', until, 'recipient_id', rec.id);
end;
$$;
revoke all on function public.agreement_start_in_person(uuid, uuid) from public, anon;
grant execute on function public.agreement_start_in_person(uuid, uuid) to authenticated, service_role;

-- The signing page's question: was this link a sitting's, and whose? Null for a recipient's own link.
create or replace function public.agreement_signing_host(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  sitting public.agreement_host_sessions;
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into sitting from public.agreement_host_sessions s where s.token_hash = private.agreement_token_hash(p_token);
  if sitting.id is null then
    return null;
  end if;
  return jsonb_build_object('host', sitting.host_name, 'expires_at', sitting.expires_at, 'agreement_id', sitting.agreement_id);
end;
$$;
revoke all on function public.agreement_signing_host(text) from public, anon;
grant execute on function public.agreement_signing_host(text) to authenticated, service_role;

-- The firm's audit log: who opened which agreement for whom.
create or replace function private.audit_agreement_hosted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  select * into ag from public.agreements a where a.id = new.agreement_id;
  perform private.audit(new.workspace_id, 'agreement.in_person',
    format('Opened the agreement %s for %s to sign in person', ag.title, new.details ->> 'name'),
    'agreement', ag.id::text, jsonb_build_object('recipient', new.recipient_id),
    p_matter => ag.matter_id, p_client => ag.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_hosted() from public, anon, authenticated;
create trigger agreement_events_audit_hosted after insert on public.agreement_events
  for each row when (new.kind = 'hosted') execute function private.audit_agreement_hosted();
