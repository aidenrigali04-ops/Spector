-- Client portal, slice 3: client accounts. No AI. Nothing is emailed: a lawyer makes a sign-in link and passes it on.
--
-- 1. A lawyer gives someone at a client they can see access to the portal (portal_access): a name and an email address,
--    one client at a time. They're no member and have no auth.users row, so no member's policy ever reads anything for
--    them. Their one way in is the portal functions here, which only the server runs.
-- 2. The link opens once, within seven days, for someone who types the email address it was made for, and sets a
--    password. An account is one password for one email address, and the clients it opens; a new password is a new
--    account. Only hashes are kept, of the password and of every link and session.
-- 3. On a client it shows the agreements sent to that email address, and what the firm told the client through the
--    portal (client_updates, channel portal), by matter. Nothing else: no draft, note, stage, task or file.
-- 4. On a client it shows only what someone whose link they used there, with that password, can read in Spector now:
--    nothing, once everyone who gave it to them has left. What shows on one client never comes from a link for another,
--    and nobody is told of one.
-- 5. No one at the firm can use an account to read what they can't read in Spector. Whoever made a link could have used
--    it themselves, so they could know the password chosen with it (known_to), and that account takes only their links.
--    A link from someone else takes a new password, chosen while signed in with the old one: no one at the firm had both
--    that link and the old password, so no one there knows the new one, and it takes anyone's link from then on.

-- ───────────────────────────── the tables ─────────────────────────────
-- Closed to members: staff read them through public.portal_people, and only these functions write them.
-- An account is a password, for good: one that opens no client any more is kept, and signs nobody in, so that a password
-- someone at the firm could know is never taken for a new one.
create table public.portal_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(email) and length(email) <= 320 and email ~ '^[^@\s]+@[^@\s]+$'),
  -- Made by the server (scrypt, with its salt and cost in it). The password itself never reaches the database.
  password_hash text not null check (length(password_hash) between 60 and 400),
  -- The one person at the firm who could know the password. Null: no one there could. It's never null because they were
  -- deleted: the account goes with them.
  known_to uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (id, workspace_id, email)
);
create index portal_accounts_email_idx on public.portal_accounts (workspace_id, email);
create index portal_accounts_known_to_idx on public.portal_accounts (known_to) where known_to is not null;

-- Someone at a client who was given the portal, and the account that opens it: none until they use a link for this
-- client. The name is this client's own.
create table public.portal_access (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  email text not null check (email = lower(email) and length(email) <= 320 and email ~ '^[^@\s]+@[^@\s]+$'),
  name text not null check (length(btrim(name)) between 1 and 200),
  account_id uuid,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  -- When they last had this client's part of the portal on screen. Null: not yet.
  seen_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  check (revoked_at is null or account_id is null),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  -- Only ever an account of the same address.
  foreign key (account_id, workspace_id, email) references public.portal_accounts (id, workspace_id, email) on delete set null (account_id)
);
create unique index portal_access_live_idx on public.portal_access (client_id, email) where revoked_at is null;
create index portal_access_account_idx on public.portal_access (account_id, workspace_id, email);
create index portal_access_client_idx on public.portal_access (client_id, workspace_id);
create index portal_access_workspace_idx on public.portal_access (workspace_id);
create index portal_access_granted_by_idx on public.portal_access (granted_by);
create index portal_access_revoked_by_idx on public.portal_access (revoked_by) where revoked_by is not null;

create table public.portal_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  access_id uuid not null,
  -- The portal's address when it was made, which is in the link: at a new one, it opens nothing.
  address text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  made_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Wrong email addresses typed on it: five close it.
  failures integer not null default 0 check (failures between 0 and 5),
  -- Used, and the account it was used with: it counts for as long as that's the account that opens the client.
  used_at timestamptz,
  account_id uuid,
  check ((used_at is null) = (account_id is null)),
  foreign key (access_id, workspace_id) references public.portal_access (id, workspace_id) on delete cascade,
  foreign key (account_id, workspace_id) references public.portal_accounts (id, workspace_id) on delete cascade
);
create index portal_links_access_idx on public.portal_links (access_id, workspace_id);
create index portal_links_account_idx on public.portal_links (account_id, workspace_id) where account_id is not null;
create index portal_links_workspace_idx on public.portal_links (workspace_id);
create index portal_links_made_by_idx on public.portal_links (made_by);

create table public.portal_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  account_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  ip text check (ip is null or length(ip) <= 64),
  user_agent text check (user_agent is null or length(user_agent) <= 500),
  foreign key (account_id, workspace_id) references public.portal_accounts (id, workspace_id) on delete cascade
);
create index portal_sessions_account_idx on public.portal_sessions (account_id, workspace_id);
create index portal_sessions_workspace_idx on public.portal_sessions (workspace_id);

alter table public.portal_accounts enable row level security;
alter table public.portal_access enable row level security;
alter table public.portal_links enable row level security;
alter table public.portal_sessions enable row level security;
revoke all on public.portal_accounts, public.portal_access, public.portal_links, public.portal_sessions from anon, authenticated;

-- ───────────────────────────── what an account shows ─────────────────────────────
-- One of the firm's own people. They sign in to Spector itself and never here, so a wall that stops them there can't be
-- walked around with an account they had as a client.
create or replace function private.portal_is_member(p_workspace uuid, p_email text)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks whose address it is' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.workspace_members m join public.profiles p on p.id = m.user_id
    where m.workspace_id = p_workspace and lower(p.email) = p_email
  );
end;
$$;
revoke all on function private.portal_is_member(uuid, text) from public, anon;
grant execute on function private.portal_is_member(uuid, text) to authenticated, service_role;

-- Whether an account has anything to sign in for: a client that's still there, and an address that isn't a member's.
create or replace function private.portal_account_live(p_account uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what a client''s account has' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.portal_accounts x
    join public.portal_access a on a.account_id = x.id
    join public.clients c on c.id = a.client_id and c.deleted_at is null
    where x.id = p_account and not private.portal_is_member(x.workspace_id, x.email)
  );
end;
$$;
revoke all on function private.portal_account_live(uuid) from public, anon;
grant execute on function private.portal_account_live(uuid) to authenticated, service_role;

-- Whether an account shows what's on a client (p_matter null) or on one of its matters: someone whose link they used with
-- it, for that client, can read it now. Anything another module puts in the portal asks this first. Only the database's
-- own functions call it.
create or replace function private.portal_shows(p_account uuid, p_client uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what a client''s account shows' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.portal_links l
    join public.portal_access a on a.id = l.access_id and a.account_id = l.account_id
    join public.clients c on c.id = a.client_id and c.deleted_at is null
    join public.workspace_members w on w.workspace_id = l.workspace_id and w.user_id = l.made_by
    where l.account_id = p_account and c.id = p_client
      and case when p_matter is not null then exists (
                 select 1 from public.matters m
                 where m.id = p_matter and m.client_id = c.id and m.deleted_at is null and private.agreement_member_reads_matter(w.user_id, m.id))
               -- On the client alone: as private.can_read_client draws it.
               else not exists (select 1 from public.matters m where m.client_id = c.id)
                 or exists (select 1 from public.matters m where m.client_id = c.id and private.agreement_member_reads_matter(w.user_id, m.id)) end
  );
end;
$$;
revoke all on function private.portal_shows(uuid, uuid, uuid) from public, anon;
grant execute on function private.portal_shows(uuid, uuid, uuid) to authenticated, service_role;

-- The account a browser is signed in to at a firm's portal: the session is live, it's that firm's, and the account
-- still has something there. A row of nulls otherwise.
create or replace function private.portal_session(p_address text, p_session text)
returns public.portal_accounts language plpgsql stable security invoker set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database reads a portal session' using errcode = 'insufficient_privilege';
  end if;
  if p_session is null or p_session !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select x.* into acc
  from public.portal_sessions s
  join public.portal_accounts x on x.id = s.account_id
  where s.token_hash = private.agreement_token_hash(p_session) and s.ended_at is null and s.expires_at > now()
    and x.workspace_id = private.intake_firm(p_address) and private.portal_account_live(x.id);
  return acc;
end;
$$;
revoke all on function private.portal_session(text, text) from public, anon;
grant execute on function private.portal_session(text, text) to authenticated, service_role;

-- A signed-in browser, for twelve hours. Returns its key, which is kept only as a hash.
create or replace function private.portal_start_session(p_account uuid, p_ip text, p_user_agent text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  token text := private.agreement_new_token();
  until timestamptz := now() + interval '12 hours';
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database signs a client in' using errcode = 'insufficient_privilege';
  end if;
  -- What's kept of this address's old ones goes after ninety days, whichever password they were for.
  delete from public.portal_sessions s using public.portal_accounts x, public.portal_accounts mine
  where mine.id = p_account and x.workspace_id = mine.workspace_id and x.email = mine.email and s.account_id = x.id
    and s.expires_at < now() - interval '90 days';
  insert into public.portal_sessions (workspace_id, account_id, token_hash, expires_at, ip, user_agent)
  select a.workspace_id, a.id, private.agreement_token_hash(token), until, left(p_ip, 64), left(p_user_agent, 500)
  from public.portal_accounts a where a.id = p_account;
  return jsonb_build_object('session', token, 'expires_at', until);
end;
$$;
revoke all on function private.portal_start_session(uuid, text, text) from public, anon;
grant execute on function private.portal_start_session(uuid, text, text) to authenticated, service_role;

-- ───────────────────────────── what a lawyer does ─────────────────────────────
-- A client a lawyer may give people the portal for: one they can see, not deleted.
create or replace function private.portal_client_for_lawyer(p_client uuid)
returns public.clients language plpgsql security invoker set search_path = '' as $$
declare
  c public.clients;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database runs this' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.clients x where x.id = p_client and x.deleted_at is null;
  if c.id is null or not private.can_see_linked(c.workspace_id, c.id, null) then
    raise exception 'That client isn''t there any more.' using errcode = 'P0002', hint = 'portal_client_not_found';
  end if;
  if not private.agreement_can_send(c.workspace_id) then
    raise exception 'Only a lawyer can give a client a sign-in.' using errcode = '42501', hint = 'portal_not_lawyer';
  end if;
  return c;
end;
$$;
revoke all on function private.portal_client_for_lawyer(uuid) from public, anon;
grant execute on function private.portal_client_for_lawyer(uuid) to authenticated, service_role;

-- A new link for someone's access, in place of any still open: good for seven days, once. The access is held already:
-- everything here takes a client, then who has the portal for it in one order, then their links, then an account.
create or replace function private.portal_make_link(p_access uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  a public.portal_access;
  addr text;
  token text := private.agreement_new_token();
  until timestamptz := now() + interval '7 days';
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database makes a portal link' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.portal_access x where x.id = p_access;
  if private.portal_is_member(a.workspace_id, a.email) then
    raise exception 'That''s someone at the firm. They sign in to Spector itself.' using errcode = '23514', hint = 'portal_member';
  end if;
  select k.portal_address into addr from public.brand_kits k where k.workspace_id = a.workspace_id and k.stage = 'published';
  if addr is null then
    raise exception 'Publish your firm''s brand first: it gives the portal its address.' using errcode = '23514', hint = 'portal_no_address';
  end if;
  delete from public.portal_links l where l.access_id = a.id and l.used_at is null;
  insert into public.portal_links (workspace_id, access_id, address, token_hash, made_by, expires_at)
  values (a.workspace_id, a.id, addr, private.agreement_token_hash(token), auth.uid(), until);
  return jsonb_build_object('access', a.id, 'address', addr, 'token', token, 'expires_at', until);
end;
$$;
revoke all on function private.portal_make_link(uuid) from public, anon;
grant execute on function private.portal_make_link(uuid) to authenticated, service_role;

-- Give someone at a client a sign-in, and the link to pass on. Asked again for the same person, a new link.
create or replace function public.portal_invite(p_client uuid, p_name text, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  who text := btrim(coalesce(p_name, ''));
  mail text := lower(btrim(coalesce(p_email, '')));
  acs uuid;
begin
  -- Held first: a new row holds its client, which a merge may have by then, waiting for that row.
  perform 1 from public.clients x where x.id = p_client for key share;
  c := private.portal_client_for_lawyer(p_client);
  if length(who) not between 1 and 200 then
    raise exception 'Give their name.' using errcode = '23514', hint = 'portal_name';
  end if;
  if length(mail) > 320 or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Check the email address.' using errcode = '23514', hint = 'portal_email';
  end if;
  insert into public.portal_access (workspace_id, client_id, email, name, granted_by)
  values (c.workspace_id, c.id, mail, who, auth.uid())
  on conflict (client_id, email) where revoked_at is null do update set name = excluded.name
  returning id into acs;
  return private.portal_make_link(acs);
end;
$$;
revoke all on function public.portal_invite(uuid, text, text) from public, anon;
grant execute on function public.portal_invite(uuid, text, text) to authenticated, service_role;

create or replace function public.portal_new_link(p_access uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.portal_access;
begin
  select * into a from public.portal_access x where x.id = p_access and x.revoked_at is null for update;
  -- Someone who can't see the client is told what someone asking about nobody is.
  perform private.portal_client_for_lawyer(a.client_id);
  return private.portal_make_link(a.id);
end;
$$;
revoke all on function public.portal_new_link(uuid) from public, anon;
grant execute on function public.portal_new_link(uuid) to authenticated, service_role;

-- Turn it off for one client, at once. An account it was the last of signs nobody in, so being given access again starts
-- from a new link and a new password.
create or replace function public.portal_turn_off(p_access uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.portal_access;
begin
  select * into a from public.portal_access x where x.id = p_access and x.revoked_at is null for update;
  perform private.portal_client_for_lawyer(a.client_id);
  delete from public.portal_links l where l.access_id = a.id and l.used_at is null;
  update public.portal_access set revoked_at = now(), revoked_by = auth.uid(), account_id = null where id = a.id;
end;
$$;
revoke all on function public.portal_turn_off(uuid) from public, anon;
grant execute on function public.portal_turn_off(uuid) to authenticated, service_role;

-- Whether a link still opens at a firm's portal. One that's used, too old, closed by five wrong addresses, made for an
-- address the portal has left, for an access since turned off, made by someone no longer at the firm, or for someone who
-- has joined it, doesn't, any more than one that never was.
create or replace function private.portal_link_open(l public.portal_links, p_address text)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens a portal link' using errcode = 'insufficient_privilege';
  end if;
  return coalesce(l.id is not null and l.used_at is null and l.expires_at > now() and l.failures < 5
    and l.address = lower(btrim(p_address)) and l.workspace_id = private.intake_firm(p_address)
    and exists (select 1 from public.workspace_members m where m.workspace_id = l.workspace_id and m.user_id = l.made_by)
    and exists (select 1 from public.portal_access a join public.clients c on c.id = a.client_id and c.deleted_at is null
                where a.id = l.access_id and a.revoked_at is null and not private.portal_is_member(a.workspace_id, a.email)), false);
end;
$$;
revoke all on function private.portal_link_open(public.portal_links, text) from public, anon;
grant execute on function private.portal_link_open(public.portal_links, text) to authenticated, service_role;

-- Who has the portal for a client, for anyone at the firm who can see it. `joined`: they've used a link for this client.
-- `sees`: something new on it, or on p_matter, would show to them. `stopped`: nothing here shows to them, because whoever
-- gave it to them has left the firm, or can't see the client any more. `hidden`: matters the reader can read whose
-- agreements or updates don't show, for the same reason. A new link from someone who can see them brings both back.
-- `member`: they've joined the firm since. Nothing here comes from another client's link.
create or replace function public.portal_people(p_client uuid, p_matter uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.clients;
  addr text;
begin
  select * into c from public.clients x where x.id = p_client;
  if c.id is null or not private.can_see_linked(c.workspace_id, c.id, null)
     or (p_matter is not null and not exists (
       select 1 from public.matters m where m.id = p_matter and m.client_id = c.id and private.can_read_matter(m.id))) then
    return '[]'::jsonb;
  end if;
  select k.portal_address into addr from public.brand_kits k where k.workspace_id = c.workspace_id and k.stage = 'published';
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'name', a.name, 'email', a.email, 'granted_at', a.granted_at, 'seen_at', a.seen_at,
      'link_expires_at', (select max(l.expires_at) from public.portal_links l where l.access_id = a.id and private.portal_link_open(l, addr)),
      'joined', a.account_id is not null,
      'member', p.member,
      'sees', who.here and private.portal_shows(a.account_id, c.id, p_matter),
      'stopped', case when not who.here or private.portal_shows(a.account_id, c.id, null) then null
                      when exists (select 1 from public.portal_links l join public.workspace_members w on w.workspace_id = l.workspace_id and w.user_id = l.made_by
                                   where l.access_id = a.id and l.account_id = a.account_id) then 'closed'
                      else 'left' end,
      'hidden', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by m.name), '[]')
                 from public.matters m
                 where who.here and m.client_id = c.id and m.deleted_at is null and m.access <> 'open'
                   and private.can_read_matter(m.id) and not private.portal_shows(a.account_id, c.id, m.id)
                   and (exists (select 1 from public.client_updates u
                                where u.matter_id = m.id and u.channel = 'portal' and u.status in ('sent', 'delivered') and u.deleted_at is null)
                        or exists (select 1 from public.agreements ag join public.agreement_recipients r on r.agreement_id = ag.id
                                   where ag.matter_id = m.id and ag.deleted_at is null and lower(r.email) = a.email
                                     and (r.token_hash is not null or r.copy_token_hash is not null))))
    ) order by a.name, a.id), '[]')
    from public.portal_access a
    cross join lateral (select private.portal_is_member(a.workspace_id, a.email) as member) p
    cross join lateral (select a.account_id is not null and c.deleted_at is null and not p.member as here) who
    where a.client_id = c.id and a.revoked_at is null
  );
end;
$$;
revoke all on function public.portal_people(uuid, uuid) from public, anon;
grant execute on function public.portal_people(uuid, uuid) to authenticated, service_role;

-- ───────────────────────────── the firm's pages ─────────────────────────────
-- The firm whose portal is at an address: its name and published brand, as its intake form has them, with the logo it
-- keeps for its own colour, and its clock. Null when no firm has published that address.
create or replace function public.portal_firm(p_address text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.agreement_server_only();
  return (
    select public.intake_form(p_address) || jsonb_build_object(
      'time_zone', w.timezone,
      'logo_on_brand', (select 'data:' || a.content_type || ';base64,' || translate(encode(a.bytes, 'base64'), E'\n', '')
                        from public.brand_assets a where a.id = k.logo_dark and a.workspace_id = w.id))
    from public.brand_kits k join public.workspaces w on w.id = k.workspace_id
    where k.workspace_id = private.intake_firm(p_address) and k.stage = 'published'
  );
end;
$$;
revoke all on function public.portal_firm(text) from public, anon;
grant execute on function public.portal_firm(text) to authenticated, service_role;

-- ───────────────────────────── signing in ─────────────────────────────
-- What a link's page can offer before anything is asked: null (it doesn't open), 'open' (type the address, choose a
-- password), or, in a browser signed in as the person it was made for, 'yours' (add it) or 'password' (choose a new
-- password to add it: someone else at the firm could know the one they have). Only they are told whose it is.
create or replace function public.portal_link_state(p_address text, p_token text, p_session text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.portal_links;
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into l from public.portal_links x where x.token_hash = private.agreement_token_hash(p_token);
  if not private.portal_link_open(l, p_address) then
    return null;
  end if;
  acc := private.portal_session(p_address, p_session);
  if acc.id is null or acc.email is distinct from (select a.email from public.portal_access a where a.id = l.access_id) then
    return jsonb_build_object('offer', 'open');
  end if;
  return jsonb_build_object('email', acc.email, 'offer', case when coalesce(acc.known_to, l.made_by) = l.made_by then 'yours' else 'password' end);
end;
$$;
revoke all on function public.portal_link_state(text, text, text) from public, anon;
grant execute on function public.portal_link_state(text, text, text) to authenticated, service_role;

-- A link that opens, held with the access it's for until this is done, so nobody replaces it or turns that off in
-- between. A row of nulls when it doesn't open.
create or replace function private.portal_hold_link(p_address text, p_token text)
returns public.portal_links language plpgsql security invoker set search_path = '' as $$
declare
  l public.portal_links;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens a portal link' using errcode = 'insufficient_privilege';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  perform 1 from public.portal_access a join public.portal_links x on x.access_id = a.id
  where x.token_hash = private.agreement_token_hash(p_token) for update of a;
  select * into l from public.portal_links x where x.token_hash = private.agreement_token_hash(p_token) for update;
  if not private.portal_link_open(l, p_address) then
    return null;
  end if;
  return l;
end;
$$;
revoke all on function private.portal_hold_link(text, text) from public, anon;
grant execute on function private.portal_hold_link(text, text) to authenticated, service_role;

-- What the server asks before it takes a password with a link: every password this address has had here, which only the
-- server compares. One of them that's typed again is no new password: `kept` says it still signs in and takes this link
-- as it is, and otherwise another has to be chosen. Asked with the address typed, or by someone signed in. An answer
-- rather than an error, so a wrong address is counted.
create or replace function public.portal_link_passwords(p_address text, p_token text, p_email text, p_session text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l public.portal_links;
  mail text;
begin
  perform private.agreement_server_only();
  l := private.portal_hold_link(p_address, p_token);
  if l.id is null then
    return jsonb_build_object('error', 'link');
  end if;
  select a.email into mail from public.portal_access a where a.id = l.access_id;
  if p_session is not null then
    if (private.portal_session(p_address, p_session)).email is distinct from mail then
      return jsonb_build_object('error', 'link');
    end if;
  elsif lower(btrim(coalesce(p_email, ''))) <> mail then
    update public.portal_links set failures = failures + 1 where id = l.id returning * into l;
    return jsonb_build_object('error', case when l.failures < 5 then 'email' else 'link' end);
  end if;
  return jsonb_build_object('email', mail, 'passwords', (
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'hash', x.password_hash,
             'kept', coalesce(x.known_to, l.made_by) = l.made_by and private.portal_account_live(x.id)) order by x.created_at desc), '[]')
    from public.portal_accounts x where x.workspace_id = l.workspace_id and x.email = mail));
end;
$$;
revoke all on function public.portal_link_passwords(text, text, text, text) from public, anon;
grant execute on function public.portal_link_passwords(text, text, text, text) to authenticated, service_role;

-- The first time, or after forgetting: a link, the email address it was made for, and a new password. It opens what the
-- link is for and nothing else: whatever they see with another password stays with that one.
create or replace function public.portal_join(
  p_address text, p_token text, p_email text, p_password_hash text, p_ip text default null, p_user_agent text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l public.portal_links;
  a public.portal_access;
  acc uuid;
begin
  perform private.agreement_server_only();
  l := private.portal_hold_link(p_address, p_token);
  select * into a from public.portal_access x where x.id = l.access_id;
  if a.id is null or a.email is distinct from lower(btrim(coalesce(p_email, ''))) then
    return jsonb_build_object('error', 'link');
  end if;
  insert into public.portal_accounts (workspace_id, email, password_hash, known_to)
  values (a.workspace_id, a.email, p_password_hash, l.made_by) returning id into acc;
  update public.portal_access set account_id = acc where id = a.id;
  update public.portal_links set used_at = now(), account_id = acc where id = l.id;
  return private.portal_start_session(acc, p_ip, p_user_agent);
end;
$$;
revoke all on function public.portal_join(text, text, text, text, text, text) from public, anon;
grant execute on function public.portal_join(text, text, text, text, text, text) to authenticated, service_role;

-- A link opened by someone signed in as the person it was made for: what it's for is added to what their account opens.
-- They keep their password when whoever made the link is the one who could know it, or no one could. Otherwise they
-- choose a new one with it ('password' until they do), and everything their account opened is the new one's, with who
-- gave it to them, so every other browser is signed out. Only the client had both that password and this link, so no one
-- at the firm could know it.
create or replace function public.portal_take_link(
  p_address text, p_session text, p_token text, p_password_hash text default null, p_ip text default null, p_user_agent text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l public.portal_links;
  a public.portal_access;
  acc public.portal_accounts;
  made uuid;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  -- Everything this may change: the clients it opens now, the one the link is for, the link, and the account.
  perform 1 from public.portal_access x
  where x.account_id = acc.id or x.id = (select y.access_id from public.portal_links y where y.token_hash = private.agreement_token_hash(coalesce(p_token, '')))
  order by x.id for update;
  l := private.portal_hold_link(p_address, p_token);
  select * into a from public.portal_access x where x.id = l.access_id;
  perform 1 from public.portal_accounts x where x.id = acc.id for update;
  -- Asked again, now it's held: a new password chosen in between ended this session.
  acc := private.portal_session(p_address, p_session);
  if a.id is null or acc.email is distinct from a.email then
    return jsonb_build_object('error', 'link');
  end if;
  if p_password_hash is null and acc.known_to <> l.made_by then
    return jsonb_build_object('error', 'password');
  end if;
  update public.portal_access set account_id = acc.id where id = a.id;
  update public.portal_links set used_at = now(), account_id = acc.id where id = l.id;
  if p_password_hash is null then
    return jsonb_build_object('added', true);
  end if;
  insert into public.portal_accounts (workspace_id, email, password_hash, known_to)
  values (acc.workspace_id, acc.email, p_password_hash, case when acc.known_to = l.made_by then l.made_by end) returning id into made;
  update public.portal_access set account_id = made where account_id = acc.id;
  update public.portal_links x set account_id = made
  where x.account_id = acc.id and exists (select 1 from public.portal_access y where y.id = x.access_id and y.account_id = made);
  return private.portal_start_session(made, p_ip, p_user_agent);
end;
$$;
revoke all on function public.portal_take_link(text, text, text, text, text, text) from public, anon;
grant execute on function public.portal_take_link(text, text, text, text, text, text) to authenticated, service_role;

-- Every other time: the server checks the password against these, the latest first, then signs in to the account it opens.
-- None: no such address, no password yet, or nothing left to see.
create or replace function public.portal_passwords(p_address text, p_email text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.agreement_server_only();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'hash', x.password_hash) order by x.created_at desc), '[]')
    from public.portal_accounts x
    where x.workspace_id = private.intake_firm(p_address) and x.email = lower(btrim(coalesce(p_email, '')))
      and private.portal_account_live(x.id)
  );
end;
$$;
revoke all on function public.portal_passwords(text, text) from public, anon;
grant execute on function public.portal_passwords(text, text) to authenticated, service_role;

create or replace function public.portal_sign_in(p_address text, p_account uuid, p_ip text default null, p_user_agent text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.agreement_server_only();
  if not exists (select 1 from public.portal_accounts x where x.id = p_account and x.workspace_id = private.intake_firm(p_address))
     or not private.portal_account_live(p_account) then
    return null;
  end if;
  return private.portal_start_session(p_account, p_ip, p_user_agent);
end;
$$;
revoke all on function public.portal_sign_in(text, uuid, text, text) from public, anon;
grant execute on function public.portal_sign_in(text, uuid, text, text) to authenticated, service_role;

create or replace function public.portal_sign_out(p_session text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.agreement_server_only();
  update public.portal_sessions set ended_at = now()
  where token_hash = private.agreement_token_hash(coalesce(p_session, '')) and ended_at is null;
end;
$$;
revoke all on function public.portal_sign_out(text) from public, anon;
grant execute on function public.portal_sign_out(text) to authenticated, service_role;

-- ───────────────────────────── what a client sees ─────────────────────────────
-- The agreements that reached an account's own email address: out for their signature or approval, signed by them and
-- waiting for others, or completed. By recipient, since one agreement can reach an address twice. A draft, one that
-- hasn't got to them in its signing order, and one taken back, declined or run out: none of them.
create or replace function private.portal_agreements(acc public.portal_accounts)
returns table (recipient_id uuid, agreement_id uuid, title text, client_id uuid, state text, role text, sent_at timestamptz,
               expires_at timestamptz, completed_at timestamptz)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database lists a client''s agreements' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, ag.id, ag.title, ag.client_id,
      case when ag.status = 'completed' then 'completed' when r.status in ('sent', 'viewed') then 'theirs' else 'others' end,
      r.role, ag.sent_at, ag.expires_at, ag.completed_at
    from public.agreement_recipients r
    join public.agreements ag on ag.id = r.agreement_id and ag.deleted_at is null
    where ag.workspace_id = acc.workspace_id and lower(r.email) = acc.email
      and ag.client_id in (select a.client_id from public.portal_access a where a.account_id = acc.id)
      and case when ag.status = 'completed' then r.token_hash is not null or r.copy_token_hash is not null
               when ag.status in ('sent', 'viewed') then r.token_hash is not null and r.status in ('sent', 'viewed', 'signed', 'approved')
                 and (ag.expires_at is null or ag.expires_at > now())
               else false end
      and private.portal_shows(acc.id, ag.client_id, ag.matter_id);
end;
$$;
revoke all on function private.portal_agreements(public.portal_accounts) from public, anon;
grant execute on function private.portal_agreements(public.portal_accounts) to authenticated, service_role;

-- What the firm told the client through the portal: sent, never a draft, one held for review, or one sent another way.
create or replace function private.portal_updates(acc public.portal_accounts)
returns setof public.client_updates language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database lists a client''s updates' using errcode = 'insufficient_privilege';
  end if;
  return query
    select u.* from public.client_updates u
    where u.workspace_id = acc.workspace_id and u.channel = 'portal' and u.status in ('sent', 'delivered') and u.deleted_at is null
      and u.client_id in (select a.client_id from public.portal_access a where a.account_id = acc.id)
      and private.portal_shows(acc.id, u.client_id, u.matter_id);
end;
$$;
revoke all on function private.portal_updates(public.portal_accounts) from public, anon;
grant execute on function private.portal_updates(public.portal_accounts) to authenticated, service_role;

-- The portal's first page, or null when nobody is signed in. A client their account doesn't show isn't named, and a
-- matter is named only once the firm has written to the client about it here. No clients at all: they need a new link.
create or replace function public.portal_home(p_address text, p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'email', acc.email,
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'as', a.name) order by c.name, c.id), '[]')
                from public.portal_access a join public.clients c on c.id = a.client_id and c.deleted_at is null
                where a.account_id = acc.id and private.portal_shows(acc.id, c.id, null)),
    'agreements', (select coalesce(jsonb_agg(jsonb_build_object('id', g.recipient_id, 'title', g.title, 'client_id', g.client_id, 'state', g.state,
                      'role', g.role, 'sent_at', g.sent_at, 'expires_at', g.expires_at, 'completed_at', g.completed_at)
                      order by coalesce(g.completed_at, g.sent_at) desc, g.recipient_id), '[]')
                   from private.portal_agreements(acc) g),
    'updates', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'body', u.body, 'sent_at', u.sent_at, 'client_id', u.client_id,
                      'matter', case when m.id is not null then jsonb_build_object('id', m.id, 'name', m.name) end,
                      'seen', u.status = 'delivered') order by u.sent_at desc, u.id), '[]')
                from private.portal_updates(acc) u left join public.matters m on m.id = u.matter_id)
  );
end;
$$;
revoke all on function public.portal_home(text, text) from public, anon;
grant execute on function public.portal_home(text, text) to authenticated, service_role;

-- The way to one of their agreements: their own link from the firm's Outbox, while it's still theirs. An access code on
-- it is still asked for. Null when it isn't theirs, or nobody is signed in.
create or replace function public.portal_agreement(p_address text, p_session text, p_recipient uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  return (
    select o.link_path from private.portal_agreements(acc) g
    join public.agreement_recipients r on r.id = g.recipient_id
    join public.agreement_outbox o on o.recipient_id = r.id and o.link_path is not null
      and private.agreement_token_hash(right(o.link_path, 64)) in (r.token_hash, r.copy_token_hash)
    where g.recipient_id = p_recipient
    order by o.created_at desc limit 1
  );
end;
$$;
revoke all on function public.portal_agreement(text, text, uuid) from public, anon;
grant execute on function public.portal_agreement(text, text, uuid) to authenticated, service_role;

-- The way back to the firm's portal from one of its signing links, or a link to a signed copy, for someone who came to
-- it from there. Null when the firm has no portal, or it isn't one of those links.
create or replace function public.portal_of_link(p_token text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  hash text;
begin
  perform private.agreement_server_only();
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  hash := private.agreement_token_hash(p_token);
  return (
    select k.portal_address from public.agreement_recipients r
    join public.brand_kits k on k.workspace_id = r.workspace_id and k.stage = 'published'
    where r.token_hash = hash or r.copy_token_hash = hash
    limit 1
  );
end;
$$;
revoke all on function public.portal_of_link(text) from public, anon;
grant execute on function public.portal_of_link(text) to authenticated, service_role;

-- What they had on screen: those updates reached the client, which the firm sees as delivered, and each client's part
-- was looked at. Called by the page once it shows, never by reading it.
create or replace function public.portal_seen(p_address text, p_session text, p_updates uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return;
  end if;
  -- In a merge's order: who has the portal, then what they were told.
  perform 1 from public.portal_access a where a.account_id = acc.id order by a.id for update;
  update public.portal_access a set seen_at = now()
  where a.account_id = acc.id and private.portal_shows(acc.id, a.client_id, null);
  update public.client_updates u set status = 'delivered'
  where u.id = any (p_updates) and u.status = 'sent' and u.id in (select x.id from private.portal_updates(acc) x);
end;
$$;
revoke all on function public.portal_seen(text, text, uuid[]) from public, anon;
grant execute on function public.portal_seen(text, text, uuid[]) to authenticated, service_role;

-- ───────────────────────────── the firm's audit log ─────────────────────────────
-- Who was given the portal, each link made, a password set with one, and access turned off, behind the client's wall.
-- Never an email address's other clients, and never a link.
create or replace function private.audit_portal()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a public.portal_access;
begin
  if tg_table_name = 'portal_access' then
    a := new;
  else
    select * into a from public.portal_access x where x.id = new.access_id;
  end if;
  perform private.audit(a.workspace_id,
    case tg_argv[0] when 'given' then 'portal.given' when 'off' then 'portal.turned_off' when 'link' then 'portal.link_made' else 'portal.joined' end,
    format(case tg_argv[0]
      when 'given' then 'Gave %s a sign-in to the client portal'
      when 'off' then 'Turned off %s''s sign-in to the client portal'
      when 'link' then 'Made %s a link to the client portal'
      else '%s used their link to the client portal' end, a.name),
    'client', a.client_id::text, jsonb_build_object('access', a.id), p_client => a.client_id);
  return null;
end;
$$;
revoke all on function private.audit_portal() from public, anon, authenticated;
create trigger portal_access_audit_given after insert on public.portal_access
  for each row execute function private.audit_portal('given');
create trigger portal_access_audit_off after update of revoked_at on public.portal_access
  for each row when (old.revoked_at is null and new.revoked_at is not null) execute function private.audit_portal('off');
create trigger portal_links_audit_made after insert on public.portal_links
  for each row execute function private.audit_portal('link');
create trigger portal_links_audit_used after update of used_at on public.portal_links
  for each row when (old.used_at is null and new.used_at is not null) execute function private.audit_portal('joined');

-- ───────────────────────────── a client merge ─────────────────────────────
-- Who had the portal for the merged client has it for the kept one. Someone with both keeps the one they use: the one
-- they've used a link for, and of two, where they were last. The links they used on the other go with it, and count when
-- it was with the same password.
create or replace function private.portal_follows_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  two record;
begin
  -- All of them first, and in one order, so a link used meanwhile is either counted here or waits.
  perform 1 from public.portal_access a where a.client_id in (new.merged_id, new.kept_id) and a.revoked_at is null order by a.id for update;
  for two in
    select case when o.merged then k.id else m.id end as spare, case when o.merged then m.id else k.id end as stays
    from public.portal_access m
    join public.portal_access k on k.client_id = new.kept_id and k.email = m.email and k.revoked_at is null
    cross join lateral (select (m.account_id is not null, coalesce(m.seen_at, '-infinity')) > (k.account_id is not null, coalesce(k.seen_at, '-infinity')) as merged) o
    where m.client_id = new.merged_id and m.revoked_at is null
  loop
    update public.portal_links l set access_id = two.stays where l.access_id = two.spare and l.used_at is not null;
    delete from public.portal_access a where a.id = two.spare;
  end loop;
  update public.portal_access set client_id = new.kept_id where client_id = new.merged_id and workspace_id = new.workspace_id;
  return null;
end;
$$;
revoke all on function private.portal_follows_merge() from public, anon, authenticated;
-- By name, the first of what follows a merge: everything takes who has the portal before what they were told.
create trigger record_merges_move_access after insert on public.record_merges
  for each row when (new.object = 'client') execute function private.portal_follows_merge();

-- What the firm told a client goes with it, as its agreements do (20261224012460): one on a matter follows the matter's
-- client, one on the client alone goes to the kept client. Sent ones too: nothing in them changes.
create or replace function private.check_update_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'held', 'sent') then
      raise exception 'An update starts as a draft, held for review, or sent.' using errcode = '23514';
    end if;
    new.approved_by := null;
    new.approved_at := null;
    new.delivered_at := null;
    new.failed_reason := null;
    new.sent_at := case when new.status = 'sent' then least(coalesce(new.sent_at, now()), now()) end;
    return new;
  end if;

  if old.status not in ('draft', 'held')
     and (new.body is distinct from old.body or new.channel is distinct from old.channel
          or new.matter_id is distinct from old.matter_id
          -- On a matter it's always that matter's client (client_from_matter); on the client alone it moves only as a
          -- merge moves the client.
          or (new.client_id is distinct from old.client_id and new.matter_id is null and not exists (
                select 1 from public.record_merges r
                where r.object = 'client' and r.merged_id = old.client_id and r.kept_id = new.client_id))) then
    raise exception 'A sent update can''t be changed.' using errcode = '23514';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status in ('held', 'sent'))
      or (old.status = 'held' and new.status in ('draft', 'sent'))
      or (old.status = 'sent' and new.status in ('delivered', 'failed'))
      or (old.status = 'failed' and new.status = 'sent')
    ) then
      raise exception 'An update can''t go from % to %.', old.status, new.status using errcode = '23514';
    end if;
    if old.status = 'held' and new.status = 'sent' then
      if not private.can_review_in_firm(old.workspace_id) then
        raise exception 'Only an attorney can approve a held update.' using errcode = '42501';
      end if;
      new.approved_by := me;
      new.approved_at := now();
    elsif new.status <> 'sent' then
      new.approved_by := old.approved_by;
      new.approved_at := old.approved_at;
    end if;
    if new.status = 'sent' then
      new.sent_at := now();
      new.failed_reason := null;
      new.delivered_at := null;
    elsif new.status = 'delivered' then
      -- A delivery confirmed later may be dated when it happened, never before it was sent or in the future.
      new.delivered_at := least(greatest(coalesce(new.delivered_at, now()), old.sent_at), now());
      new.sent_at := old.sent_at;
    elsif new.status = 'failed' then
      new.sent_at := old.sent_at;
      new.delivered_at := null;
    else
      new.sent_at := null;
    end if;
  else
    -- No status change: the dates and approval stay as the moves set them.
    new.sent_at := old.sent_at;
    new.delivered_at := old.delivered_at;
    new.failed_reason := old.failed_reason;
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.client_updates_follow_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'matters' then
    update public.client_updates set client_id = new.client_id where matter_id = new.id and client_id is distinct from new.client_id;
  else
    update public.client_updates set client_id = new.kept_id
    where client_id = new.merged_id and matter_id is null and workspace_id = new.workspace_id;
  end if;
  return null;
end;
$$;
revoke all on function private.client_updates_follow_client() from public, anon, authenticated;
create trigger matters_move_client_updates after update of client_id on public.matters
  for each row when (old.client_id is distinct from new.client_id)
  execute function private.client_updates_follow_client();
create trigger record_merges_move_client_updates after insert on public.record_merges
  for each row when (new.object = 'client')
  execute function private.client_updates_follow_client();

-- The ones already merged.
update public.client_updates u set client_id = m.client_id
from public.matters m where m.id = u.matter_id and u.client_id is distinct from m.client_id;
do $$
begin
  -- As 20261224012460 does for agreements: each pass follows one merge, and only the one that deleted the client.
  for pass in 1..10 loop
    update public.client_updates u set client_id = r.kept_id
    from public.clients c
    join public.record_merges r on r.object = 'client' and r.merged_id = c.id and r.merged_at = c.deleted_at
    where c.id = u.client_id and u.matter_id is null;
    exit when not found;
  end loop;
end;
$$;
