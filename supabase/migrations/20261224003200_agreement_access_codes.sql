-- Access codes (PandaDoc's recipient authentication, by passcode): a lawyer sets a code for someone outside the
-- firm and tells it to them themselves, by phone or in person; Spector never sends it. Their link then opens
-- nothing until the code is entered in that browser, which is good for twelve hours and for that link only. Five
-- wrong tries lock it for fifteen minutes. Signing in person skips it: the lawyer is there. Every step that
-- matters is on the trail; the code itself is kept only as a salted hash.

-- ───────────────────────────── the codes, and who has entered them ─────────────────────────────
create table public.agreement_access_codes (
  recipient_id uuid primary key references public.agreement_recipients (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null,
  salt text not null check (salt ~ '^[0-9a-f]{32}$'),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  failures integer not null default 0 check (failures between 0 and 5),
  locked_until timestamptz,
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now(),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_access_codes_agreement_idx on public.agreement_access_codes (agreement_id, workspace_id);
create index agreement_access_codes_workspace_idx on public.agreement_access_codes (workspace_id);
create index agreement_access_codes_set_by_idx on public.agreement_access_codes (set_by);
alter table public.agreement_access_codes enable row level security;
revoke all on public.agreement_access_codes from anon, authenticated;

-- A browser that entered the code: its key (in a cookie scoped to the link, kept here hashed), bound to the link
-- as it was, so a new link (a revert and a new send, the recipient changed) asks again.
create table public.agreement_access_grants (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.agreement_recipients (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  link_hash text not null check (link_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_access_grants_recipient_idx on public.agreement_access_grants (recipient_id);
create index agreement_access_grants_agreement_idx on public.agreement_access_grants (agreement_id, workspace_id);
create index agreement_access_grants_workspace_idx on public.agreement_access_grants (workspace_id);
alter table public.agreement_access_grants enable row level security;
revoke all on public.agreement_access_grants from anon, authenticated;

alter table public.agreement_events drop constraint agreement_events_kind_check;
alter table public.agreement_events add constraint agreement_events_kind_check check (kind in (
  'created', 'sent', 'viewed', 'signed', 'approved', 'declined', 'completed', 'voided', 'reverted',
  'reminded', 'expired', 'deleted', 'restored', 'link_copied', 'reassigned', 'hosted',
  'access_set', 'verified', 'access_locked'));

-- A code as it's compared: spaces dropped, letters in capitals, so "ab12 cd" and "AB12CD" are one code.
create or replace function private.agreement_access_normal(p_code text)
returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
$$;
revoke all on function private.agreement_access_normal(text) from public, anon;
grant execute on function private.agreement_access_normal(text) to authenticated, service_role;

-- Someone else in a recipient's place (any new email) doesn't inherit their code, nor anyone's entry of it; the
-- trail says the code went, so nobody thinks the new link is still behind it.
create or replace function private.agreement_access_reset()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements;
begin
  delete from public.agreement_access_grants g where g.recipient_id = new.id;
  delete from public.agreement_access_codes c where c.recipient_id = new.id;
  if found then
    select * into ag from public.agreements a where a.id = new.agreement_id;
    perform private.agreement_log(ag, 'access_set', new.id,
      jsonb_build_object('name', old.name, 'removed', true, 'reason', 'email_changed'));
  end if;
  return null;
end;
$$;
revoke all on function private.agreement_access_reset() from public, anon, authenticated;
create trigger agreement_recipients_access_reset after update of email on public.agreement_recipients
  for each row when (lower(old.email) is distinct from lower(new.email)) execute function private.agreement_access_reset();

-- Which of an agreement's recipients have a code, for those who can see it (never the code).
create or replace function private.agreement_coded_recipients(p_agreement uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select c.recipient_id
  from public.agreements a
  join public.agreement_access_codes c on c.agreement_id = a.id
  where a.id = p_agreement and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id);
$$;
revoke all on function private.agreement_coded_recipients(uuid) from public, anon;
grant execute on function private.agreement_coded_recipients(uuid) to authenticated, service_role;

-- ───────────────────────────── setting one ─────────────────────────────
-- A lawyer sets (or, with null, removes) a recipient's code, on a draft or an agreement out for signature. Not for
-- a CC, someone at the firm (they sign from their own account) or someone who has already acted; removing one is
-- always allowed while the agreement is open. A new code
-- closes every browser that entered the old one and clears any lock. Returns whether there's a code now.
create or replace function public.set_agreement_access_code(p_agreement uuid, p_recipient uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ag public.agreements := private.agreement_for_lawyer(p_agreement);
  rec public.agreement_recipients;
  code text := private.agreement_access_normal(p_code);
  salt text := replace(gen_random_uuid()::text, '-', '');
  had boolean;
begin
  if ag.status not in ('draft', 'sent', 'viewed') or (ag.status <> 'draft' and ag.expires_at is not null and ag.expires_at < now()) then
    raise exception 'Only a draft or an agreement out for signature takes an access code.' using errcode = 'P0001', hint = 'agreement_not_open';
  end if;
  select * into rec from public.agreement_recipients r where r.id = p_recipient and r.agreement_id = ag.id for update;
  if not found then
    raise exception 'recipient not found' using errcode = 'P0002', hint = 'recipient_not_found';
  end if;
  had := exists (select 1 from public.agreement_access_codes c where c.recipient_id = rec.id);
  -- Removing one is always allowed (someone who has since joined the firm, say, mustn't be left behind a code).
  if p_code is null then
    delete from public.agreement_access_grants g where g.recipient_id = rec.id;
    delete from public.agreement_access_codes c where c.recipient_id = rec.id;
    if had then
      perform private.agreement_log(ag, 'access_set', rec.id, jsonb_build_object('name', rec.name, 'removed', true));
    end if;
    return jsonb_build_object('recipient_id', rec.id, 'access_code', false);
  end if;
  if rec.role = 'cc' then
    raise exception '% gets a copy: there''s nothing for a code to protect.', rec.name using errcode = 'P0001', hint = 'access_code_cc';
  end if;
  if rec.status in ('signed', 'approved', 'declined') then
    raise exception '% has already %.', rec.name,
      case rec.status when 'approved' then 'approved it' when 'declined' then 'declined it' else 'signed it' end
      using errcode = 'P0001', hint = 'recipient_done';
  end if;
  if private.agreement_recipient_member(ag.id, rec.email) is not null then
    raise exception '% is at the firm: they sign from their own account, without a code.', rec.name
      using errcode = 'P0001', hint = 'access_code_member';
  end if;
  -- Six at least: five wrong tries lock it for fifteen minutes, so about twenty guesses an hour, which a million
  -- six-digit codes outlast by years.
  if code !~ '^[A-Z0-9]{6,20}$' then
    raise exception 'An access code is 6 to 20 letters or digits.' using errcode = 'P0001', hint = 'access_code_invalid';
  end if;
  delete from public.agreement_access_grants g where g.recipient_id = rec.id;
  insert into public.agreement_access_codes (recipient_id, workspace_id, agreement_id, salt, code_hash, set_by)
  values (rec.id, ag.workspace_id, ag.id, salt, private.agreement_token_hash(salt || ':' || code), auth.uid())
  on conflict (recipient_id) do update
    set salt = excluded.salt, code_hash = excluded.code_hash, failures = 0, locked_until = null,
        set_by = excluded.set_by, set_at = now();
  perform private.agreement_log(ag, 'access_set', rec.id, jsonb_build_object('name', rec.name, 'changed', had));
  return jsonb_build_object('recipient_id', rec.id, 'access_code', true);
end;
$$;
revoke all on function public.set_agreement_access_code(uuid, uuid, text) from public, anon;
grant execute on function public.set_agreement_access_code(uuid, uuid, text) to authenticated, service_role;

-- ───────────────────────────── a link asks for it ─────────────────────────────
-- 20261224003100's, and a recipient's own link with a code opens only for a browser that entered it (its key is
-- `spector.access_key`, set by the server for the transaction from the link's cookie). Without it: refused, with
-- the hint signing_locked, so the page asks for the code. A sitting to sign in person doesn't ask.
create or replace function private.agreement_by_token(p_token text, out rec public.agreement_recipients, out ag public.agreements)
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  sitting public.agreement_host_sessions;
  key text := nullif(current_setting('spector.access_key', true), '');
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
  if sitting.id is null
     and exists (select 1 from public.agreement_access_codes c where c.recipient_id = rec.id)
     and not exists (select 1 from public.agreement_access_grants g
                     where g.recipient_id = rec.id and g.key_hash = private.agreement_token_hash(coalesce(key, ''))
                       and g.link_hash = h and g.expires_at > now()) then
    raise exception 'Enter the access code to open this agreement.' using errcode = 'P0001', hint = 'signing_locked';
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

-- Whole minutes until a moment, rounded up, at least one: how a lock's wait is said.
create or replace function private.agreement_minutes_until(t timestamptz)
returns integer language sql stable set search_path = '' as $$
  select greatest(1, ceil(extract(epoch from (t - now())) / 60))::integer;
$$;
revoke all on function private.agreement_minutes_until(timestamptz) from public, anon;
grant execute on function private.agreement_minutes_until(timestamptz) to authenticated, service_role;

-- What the code page may show before the code is entered: the firm, the recipient's first name, and whether
-- it's locked (until when, and how many minutes that is, rounded up). Nothing of the agreement. Null for a link
-- with no code, or no link at all.
create or replace function public.agreement_signing_lock(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  rec public.agreement_recipients;
  c public.agreement_access_codes;
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into rec from public.agreement_recipients r where r.token_hash = private.agreement_token_hash(p_token)
    and exists (select 1 from public.agreements a where a.id = r.agreement_id and a.deleted_at is null);
  if rec.id is null then
    return null;
  end if;
  select * into c from public.agreement_access_codes x where x.recipient_id = rec.id;
  if c.recipient_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'firm', (select w.name from public.workspaces w where w.id = rec.workspace_id),
    'name', split_part(btrim(rec.name), ' ', 1),
    'locked_until', case when c.locked_until > now() then c.locked_until end,
    'minutes_left', case when c.locked_until > now() then private.agreement_minutes_until(c.locked_until) end,
    'tries_left', 5 - c.failures);
end;
$$;
revoke all on function public.agreement_signing_lock(text) from public, anon;
grant execute on function public.agreement_signing_lock(text) to authenticated, service_role;

-- Entering the code. Right: a key for this browser, good for twelve hours on this link, and the trail says the
-- code was entered (from where). Wrong: how many tries are left; the fifth wrong try in a row locks it for
-- fifteen minutes, on the trail too. Never raises for a wrong code, so the count is kept.
create or replace function public.agreement_signing_unlock(p_token text, p_code text, p_ip text default null, p_user_agent text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  h text;
  rec public.agreement_recipients;
  ag public.agreements;
  c public.agreement_access_codes;
  key text;
  until timestamptz;
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  h := private.agreement_token_hash(p_token);
  select * into rec from public.agreement_recipients r where r.token_hash = h;
  if rec.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into ag from public.agreements a where a.id = rec.agreement_id and a.deleted_at is null for update;
  select * into c from public.agreement_access_codes x where x.recipient_id = rec.id for update;
  if ag.id is null or c.recipient_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if c.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', c.locked_until,
                              'minutes_left', private.agreement_minutes_until(c.locked_until));
  end if;
  if private.agreement_token_hash(c.salt || ':' || private.agreement_access_normal(p_code)) = c.code_hash then
    update public.agreement_access_codes set failures = 0, locked_until = null where recipient_id = rec.id;
    key := private.agreement_new_token();
    until := now() + interval '12 hours';
    insert into public.agreement_access_grants (recipient_id, workspace_id, agreement_id, key_hash, link_hash, expires_at)
    values (rec.id, rec.workspace_id, rec.agreement_id, private.agreement_token_hash(key), h, until);
    delete from public.agreement_access_grants g where g.recipient_id = rec.id and g.expires_at <= now();
    perform private.agreement_log(ag, 'verified', rec.id, jsonb_build_object('method', 'access_code'),
      format('%s (%s)', rec.name, rec.email), left(p_ip, 64), p_user_agent);
    return jsonb_build_object('ok', true, 'key', key, 'expires_at', until);
  end if;
  if c.failures + 1 >= 5 then
    update public.agreement_access_codes set failures = 0, locked_until = now() + interval '15 minutes'
    where recipient_id = rec.id returning locked_until into until;
    perform private.agreement_log(ag, 'access_locked', rec.id, jsonb_build_object('until', until),
      format('%s (%s)', rec.name, rec.email), left(p_ip, 64), p_user_agent);
    return jsonb_build_object('ok', false, 'reason', 'locked', 'locked_until', until, 'minutes_left', private.agreement_minutes_until(until));
  end if;
  update public.agreement_access_codes set failures = failures + 1 where recipient_id = rec.id;
  return jsonb_build_object('ok', false, 'reason', 'wrong', 'tries_left', 4 - c.failures);
end;
$$;
revoke all on function public.agreement_signing_unlock(text, text, text, text) from public, anon;
grant execute on function public.agreement_signing_unlock(text, text, text, text) to authenticated, service_role;
