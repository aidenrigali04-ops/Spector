-- Agreements, slice 3: sending for signature and signing (docs/phases/m6-agreements.md).
--
-- 1. Only a lawyer sends (private.agreement_can_send), and only a draft that's ready: someone signs or approves,
--    every party with fields has a recipient, every signer has a field, and no variable the text uses is empty.
--    Sending freezes what was sent (text and values) with its SHA-256, and opens the first signers' links.
-- 2. There is no email service yet. What would be emailed goes to agreement_outbox: the message and, for a
--    request, the signing link's path. The firm copies the link or opens the message in its own mail app. A
--    link's token is random (244 bits), shown once in the outbox and kept only as its SHA-256 on the recipient.
-- 3. Signing runs on a public page with no sign-in. Its functions are the server's alone: they refuse a member's
--    or an anonymous caller's own statement, and the server calls them with the visitor's token, IP and browser.
--    A signer consents to electronic records first (ESIGN); every view, signature and decline is on the trail.
-- 4. With signing order on, each group's links open when the group before it is done. When everyone who signs or
--    approves is done, the agreement is completed and its final SHA-256 covers the text, values and signatures.

-- ───────────────────────────── the outbox ─────────────────────────────
create table public.agreement_outbox (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  recipient_id uuid references public.agreement_recipients (id) on delete set null,
  kind text not null check (kind in ('request', 'reminder', 'completed', 'declined', 'voided')),
  to_name text not null check (length(to_name) between 1 and 200),
  to_email text not null check (length(to_email) between 3 and 320),
  subject text not null check (length(subject) between 1 and 300),
  body text not null check (length(body) <= 5000),
  -- '/sign/<token>' for a request or reminder: the app's origin goes in front of it.
  link_path text check (link_path is null or link_path ~ '^/sign/[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  -- How the firm sent it on, with no email service: copied the link, opened it in their mail app, or marked it sent.
  handled_at timestamptz,
  handled_by uuid references auth.users (id),
  handled_how text check (handled_how in ('copied', 'mailed', 'marked')),
  check ((handled_at is null) = (handled_how is null)),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_outbox_agreement_idx on public.agreement_outbox (agreement_id, workspace_id, created_at);
create index agreement_outbox_workspace_idx on public.agreement_outbox (workspace_id, created_at desc);
create index agreement_outbox_recipient_idx on public.agreement_outbox (recipient_id) where recipient_id is not null;
create index agreement_outbox_created_by_idx on public.agreement_outbox (created_by) where created_by is not null;
create index agreement_outbox_handled_by_idx on public.agreement_outbox (handled_by) where handled_by is not null;

alter table public.agreement_outbox enable row level security;
revoke all on public.agreement_outbox from anon, authenticated;
grant select on public.agreement_outbox to authenticated;
-- Whoever sees the agreement sees what was sent for it; the agreements table's own policy applies the walls.
create policy agreement_outbox_through_agreement on public.agreement_outbox for select to authenticated
  using (exists (select 1 from public.agreements a
                 where a.id = agreement_outbox.agreement_id and a.workspace_id = agreement_outbox.workspace_id));

-- One signer per party: a party's fields are filled once, by the one recipient who signs as it.
create unique index agreement_recipients_signer_role_idx on public.agreement_recipients (agreement_id, role_key)
  where role = 'signer' and role_key is not null;

-- ───────────────────────────── what signers filled in ─────────────────────────────
create table public.agreement_field_values (
  agreement_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  field_id text not null check (field_id ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  recipient_id uuid not null references public.agreement_recipients (id) on delete cascade,
  kind text not null check (kind in ('signature', 'initials', 'date', 'name', 'email', 'text', 'checkbox', 'dropdown')),
  -- A typed value, the date signed, a name, 'true'/'false' for a box; for a signature, the typed name.
  value text check (value is null or length(value) <= 1000),
  -- A signature or initials: how it was made ('typed' or 'drawn') and, drawn, the picture as a PNG data URL.
  method text check (method in ('typed', 'drawn')),
  image text check (image is null or (image ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and length(image) <= 400000)),
  at timestamptz not null default now(),
  primary key (agreement_id, field_id),
  foreign key (agreement_id, workspace_id) references public.agreements (id, workspace_id) on delete cascade
);
create index agreement_field_values_agreement_idx on public.agreement_field_values (agreement_id, workspace_id);
create index agreement_field_values_workspace_idx on public.agreement_field_values (workspace_id);
create index agreement_field_values_recipient_idx on public.agreement_field_values (recipient_id);

alter table public.agreement_field_values enable row level security;
revoke all on public.agreement_field_values from anon, authenticated;
grant select on public.agreement_field_values to authenticated;
create policy agreement_field_values_through_agreement on public.agreement_field_values for select to authenticated
  using (exists (select 1 from public.agreements a
                 where a.id = agreement_field_values.agreement_id and a.workspace_id = agreement_field_values.workspace_id));

-- ───────────────────────────── helpers ─────────────────────────────
-- The fields a text places, as (id, kind, role, required, label).
create or replace function private.agreement_fields(doc jsonb)
returns table (id text, kind text, role text, required boolean, label text)
language sql immutable set search_path = '' as $$
  select f -> 'attrs' ->> 'id', f -> 'attrs' ->> 'kind', f -> 'attrs' ->> 'role',
         coalesce((f -> 'attrs' ->> 'required')::boolean, true), f -> 'attrs' ->> 'label'
  from jsonb_path_query(coalesce(doc, '{}'::jsonb), 'strict $.**? (@.type == "agreementField")') f;
$$;
revoke all on function private.agreement_fields(jsonb) from public, anon;
grant execute on function private.agreement_fields(jsonb) to authenticated, service_role;

-- The variables a text uses.
create or replace function private.agreement_variable_keys(doc jsonb)
returns setof text language sql immutable set search_path = '' as $$
  select distinct k #>> '{}'
  from jsonb_path_query(coalesce(doc, '{}'::jsonb), 'strict $.**? (@.type == "agreementVariable").attrs.key') k;
$$;
revoke all on function private.agreement_variable_keys(jsonb) from public, anon;
grant execute on function private.agreement_variable_keys(jsonb) to authenticated, service_role;

-- A link's token: two random UUIDs (244 random bits) as 64 hex digits, and the hash the recipient keeps.
create or replace function private.agreement_new_token()
returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;
revoke all on function private.agreement_new_token() from public, anon;
grant execute on function private.agreement_new_token() to authenticated, service_role;

create or replace function private.agreement_token_hash(token text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(token, 'UTF8')), 'hex');
$$;
revoke all on function private.agreement_token_hash(text) from public, anon;
grant execute on function private.agreement_token_hash(text) to authenticated, service_role;

-- Refuses a member's or an anonymous visitor's session: what only the server may run. The session's role, not
-- current_user, which inside a security-definer function is its owner whoever called it.
create or replace function private.agreement_server_only()
returns void language plpgsql set search_path = '' as $$
begin
  if coalesce(nullif(current_setting('role', true), ''), 'none') in ('anon', 'authenticated') then
    raise exception 'only the server runs this' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function private.agreement_server_only() from public, anon;
grant execute on function private.agreement_server_only() to authenticated, service_role;

-- Opens the links of the recipients due next: every pending signer and approver (signing order off), or the
-- lowest pending group (on). Each gets a new token, kept as its hash, and a request in the outbox with the link.
-- Invoker: from send_agreement or agreement_sign it runs as their owner; a member calling it is refused here.
create or replace function private.agreement_open_links(ag public.agreements, by_user uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  r record;
  token text;
  next_order integer;
  opened integer := 0;
  firm text;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens signing links' using errcode = 'insufficient_privilege';
  end if;
  if ag.signing_order then
    -- The next group opens only once nobody whose link is open is still to sign.
    if exists (select 1 from public.agreement_recipients x
               where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status in ('sent', 'viewed')) then
      return 0;
    end if;
    select min(x.signing_order) into next_order from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status = 'pending';
    if next_order is null then
      return 0;
    end if;
  end if;
  select w.name into firm from public.workspaces w where w.id = ag.workspace_id;
  for r in
    select x.* from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status = 'pending'
      and (not ag.signing_order or x.signing_order = next_order)
    order by x.signing_order, x.created_at
  loop
    token := private.agreement_new_token();
    update public.agreement_recipients set status = 'sent', token_hash = private.agreement_token_hash(token)
    where id = r.id;
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body,
                                         link_path, created_by)
    values (ag.id, ag.workspace_id, r.id, 'request', r.name, r.email,
            coalesce(nullif(ag.email_subject, ''), format('Please %s: %s', case when r.role = 'approver' then 'approve' else 'sign' end, ag.title)),
            coalesce(nullif(ag.email_message, ''),
                     format('%s has sent you %s to %s.', coalesce(firm, 'Your lawyer'), ag.title,
                            case when r.role = 'approver' then 'review and approve' else 'review and sign' end)),
            '/sign/' || token, by_user);
    opened := opened + 1;
  end loop;
  return opened;
end;
$$;
revoke all on function private.agreement_open_links(public.agreements, uuid) from public, anon;
grant execute on function private.agreement_open_links(public.agreements, uuid) to authenticated, service_role;

-- ───────────────────────────── sending ─────────────────────────────
-- A lawyer sends a ready draft. The refusal says what isn't ready, with hint 'agreement_not_ready'.
create or replace function public.send_agreement(
  p_agreement uuid, p_subject text default null, p_message text default null,
  p_expires_in_days integer default 30, p_remind_every_days integer default 3
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ag public.agreements;
  problem text;
  opened integer;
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
    jsonb_build_object('hash', ag.content_hash, 'opened', opened, 'expires_at', ag.expires_at));
  return jsonb_build_object('status', ag.status, 'opened', opened, 'hash', ag.content_hash, 'expires_at', ag.expires_at);
end;
$$;
revoke all on function public.send_agreement(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.send_agreement(uuid, text, text, integer, integer) to authenticated, service_role;

-- A member says how they sent an outbox message on (copied the link, their mail app, or by hand).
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

-- ───────────────────────────── signing (the server's alone) ─────────────────────────────
-- The recipient a token opens, and their agreement, locked; an open agreement past its expiry expires here.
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
  -- Read again under the lock: a second request for the same link (a double click) sees what the first did.
  select * into rec from public.agreement_recipients r where r.id = rec.id for update;
  if ag.status in ('sent', 'viewed') and ag.expires_at is not null and ag.expires_at < now() then
    update public.agreements set status = 'expired' where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'expired');
  end if;
end;
$$;
revoke all on function private.agreement_by_token(text) from public, anon;
grant execute on function private.agreement_by_token(text) to authenticated, service_role;

-- Whether it's a recipient's turn: signing order off, or nobody before them still to sign.
create or replace function private.agreement_turn(ag public.agreements, rec public.agreement_recipients)
returns boolean language sql stable security invoker set search_path = '' as $$
  select not ag.signing_order or not exists (
    select 1 from public.agreement_recipients x
    where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.signing_order < rec.signing_order
      and x.status not in ('signed', 'approved'));
$$;
revoke all on function private.agreement_turn(public.agreements, public.agreement_recipients) from public, anon;
grant execute on function private.agreement_turn(public.agreements, public.agreement_recipients) to authenticated, service_role;

-- What the signing page shows for a token, or null: the agreement as sent, who it's for and where everyone is.
create or replace function public.agreement_for_signing(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'agreement', jsonb_build_object(
      'id', ag.id, 'title', ag.title, 'status', ag.status, 'sent_at', ag.sent_at, 'expires_at', ag.expires_at,
      'completed_at', ag.completed_at, 'signing_order', ag.signing_order, 'content_hash', ag.content_hash,
      'content', ag.sent_content -> 'content', 'variables', ag.sent_content -> 'variables',
      'message', ag.email_message),
    'firm', (select jsonb_build_object('name', w.name, 'timezone', coalesce(w.timezone, 'UTC'))
             from public.workspaces w where w.id = ag.workspace_id),
    'sender', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = ag.sent_by),
    'me', jsonb_build_object('id', found_rec.id, 'name', found_rec.name, 'email', found_rec.email, 'role', found_rec.role,
                             'role_key', found_rec.role_key, 'status', found_rec.status, 'color', found_rec.color,
                             'turn', private.agreement_turn(ag, found_rec)),
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'role', r.role, 'role_key', r.role_key,
                                          'status', r.status, 'color', r.color, 'signing_order', r.signing_order,
                                          'completed_at', r.completed_at) order by r.signing_order, r.created_at)
      from public.agreement_recipients r where r.agreement_id = ag.id), '[]'::jsonb),
    'values', coalesce((
      select jsonb_agg(jsonb_build_object('field_id', v.field_id, 'recipient_id', v.recipient_id, 'kind', v.kind,
                                          'value', v.value, 'method', v.method, 'image', v.image, 'at', v.at))
      from public.agreement_field_values v where v.agreement_id = ag.id), '[]'::jsonb));
end;
$$;
revoke all on function public.agreement_for_signing(text) from public, anon;
grant execute on function public.agreement_for_signing(text) to authenticated, service_role;

-- The signer opened their link: the first time marks them (and a sent agreement) viewed; each opening is on
-- the trail, at most once in ten minutes.
create or replace function public.agreement_signing_viewed(p_token text, p_ip text default null, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null or ag.status not in ('sent', 'viewed') then
    return;
  end if;
  if found_rec.status = 'sent' then
    update public.agreement_recipients set status = 'viewed', viewed_at = now() where id = found_rec.id;
  end if;
  if ag.status = 'sent' then
    update public.agreements set status = 'viewed' where id = ag.id returning * into ag;
  end if;
  if not exists (select 1 from public.agreement_events e
                 where e.agreement_id = ag.id and e.recipient_id = found_rec.id and e.kind = 'viewed'
                   and e.at > now() - interval '10 minutes') then
    perform private.agreement_log(ag, 'viewed', found_rec.id, '{}'::jsonb,
      format('%s (%s)', found_rec.name, found_rec.email), left(p_ip, 64), p_user_agent);
  end if;
end;
$$;
revoke all on function public.agreement_signing_viewed(text, text, text) from public, anon;
grant execute on function public.agreement_signing_viewed(text, text, text) to authenticated, service_role;

-- A signer signs (or an approver approves): with consent to sign electronically, and every required field of
-- theirs filled. Dates, names and emails are the database's, not the page's. The last one completes it.
create or replace function public.agreement_sign(
  p_token text, p_values jsonb, p_consent boolean, p_ip text default null, p_user_agent text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
  f record;
  v jsonb;
  tz text;
  label text;
  remaining integer;
  opened integer := 0;
  final_hash text;
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null then
    raise exception 'This signing link isn''t valid.' using errcode = 'P0002', hint = 'signing_not_found';
  end if;
  if ag.status not in ('sent', 'viewed') then
    raise exception 'This agreement is %.', ag.status using errcode = 'P0001', hint = 'signing_closed';
  end if;
  if found_rec.role not in ('signer', 'approver') or found_rec.status not in ('sent', 'viewed') then
    raise exception 'You''ve already finished.' using errcode = 'P0001', hint = 'signing_done';
  end if;
  if not private.agreement_turn(ag, found_rec) then
    raise exception 'It isn''t your turn to sign yet.' using errcode = 'P0001', hint = 'signing_not_turn';
  end if;
  if p_consent is not true then
    raise exception 'Agree to sign electronically first.' using errcode = 'P0001', hint = 'signing_consent';
  end if;
  if p_values is not null and jsonb_typeof(p_values) <> 'object' then
    raise exception 'The values aren''t readable.' using errcode = '22023', hint = 'signing_invalid';
  end if;

  select coalesce(w.timezone, 'UTC') into tz from public.workspaces w where w.id = ag.workspace_id;
  label := format('%s (%s)', found_rec.name, found_rec.email);

  for f in select * from private.agreement_fields(ag.sent_content -> 'content') x
           where found_rec.role = 'signer' and x.role = found_rec.role_key
  loop
    v := coalesce(p_values, '{}'::jsonb) -> f.id;
    if f.kind = 'date' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, to_char(now() at time zone tz, 'FMMonth FMDD, YYYY'));
    elsif f.kind = 'name' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, found_rec.name);
    elsif f.kind = 'email' then
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, found_rec.email);
    elsif f.kind in ('signature', 'initials') then
      if v is null or jsonb_typeof(v) <> 'object' or v ->> 'method' not in ('typed', 'drawn')
         or (v ->> 'method' = 'typed' and coalesce(btrim(v ->> 'text'), '') = '')
         or (v ->> 'method' = 'drawn' and coalesce(v ->> 'image', '') = '') then
        if f.required then
          raise exception 'Sign every % field.', f.kind using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value, method, image)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(v ->> 'text'), 200), v ->> 'method',
              case when v ->> 'method' = 'drawn' then v ->> 'image' end);
    elsif f.kind = 'checkbox' then
      if f.required and coalesce(v #>> '{}', 'false') <> 'true' then
        raise exception 'Tick every required box.' using errcode = 'P0001', hint = 'signing_incomplete';
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, case when v #>> '{}' = 'true' then 'true' else 'false' end);
    else
      if coalesce(btrim(v #>> '{}'), '') = '' then
        if f.required then
          raise exception 'Fill in every required field.' using errcode = 'P0001', hint = 'signing_incomplete';
        end if;
        continue;
      end if;
      insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value)
      values (ag.id, ag.workspace_id, f.id, found_rec.id, f.kind, left(btrim(v #>> '{}'), 1000));
    end if;
  end loop;

  update public.agreement_recipients
  set status = case when found_rec.role = 'approver' then 'approved' else 'signed' end,
      completed_at = now(), viewed_at = coalesce(viewed_at, now())
  where id = found_rec.id;
  perform private.agreement_log(ag, case when found_rec.role = 'approver' then 'approved' else 'signed' end, found_rec.id,
    jsonb_build_object('consent', true), label, left(p_ip, 64), p_user_agent);

  select count(*) into remaining from public.agreement_recipients x
  where x.agreement_id = ag.id and x.role in ('signer', 'approver') and x.status not in ('signed', 'approved');
  if remaining = 0 then
    final_hash := encode(sha256(convert_to(jsonb_build_object(
      'sent', ag.sent_content,
      'values', coalesce((select jsonb_agg(jsonb_build_object('field', v2.field_id, 'value', v2.value, 'method', v2.method,
                                                              'image', v2.image) order by v2.field_id)
                          from public.agreement_field_values v2 where v2.agreement_id = ag.id), '[]'::jsonb))::text, 'UTF8')), 'hex');
    update public.agreements set status = 'completed', completed_at = now(), content_hash = final_hash
    where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'completed', null, jsonb_build_object('hash', final_hash,
      'sent_hash', encode(sha256(convert_to(ag.sent_content::text, 'UTF8')), 'hex')));
    -- Everyone hears it's done; a signer's own link now opens the signed copy.
    insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path)
    select ag.id, ag.workspace_id, x.id, 'completed', x.name, x.email, format('Completed: %s', ag.title),
           format('Everyone has signed %s. A copy is kept with %s.', ag.title,
                  coalesce((select w.name from public.workspaces w where w.id = ag.workspace_id), 'the firm')),
           (select o.link_path from public.agreement_outbox o
            where o.recipient_id = x.id and o.kind = 'request' order by o.created_at desc limit 1)
    from public.agreement_recipients x where x.agreement_id = ag.id;
  elsif ag.signing_order then
    opened := private.agreement_open_links(ag, ag.sent_by);
  end if;
  return jsonb_build_object('status', ag.status, 'opened', opened);
end;
$$;
revoke all on function public.agreement_sign(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.agreement_sign(text, jsonb, boolean, text, text) to authenticated, service_role;

-- A signer declines, with their reason: the agreement is declined for everyone, and nobody else can sign it.
create or replace function public.agreement_decline(p_token text, p_reason text, p_ip text default null, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  found_rec public.agreement_recipients;
  hit record;
  ag public.agreements;
  why text := nullif(btrim(left(coalesce(p_reason, ''), 1000)), '');
begin
  perform private.agreement_server_only();
  select * into hit from private.agreement_by_token(p_token);
  found_rec := hit.rec;
  ag := hit.ag;
  if found_rec.id is null then
    raise exception 'This signing link isn''t valid.' using errcode = 'P0002', hint = 'signing_not_found';
  end if;
  if ag.status not in ('sent', 'viewed') or found_rec.status not in ('sent', 'viewed') then
    raise exception 'This agreement can''t be declined now.' using errcode = 'P0001', hint = 'signing_closed';
  end if;
  if why is null then
    raise exception 'Say why you''re declining.' using errcode = 'P0001', hint = 'signing_reason';
  end if;
  update public.agreement_recipients set status = 'declined', decline_reason = why, completed_at = now() where id = found_rec.id;
  update public.agreements set status = 'declined' where id = ag.id returning * into ag;
  perform private.agreement_log(ag, 'declined', found_rec.id, jsonb_build_object('reason', why),
    format('%s (%s)', found_rec.name, found_rec.email), left(p_ip, 64), p_user_agent);
end;
$$;
revoke all on function public.agreement_decline(text, text, text, text) from public, anon;
grant execute on function public.agreement_decline(text, text, text, text) to authenticated, service_role;

-- ───────────────────────────── the firm's audit log ─────────────────────────────
-- Sent, completed and declined reach the audit log as the status moves (the functions above run at depth 0,
-- where private.audit refuses a member's call; a trigger is where it's called from).
create or replace function private.audit_agreement_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is not distinct from old.status or new.status not in ('sent', 'completed', 'declined', 'expired') then
    return null;
  end if;
  perform private.audit(new.workspace_id, 'agreement.' || new.status,
    format('%s the agreement %s', initcap(new.status), new.title),
    'agreement', new.id::text, jsonb_build_object('hash', new.content_hash), coalesce(new.sent_by, new.owner_id),
    p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_status() from public, anon, authenticated;
create trigger agreements_audit_status after update of status on public.agreements
  for each row execute function private.audit_agreement_status();
