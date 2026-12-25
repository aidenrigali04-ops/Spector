-- Client portal, slice 4: one missing item. No AI. Nothing is emailed: whoever asks passes a link on.
--
-- 1. A request asks one person at a client for one thing on one matter: a document, or an answer. It's always for a part
--    of something the matter is waiting for (waiting_item_parts), so the matter's own list says where it stands.
-- 2. They open it signed in to the firm's portal, and nowhere else. The link to it holds no key, so one that's passed
--    on opens a sign-in page. It's open until a day the firm picks: after that it says nothing of what was asked.
-- 3. They send files or an answer, say they don't have it, or ask for help. What they send waits for an attorney, who
--    accepts it or sends it back with a reason they read. Only accepting files it in the matter's Records.
-- 4. The server checks each file as it arrives. What it found is said to them before they send, and to the firm: nothing
--    is turned away for it, and nothing is filed without a person.

-- ───────────────────────────── a part received from the client ─────────────────────────────
-- M1's rule (20261224005510) has a member behind every receipt. One that came through the portal has the request instead.
alter table public.waiting_item_parts add column received_through uuid;
do $$
declare
  c record;
  n integer := 0;
begin
  for c in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.waiting_item_parts'::regclass and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%received_at IS NULL) = (received_by IS NULL)%'
  loop
    execute format('alter table public.waiting_item_parts drop constraint %I', c.conname);
    n := n + 1;
  end loop;
  if n <> 1 then
    raise exception 'expected one check on who received a part, found %', n;
  end if;
end $$;
alter table public.waiting_item_parts
  add constraint waiting_item_parts_received_from
  check ((received_at is null) = (received_by is null and received_through is null) and (received_by is null or received_through is null));

-- ───────────────────────────── the tables ─────────────────────────────
create table public.portal_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  -- No cascade: a part isn't deleted from under what a client sent for it.
  part_id uuid not null references public.waiting_item_parts (id),
  access_id uuid not null,
  wants text not null check (wants in ('file', 'answer')),
  what text not null check (length(btrim(what)) between 1 and 200),
  -- What a good one looks like, in the firm's words.
  example text check (example is null or length(btrim(example)) between 1 and 600),
  -- The exact dates it should cover, both or neither.
  from_on date,
  to_on date,
  asked_by uuid references auth.users (id) on delete set null,
  asked_at timestamptz not null default now(),
  open_until timestamptz not null,
  -- theirs: the client's turn. sent, none (they don't have it), help: the firm's. accepted and closed: done.
  state text not null default 'theirs' check (state in ('theirs', 'sent', 'none', 'help', 'accepted', 'closed')),
  opened_at timestamptz,
  done_at timestamptz,
  check ((from_on is null) = (to_on is null)),
  check (from_on <= to_on),
  check (wants = 'file' or from_on is null),
  check ((state in ('accepted', 'closed')) = (done_at is not null)),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (access_id, workspace_id) references public.portal_access (id, workspace_id) on delete cascade
);
create unique index portal_requests_one_open on public.portal_requests (part_id) where state not in ('accepted', 'closed');
create index portal_requests_part_idx on public.portal_requests (part_id);
create index portal_requests_workspace_idx on public.portal_requests (workspace_id);
create index portal_requests_matter_idx on public.portal_requests (matter_id, workspace_id);
create index portal_requests_access_idx on public.portal_requests (access_id, workspace_id);
create index portal_requests_asked_by_idx on public.portal_requests (asked_by);

alter table public.waiting_item_parts
  add constraint waiting_item_parts_received_through foreign key (received_through) references public.portal_requests (id);
create index waiting_item_parts_received_through_idx on public.waiting_item_parts (received_through) where received_through is not null;

-- What each side said, in order. The client's: files, answer, none, help. The firm's: reply, sent_back, accepted.
create table public.portal_request_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  request_id uuid not null,
  kind text not null check (kind in ('files', 'answer', 'none', 'help', 'reply', 'sent_back', 'accepted')),
  body text check (body is null or length(btrim(body)) between 1 and 4000),
  by_member uuid references auth.users (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  check (kind not in ('answer', 'help', 'reply', 'sent_back') or body is not null),
  foreign key (request_id, workspace_id) references public.portal_requests (id, workspace_id) on delete cascade
);
create index portal_request_notes_request_idx on public.portal_request_notes (request_id, workspace_id);
create index portal_request_notes_workspace_idx on public.portal_request_notes (workspace_id);
create index portal_request_notes_by_idx on public.portal_request_notes (by_member);

-- A file a client put in, kept where the matter's records are. Its id is the record's once it's filed, so its file never
-- moves. The firm sees it once it's sent.
create table public.portal_uploads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  request_id uuid not null,
  matter_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint not null check (bytes between 1 and 104857600),
  -- waiting: its file isn't here, or hasn't been looked at. ready: it can be sent. One that doesn't open is taken out.
  state text not null default 'waiting' check (state in ('waiting', 'ready')),
  -- Null for one that couldn't be looked at.
  page_count integer check (page_count between 1 and 3000),
  -- What to look at: pages that can't be read, dates that aren't the ones asked for.
  checks jsonb not null default '[]'::jsonb check (jsonb_typeof(checks) = 'array' and length(checks::text) <= 4000),
  -- Asked of them when its dates couldn't be read, or aren't the ones asked for.
  covers text check (covers in ('all', 'part')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  removed_at timestamptz,
  record_id uuid references public.evidence_files (id) on delete set null,
  check (page_count is null or state = 'ready'),
  check (sent_at is null or state = 'ready'),
  foreign key (request_id, workspace_id) references public.portal_requests (id, workspace_id) on delete cascade
);
create unique index portal_uploads_one_copy on public.portal_uploads (request_id, sha256) where removed_at is null;
create index portal_uploads_request_idx on public.portal_uploads (request_id, workspace_id);
create index portal_uploads_workspace_idx on public.portal_uploads (workspace_id);
create index portal_uploads_matter_idx on public.portal_uploads (matter_id);
create index portal_uploads_record_idx on public.portal_uploads (record_id) where record_id is not null;

-- Read behind the matter's wall; written only by the functions here.
alter table public.portal_requests enable row level security;
alter table public.portal_request_notes enable row level security;
alter table public.portal_uploads enable row level security;
revoke all on public.portal_requests, public.portal_request_notes, public.portal_uploads from anon;
revoke insert, update, delete, truncate on public.portal_requests, public.portal_request_notes, public.portal_uploads from authenticated;
create policy portal_requests_select on public.portal_requests for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy portal_request_notes_select on public.portal_request_notes for select to authenticated
  using (exists (select 1 from public.portal_requests r where r.id = request_id));
create policy portal_uploads_select on public.portal_uploads for select to authenticated
  using (sent_at is not null and (select private.can_read_matter(matter_id)));

-- ───────────────────────────── what the firm does ─────────────────────────────
-- Who's asked, as they have the portal for that client now: turned off and given it again, it's another access. Null once
-- they don't have it.
create or replace function private.portal_access_now(p_access uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select live.id from public.portal_access a
  join public.portal_access live on live.client_id = a.client_id and live.email = a.email and live.revoked_at is null
  where a.id = p_access;
$$;
revoke all on function private.portal_access_now(uuid) from public, anon;
grant execute on function private.portal_access_now(uuid) to authenticated, service_role;

-- One request, for someone who can open its matter; held until they're done with it. The part first, then the request:
-- reviewing a part takes them in that order too.
create or replace function private.portal_request_for_member(p_request uuid)
returns public.portal_requests language plpgsql security invoker set search_path = '' as $$
declare
  r public.portal_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database runs this' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.portal_requests x where x.id = p_request;
  if r.id is null or not private.can_read_matter(r.matter_id) then
    raise exception 'That isn''t there any more. Refresh the page.' using errcode = 'P0002', hint = 'portal_request_gone';
  end if;
  perform 1 from public.waiting_item_parts p where p.id = r.part_id for update;
  select * into r from public.portal_requests x where x.id = p_request for update;
  if r.state in ('accepted', 'closed') then
    raise exception 'That request is already done. Refresh the page.' using errcode = '23514', hint = 'portal_request_done';
  end if;
  return r;
end;
$$;
revoke all on function private.portal_request_for_member(uuid) from public, anon;
grant execute on function private.portal_request_for_member(uuid) to authenticated, service_role;

-- The end of a day the firm picked, on its clock: from tomorrow to ninety days off.
create or replace function private.portal_until(p_workspace uuid, p_day date)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  tz text;
  today date;
begin
  select w.timezone into tz from public.workspaces w where w.id = p_workspace;
  today := (now() at time zone tz)::date;
  if p_day is null or p_day <= today or p_day > today + 90 then
    raise exception 'Pick a day from tomorrow to 90 days from now.' using errcode = '23514', hint = 'portal_request_until';
  end if;
  return (p_day + 1)::timestamp at time zone tz;
end;
$$;
revoke all on function private.portal_until(uuid, date) from public, anon;
grant execute on function private.portal_until(uuid, date) to authenticated, service_role;

-- The end of the day a week from today, on the firm's clock: how long someone has, at least, once it's their turn again.
create or replace function private.portal_week(p_workspace uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select ((now() at time zone w.timezone)::date + 8)::timestamp at time zone w.timezone from public.workspaces w where w.id = p_workspace;
$$;
revoke all on function private.portal_week(uuid) from public, anon;
grant execute on function private.portal_week(uuid) to authenticated, service_role;

-- Where to send someone who's been asked for something: its page, once they've signed in. When they can't open the matter
-- in the portal yet, a lawyer gets a link for them as well, in place of any they haven't used, which shows them the matter
-- (20261224012660); anyone else is told a lawyer has to make it.
create or replace function public.portal_request_link(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  a public.portal_access;
  addr text;
  link jsonb;
begin
  select * into r from public.portal_requests x where x.id = p_request;
  if r.id is null or not private.can_read_matter(r.matter_id) then
    raise exception 'That isn''t there any more. Refresh the page.' using errcode = 'P0002', hint = 'portal_request_gone';
  end if;
  -- Held, so it can't be turned off meanwhile.
  select * into a from public.portal_access x where x.id = r.access_id and x.revoked_at is null for update;
  if a.id is null or r.state in ('accepted', 'closed') then
    raise exception 'That request is already done. Refresh the page.' using errcode = '23514', hint = 'portal_request_done';
  end if;
  select k.portal_address into addr from public.brand_kits k where k.workspace_id = r.workspace_id and k.stage = 'published';
  if addr is null then
    raise exception 'Publish your firm''s brand first: it gives the portal its address.' using errcode = '23514', hint = 'portal_no_address';
  end if;
  if not (private.portal_account_live(a.account_id) and private.portal_shows(a.account_id, a.client_id, r.matter_id)) then
    if not private.agreement_can_send(r.workspace_id) then
      raise exception '% can''t open this matter in the portal yet. An attorney can make them a link, on the client''s record.', a.name
        using errcode = '42501', hint = 'portal_request_lawyer';
    end if;
    link := private.portal_make_link(a.id);
  end if;
  return jsonb_build_object('request', r.id, 'address', addr, 'open_until', r.open_until, 'name', a.name, 'email', a.email,
    'token', link ->> 'token', 'link_expires_at', link ->> 'expires_at');
end;
$$;
revoke all on function public.portal_request_link(uuid) from public, anon;
grant execute on function public.portal_request_link(uuid) to authenticated, service_role;

-- Ask someone at the client for one thing, for a part the matter is waiting for, or for something new, which the matter
-- then waits for. It comes with the link to pass on; when that takes a lawyer, nothing is asked.
create or replace function public.portal_ask(p_matter uuid, p_part uuid, p_access uuid, p_asked jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  m public.matters;
  a public.portal_access;
  w public.waiting_items;
  part public.waiting_item_parts;
  until timestamptz;
  what text := btrim(coalesce(p_asked ->> 'what', ''));
  example text := nullif(btrim(coalesce(p_asked ->> 'example', '')), '');
  wants text := p_asked ->> 'wants';
  from_on date := nullif(p_asked ->> 'from', '')::date;
  to_on date := nullif(p_asked ->> 'to', '')::date;
  made uuid;
begin
  select * into m from public.matters x where x.id = p_matter and x.deleted_at is null;
  if m.id is null or not private.can_read_matter(m.id) then
    raise exception 'That matter isn''t there any more.' using errcode = 'P0002', hint = 'portal_request_gone';
  end if;
  -- Held, so it can't be turned off meanwhile.
  select * into a from public.portal_access x where x.id = p_access and x.client_id = m.client_id and x.revoked_at is null for update;
  if a.id is null then
    raise exception 'They don''t have the portal for this client any more.' using errcode = 'P0002', hint = 'portal_request_person';
  end if;
  if wants is null or wants not in ('file', 'answer') or length(what) not between 1 and 200 then
    raise exception 'Say what you need, in 200 characters or fewer.' using errcode = '23514', hint = 'portal_request_what';
  end if;
  if length(example) > 600 then
    raise exception 'Keep the example under 600 characters.' using errcode = '23514', hint = 'portal_request_example';
  end if;
  if wants = 'answer' then
    from_on := null;
    to_on := null;
  end if;
  if (from_on is null) <> (to_on is null) or from_on > to_on then
    raise exception 'Give the first day and the last day it should cover.' using errcode = '23514', hint = 'portal_request_dates';
  end if;
  until := private.portal_until(m.workspace_id, nullif(p_asked ->> 'until', '')::date);
  if p_part is not null then
    select * into part from public.waiting_item_parts p where p.id = p_part for update;
    -- Held too, so it can't be cancelled meanwhile.
    select * into w from public.waiting_items x where x.id = part.item_id and x.matter_id = m.id and x.deleted_at is null and x.cancelled_at is null for share;
    if w.id is null then
      raise exception 'That isn''t there any more. Refresh the page.' using errcode = 'P0002', hint = 'portal_request_gone';
    end if;
    if part.received_at is not null or part.review = 'accepted' then
      raise exception 'That has come in already.' using errcode = '23514', hint = 'portal_request_received';
    end if;
    if exists (select 1 from public.portal_requests x where x.part_id = part.id and x.state not in ('accepted', 'closed')) then
      raise exception 'Someone has been asked for that already.' using errcode = '23514', hint = 'portal_request_asked';
    end if;
  end if;

  if part.id is null then
    insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, owner_id, review_on, created_by)
    values (m.workspace_id, m.id, what, a.name, me, (p_asked ->> 'until')::date, me)
    returning * into w;
    insert into public.waiting_item_parts (workspace_id, item_id, label, created_by) values (m.workspace_id, w.id, what, me) returning * into part;
  end if;
  insert into public.portal_requests (workspace_id, matter_id, part_id, access_id, wants, what, example, from_on, to_on, asked_by, open_until)
  values (m.workspace_id, m.id, part.id, a.id, wants, what, example, from_on, to_on, me, until)
  returning id into made;
  return public.portal_request_link(made);
end;
$$;
revoke all on function public.portal_ask(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.portal_ask(uuid, uuid, uuid, jsonb) to authenticated, service_role;

-- Another day to answer by. One that ran out opens again.
create or replace function public.portal_request_until(p_request uuid, p_day date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests := private.portal_request_for_member(p_request);
begin
  update public.portal_requests set open_until = private.portal_until(r.workspace_id, p_day) where id = r.id;
end;
$$;
revoke all on function public.portal_request_until(uuid, date) from public, anon;
grant execute on function public.portal_request_until(uuid, date) to authenticated, service_role;

-- An answer to someone who asked for help, or said they don't have it. It's their turn again, for a week at least.
create or replace function public.portal_request_reply(p_request uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests := private.portal_request_for_member(p_request);
  words text := btrim(coalesce(p_body, ''));
begin
  if r.state not in ('none', 'help') then
    raise exception 'There''s nothing to answer any more. Refresh the page.' using errcode = '23514', hint = 'portal_request_moved';
  end if;
  if length(words) not between 1 and 4000 then
    raise exception 'Write your answer, in 4,000 characters or fewer.' using errcode = '23514', hint = 'portal_request_words';
  end if;
  insert into public.portal_request_notes (workspace_id, request_id, kind, body, by_member) values (r.workspace_id, r.id, 'reply', words, auth.uid());
  update public.portal_requests set state = 'theirs', open_until = greatest(open_until, private.portal_week(r.workspace_id)) where id = r.id;
end;
$$;
revoke all on function public.portal_request_reply(uuid, text) from public, anon;
grant execute on function public.portal_request_reply(uuid, text) to authenticated, service_role;

-- Not needed from them any more. What the matter is waiting for stays as it is.
create or replace function public.portal_request_close(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests := private.portal_request_for_member(p_request);
begin
  if r.state = 'sent' then
    raise exception 'They''ve sent it. Accept it or send it back.' using errcode = '23514', hint = 'portal_request_moved';
  end if;
  update public.portal_requests set state = 'closed', done_at = now() where id = r.id;
end;
$$;
revoke all on function public.portal_request_close(uuid) from public, anon;
grant execute on function public.portal_request_close(uuid) to authenticated, service_role;

-- What's been asked for each of these parts, and what came of it, for whoever can open their matters: the latest for each.
-- `off`: they don't have the portal for this client any more. A file the matter's Records already hold says which record it
-- is.
create or replace function public.portal_asked(p_parts uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'part_id', r.part_id, 'person', a.name, 'been', a.account_id is not null,
      'shows', private.portal_account_live(a.account_id) and private.portal_shows(a.account_id, a.client_id, r.matter_id),
      'off', private.portal_access_now(a.id) is null,
      'wants', r.wants, 'what', r.what, 'example', r.example, 'from', r.from_on, 'to', r.to_on,
      'asked_by', r.asked_by, 'asked_at', r.asked_at, 'open_until', r.open_until, 'state', r.state, 'opened_at', r.opened_at,
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'body', n.body, 'at', n.at, 'by', n.by_member) order by n.at, n.id), '[]')
                from public.portal_request_notes n where n.request_id = r.id),
      'files', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'bytes', u.bytes, 'pages', u.page_count, 'checks', u.checks,
                    'covers', u.covers, 'sent_at', u.sent_at, 'record', coalesce(u.record_id, f.id), 'already', u.record_id is null and f.id is not null)
                    order by u.created_at, u.id), '[]')
                from public.portal_uploads u
                left join public.evidence_files f on f.matter_id = r.matter_id and f.sha256 = u.sha256 and f.removed_at is null
                where u.request_id = r.id and u.sent_at is not null and u.removed_at is null)
    ) order by r.asked_at desc, r.id), '[]')
    from public.portal_requests r join public.portal_access a on a.id = r.access_id
    where r.part_id = any (p_parts) and private.can_read_matter(r.matter_id)
      and not exists (select 1 from public.portal_requests later where later.part_id = r.part_id and (later.asked_at, later.id) > (r.asked_at, r.id))
  );
end;
$$;
revoke all on function public.portal_asked(uuid[]) from public, anon;
grant execute on function public.portal_asked(uuid[]) to authenticated, service_role;

-- ───────────────────────────── when the part moves ─────────────────────────────
-- A receipt logged by a member is theirs, and one undone is nobody's.
create or replace function private.portal_part_receipt()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.received_at is null or new.received_by is not null then
    new.received_through := null;
  end if;
  return new;
end;
$$;
revoke all on function private.portal_part_receipt() from public, anon, authenticated;
-- After M1's own check, by name: it says who received it.
create trigger waiting_item_parts_receipt_from before insert or update on public.waiting_item_parts
  for each row execute function private.portal_part_receipt();

-- Accepted: what was sent is filed in the matter's Records, in the name of the attorney who accepted it. Sent back: the
-- client reads why, with a week at least to put it right; if they don't have the portal any more, nobody's asked. Come in
-- some other way: nothing more is asked of them.
--
-- An attorney decides on what was in front of them, and a client can add to what they sent. So whoever reviews it says what
-- they saw, as `spector.portal_seen`: the last thing said on it (portal_asked's notes). With more since, it's refused.
create or replace function private.portal_part_moved()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  u public.portal_uploads;
  same uuid;
  sent_on date;
  them uuid;
begin
  if new.review = 'returned' and old.review = 'accepted' and old.received_through is not null then
    raise exception 'This was accepted already, and they''ve been told. Refresh the page.' using errcode = '23514', hint = 'portal_request_done';
  end if;
  select * into r from public.portal_requests x where x.part_id = new.id and x.state not in ('accepted', 'closed') for update;
  if r.id is null then
    return null;
  end if;
  if new.review <> old.review and new.review <> 'pending' and nullif(current_setting('spector.portal_seen', true), '') is distinct from
     (select n.id::text from public.portal_request_notes n where n.request_id = r.id order by n.at desc, n.id desc limit 1) then
    raise exception 'They''ve sent something since you opened this page. Look at it first.' using errcode = '23514', hint = 'portal_request_newer';
  end if;
  if new.review = 'accepted' and old.review <> 'accepted' then
    for u in select * from public.portal_uploads x where x.request_id = r.id and x.sent_at is not null and x.removed_at is null and x.record_id is null
             order by x.created_at, x.id loop
      select f.id into same from public.evidence_files f where f.matter_id = r.matter_id and f.sha256 = u.sha256 and f.removed_at is null;
      if same is null then
        select (u.sent_at at time zone w.timezone)::date into sent_on from public.workspaces w where w.id = r.workspace_id;
        insert into public.evidence_files (id, workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, received_on)
        values (u.id, r.workspace_id, r.matter_id, u.name, u.sha256, u.bytes, 'application/pdf', '', sent_on)
        returning id into same;
      end if;
      update public.portal_uploads set record_id = same where id = u.id;
    end loop;
    insert into public.portal_request_notes (workspace_id, request_id, kind, by_member) values (r.workspace_id, r.id, 'accepted', new.reviewed_by);
    update public.portal_requests set state = 'accepted', done_at = now() where id = r.id;
  elsif new.review = 'returned' and old.review <> 'returned' then
    insert into public.portal_request_notes (workspace_id, request_id, kind, body, by_member)
    values (r.workspace_id, r.id, 'sent_back', coalesce(nullif(btrim(new.review_note), ''), 'Please look at this again.'), new.reviewed_by);
    them := private.portal_access_now(r.access_id);
    if them is null then
      update public.portal_requests set state = 'closed', done_at = now() where id = r.id;
    else
      update public.portal_requests set state = 'theirs', access_id = them, open_until = greatest(open_until, private.portal_week(r.workspace_id)) where id = r.id;
    end if;
  elsif new.received_at is not null and old.received_at is null and new.received_by is not null then
    update public.portal_requests set state = 'closed', done_at = now() where id = r.id;
  end if;
  return null;
end;
$$;
revoke all on function private.portal_part_moved() from public, anon, authenticated;
create trigger waiting_item_parts_portal_request after update of review, received_at on public.waiting_item_parts
  for each row execute function private.portal_part_moved();

-- What they're asked for goes with the thing it was for, and with their sign-in. What they've sent doesn't: it waits for an
-- attorney whether or not they still have the portal, and what it's for can't be cancelled until it's been looked at. Held
-- first, in one order, so that something being sent meanwhile has been sent by then or isn't taken.
create or replace function private.portal_requests_end()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'waiting_items' then
    perform 1 from public.portal_requests r join public.waiting_item_parts p on p.id = r.part_id
    where p.item_id = new.id and r.state not in ('accepted', 'closed') order by r.id for update of r;
    if exists (select 1 from public.portal_requests r join public.waiting_item_parts p on p.id = r.part_id where p.item_id = new.id and r.state = 'sent') then
      raise exception 'The client has sent something for this. An attorney accepts it or sends it back before it can be cancelled.'
        using errcode = '23514', hint = 'portal_request_sent';
    end if;
    update public.portal_requests r set state = 'closed', done_at = now()
    from public.waiting_item_parts p where p.item_id = new.id and r.part_id = p.id and r.state not in ('accepted', 'closed');
  else
    perform 1 from public.portal_requests r where r.access_id = new.id and r.state not in ('accepted', 'closed') order by r.id for update;
    update public.portal_requests r set state = 'closed', done_at = now()
    where r.access_id = new.id and r.state not in ('sent', 'accepted', 'closed');
  end if;
  return null;
end;
$$;
revoke all on function private.portal_requests_end() from public, anon, authenticated;
create trigger waiting_items_end_portal_requests after update of cancelled_at, deleted_at on public.waiting_items
  for each row when ((old.cancelled_at is null and new.cancelled_at is not null) or (old.deleted_at is null and new.deleted_at is not null))
  execute function private.portal_requests_end();
create trigger portal_access_end_requests after update of revoked_at on public.portal_access
  for each row when (old.revoked_at is null and new.revoked_at is not null) execute function private.portal_requests_end();

-- ───────────────────────────── what the client does ─────────────────────────────
-- Everything asked of an account that it may see: theirs to answer while it's open, what's with the firm, and what the
-- firm accepted in the last thirty days. One that ran out unanswered isn't there.
create or replace function private.portal_requests_of(acc public.portal_accounts)
returns setof public.portal_requests language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database lists what a client was asked for' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.* from public.portal_requests r
    join public.portal_access a on a.id = r.access_id
    where a.account_id = acc.id
      and case r.state when 'theirs' then r.open_until > now() when 'accepted' then r.done_at > now() - interval '30 days' when 'closed' then false else true end
      and private.portal_shows(acc.id, a.client_id, r.matter_id);
end;
$$;
revoke all on function private.portal_requests_of(public.portal_accounts) from public, anon;
grant execute on function private.portal_requests_of(public.portal_accounts) to authenticated, service_role;

-- One of them, for the browser asking. With `p_open`, only one that still takes something from them, and held: the part
-- first, as everywhere. A row of nulls when it isn't theirs, whatever the reason.
create or replace function private.portal_request_for_client(p_address text, p_session text, p_request uuid, p_open boolean)
returns public.portal_requests language plpgsql security invoker set search_path = '' as $$
declare
  acc public.portal_accounts;
  r public.portal_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens a client''s request' using errcode = 'insufficient_privilege';
  end if;
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  if p_open then
    perform 1 from public.waiting_item_parts p where p.id = (select x.part_id from public.portal_requests x where x.id = p_request) for update;
    perform 1 from public.portal_requests x where x.id = p_request for update;
  end if;
  select x.* into r from private.portal_requests_of(acc) x
  where x.id = p_request and (not p_open or (x.state in ('theirs', 'sent', 'none', 'help') and x.open_until > now()));
  return r;
end;
$$;
revoke all on function private.portal_request_for_client(text, text, uuid, boolean) from public, anon;
grant execute on function private.portal_request_for_client(text, text, uuid, boolean) to authenticated, service_role;

-- A request's page, or null when there's nothing there for whoever asks: it's someone else's, it ran out, it was closed,
-- or it never was. It doesn't say which.
create or replace function public.portal_request(p_address text, p_session text, p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
  r public.portal_requests;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  select x.* into r from private.portal_requests_of(acc) x where x.id = p_request;
  if r.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'email', acc.email, 'id', r.id, 'wants', r.wants, 'what', r.what, 'example', r.example, 'from', r.from_on, 'to', r.to_on, 'state', r.state,
    'open_until', r.open_until, 'open', r.state in ('theirs', 'sent', 'none', 'help') and r.open_until > now(), 'asked_at', r.asked_at,
    'matter', (select m.name from public.matters m where m.id = r.matter_id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'body', n.body, 'at', n.at) order by n.at, n.id), '[]')
              from public.portal_request_notes n where n.request_id = r.id),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'pages', u.page_count, 'state', u.state, 'checks', u.checks,
                  'covers', u.covers, 'sent_at', u.sent_at) order by u.created_at, u.id), '[]')
              from public.portal_uploads u where u.request_id = r.id and u.removed_at is null)
  );
end;
$$;
revoke all on function public.portal_request(text, text, uuid) from public, anon;
grant execute on function public.portal_request(text, text, uuid) to authenticated, service_role;

-- They had it on screen.
create or replace function public.portal_request_opened(p_address text, p_session text, p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
begin
  perform private.agreement_server_only();
  r := private.portal_request_for_client(p_address, p_session, p_request, false);
  update public.portal_requests set opened_at = now() where id = r.id and opened_at is null;
end;
$$;
revoke all on function public.portal_request_opened(text, text, uuid) from public, anon;
grant execute on function public.portal_request_opened(text, text, uuid) to authenticated, service_role;

-- A place for one file, and where it goes. The browser puts it there with a link the server signs. Asked for again with
-- the same file before it's sent, the same place, and what was found if it's been looked at: the answer to that may never
-- have reached them.
create or replace function public.portal_upload_start(p_address text, p_session text, p_request uuid, p_name text, p_sha256 text, p_bytes bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  u public.portal_uploads;
  said text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]/\\]+', ' ', 'g')), 200);
begin
  perform private.agreement_server_only();
  r := private.portal_request_for_client(p_address, p_session, p_request, true);
  if r.id is null or r.wants <> 'file' then
    return jsonb_build_object('error', 'gone');
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_bytes is null or p_bytes not between 1 and 104857600 then
    return jsonb_build_object('error', 'size');
  end if;
  select * into u from public.portal_uploads x where x.request_id = r.id and x.sha256 = p_sha256 and x.removed_at is null;
  if u.sent_at is not null then
    return jsonb_build_object('error', 'copy');
  end if;
  if u.state = 'ready' then
    return jsonb_build_object('id', u.id, 'pages', u.page_count, 'checks', u.checks);
  end if;
  if u.id is null then
    if (select count(*) from public.portal_uploads x where x.request_id = r.id and x.removed_at is null) >= 20
       or (select count(*) from public.portal_uploads x where x.request_id = r.id) >= 100 then
      return jsonb_build_object('error', 'many');
    end if;
    insert into public.portal_uploads (workspace_id, request_id, matter_id, name, sha256, bytes)
    values (r.workspace_id, r.id, r.matter_id, coalesce(nullif(said, ''), 'File'), p_sha256, p_bytes)
    returning * into u;
  end if;
  return jsonb_build_object('id', u.id, 'path', u.workspace_id::text || '/' || u.matter_id::text || '/' || u.id::text || '.pdf');
end;
$$;
revoke all on function public.portal_upload_start(text, text, uuid, text, text, bigint) from public, anon;
grant execute on function public.portal_upload_start(text, text, uuid, text, text, bigint) to authenticated, service_role;

-- One of their files that hasn't been sent, for the server to look at: where it is, and the dates it was asked to cover;
-- looked at already, what was found.
create or replace function public.portal_upload(p_address text, p_session text, p_upload uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  return (
    select jsonb_build_object('path', u.workspace_id::text || '/' || u.matter_id::text || '/' || u.id::text || '.pdf',
      'sha256', u.sha256, 'state', u.state, 'pages', u.page_count, 'checks', u.checks, 'from', r.from_on, 'to', r.to_on)
    from public.portal_uploads u join private.portal_requests_of(acc) r on r.id = u.request_id
    where u.id = p_upload and u.removed_at is null and u.sent_at is null
  );
end;
$$;
revoke all on function public.portal_upload(text, text, uuid) from public, anon;
grant execute on function public.portal_upload(text, text, uuid) to authenticated, service_role;

-- What the server found in it: how many pages, and what to look at; no pages when it couldn't be looked at.
create or replace function public.portal_upload_checked(p_address text, p_session text, p_upload uuid, p_pages integer, p_checks jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return false;
  end if;
  update public.portal_uploads u
  set state = 'ready', page_count = p_pages, checks = coalesce(p_checks, '[]'::jsonb)
  where u.id = p_upload and u.state = 'waiting' and u.removed_at is null and u.sent_at is null
    and u.request_id in (select r.id from private.portal_requests_of(acc) r);
  return found;
end;
$$;
revoke all on function public.portal_upload_checked(text, text, uuid, integer, jsonb) from public, anon;
grant execute on function public.portal_upload_checked(text, text, uuid, integer, jsonb) to authenticated, service_role;

-- Take one out: before it's sent, or once the firm sent it back. Returns where its file is, for the server to delete, and
-- the same again for one that's out already; null when it can't come out.
create or replace function public.portal_upload_remove(p_address text, p_session text, p_upload uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  u public.portal_uploads;
begin
  perform private.agreement_server_only();
  select * into u from public.portal_uploads x where x.id = p_upload;
  r := private.portal_request_for_client(p_address, p_session, u.request_id, true);
  if r.id is null then
    return null;
  end if;
  update public.portal_uploads x set removed_at = coalesce(x.removed_at, now())
  where x.id = u.id and (x.removed_at is not null or x.sent_at is null or r.state = 'theirs')
  returning * into u;
  if not found then
    return null;
  end if;
  return u.workspace_id::text || '/' || u.matter_id::text || '/' || u.id::text || '.pdf';
end;
$$;
revoke all on function public.portal_upload_remove(text, text, uuid) from public, anon;
grant execute on function public.portal_upload_remove(text, text, uuid) to authenticated, service_role;

-- What they say: `files` (with whether each covers the dates asked for: {"<upload>": "all"}), an `answer`, that they have
-- `none`, or a call for `help`. True when it's with the firm; false when the request doesn't take it any more. Files or an
-- answer are received, and wait for an attorney. That they've none, or want help, leaves the matter waiting.
create or replace function public.portal_request_send(p_address text, p_session text, p_request uuid, p_kind text, p_body text, p_covers jsonb default '{}')
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  words text := nullif(btrim(left(coalesce(p_body, ''), 4000)), '');
begin
  perform private.agreement_server_only();
  r := private.portal_request_for_client(p_address, p_session, p_request, true);
  if r.id is null or p_kind is null or p_kind not in ('files', 'answer', 'none', 'help')
     or (p_kind = 'files' and r.wants <> 'file') or (p_kind = 'answer' and r.wants <> 'answer')
     or (p_kind in ('answer', 'help') and words is null)
     -- What's with the firm to look at takes more files, and nothing else.
     or (r.state = 'sent' and p_kind <> 'files') then
    return false;
  end if;
  if p_kind = 'files' then
    if exists (select 1 from public.portal_uploads u where u.request_id = r.id and u.removed_at is null and u.state = 'waiting') then
      return false;
    end if;
    update public.portal_uploads u set sent_at = now(), covers = case when p_covers ->> u.id::text in ('all', 'part') then p_covers ->> u.id::text end
    where u.request_id = r.id and u.removed_at is null and u.state = 'ready' and u.sent_at is null;
    -- Sent back, they may send the same files again with word of why they're right.
    if not found and not (r.state = 'theirs' and words is not null and exists (
      select 1 from public.portal_uploads u where u.request_id = r.id and u.removed_at is null and u.sent_at is not null)) then
      return false;
    end if;
  end if;
  insert into public.portal_request_notes (workspace_id, request_id, kind, body) values (r.workspace_id, r.id, p_kind, words);
  update public.portal_requests set state = case when p_kind in ('files', 'answer') then 'sent' else p_kind end where id = r.id;
  if p_kind in ('files', 'answer') and r.state <> 'sent' then
    update public.waiting_item_parts set received_at = now(), received_through = r.id, received_note = null where id = r.part_id and received_at is null;
  end if;
  return true;
end;
$$;
revoke all on function public.portal_request_send(text, text, uuid, text, text, jsonb) from public, anon;
grant execute on function public.portal_request_send(text, text, uuid, text, text, jsonb) to authenticated, service_role;

-- 20261224012660's, with what they were asked for.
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
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'what', r.what, 'wants', r.wants, 'state', r.state, 'from', r.from_on, 'to', r.to_on,
                      'open_until', r.open_until, 'client_id', a.client_id, 'matter', m.name,
                      'sent_back', r.state = 'theirs' and exists (select 1 from public.portal_request_notes n where n.request_id = r.id and n.kind = 'sent_back'))
                      order by r.open_until, r.id), '[]')
                 from private.portal_requests_of(acc) r
                 join public.portal_access a on a.id = r.access_id join public.matters m on m.id = r.matter_id),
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

-- ───────────────────────────── a client merge ─────────────────────────────
-- 20261224012660's: someone with the portal for both keeps the one they use, and what they were asked for with the other
-- comes along.
create or replace function private.portal_follows_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  two record;
begin
  -- All of them first, and in one order, so a link used meanwhile is either counted here or waits.
  perform 1 from public.portal_access a where a.client_id in (new.merged_id, new.kept_id) and a.revoked_at is null order by a.id for update;
  perform 1 from public.portal_requests r join public.portal_access a on a.id = r.access_id
  where a.client_id in (new.merged_id, new.kept_id) and r.state not in ('accepted', 'closed') order by r.id for update of r;
  for two in
    select case when o.merged then k.id else m.id end as spare, case when o.merged then m.id else k.id end as stays
    from public.portal_access m
    join public.portal_access k on k.client_id = new.kept_id and k.email = m.email and k.revoked_at is null
    cross join lateral (select (m.account_id is not null, coalesce(m.seen_at, '-infinity')) > (k.account_id is not null, coalesce(k.seen_at, '-infinity')) as merged) o
    where m.client_id = new.merged_id and m.revoked_at is null
  loop
    update public.portal_links l set access_id = two.stays where l.access_id = two.spare and l.used_at is not null;
    update public.portal_requests r set access_id = two.stays where r.access_id = two.spare;
    delete from public.portal_access a where a.id = two.spare;
  end loop;
  update public.portal_access set client_id = new.kept_id where client_id = new.merged_id and workspace_id = new.workspace_id;
  return null;
end;
$$;

-- ───────────────────────────── telling whoever asked ─────────────────────────────
alter table public.notifications add column portal_request_id uuid references public.portal_requests (id) on delete cascade;
create index notifications_portal_request_idx on public.notifications (portal_request_id) where portal_request_id is not null;
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[', 'ARRAY[''client_reply''::text, '));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_portal_request_pair check ((kind = 'client_reply') = (portal_request_id is not null));

-- Whoever asked hears what came of it, while they can open the matter; else whoever owns what it's waiting for. One
-- unread notice per request, for the latest; once the firm has dealt with it, or it's over, it's read. Off with their
-- assignments.
create or replace function private.notify_portal_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  recipient uuid;
begin
  if tg_table_name = 'portal_requests' then
    update public.notifications n set read_at = now() where n.portal_request_id = new.id and n.read_at is null;
    return null;
  end if;
  select * into r from public.portal_requests x where x.id = new.request_id;
  if new.kind not in ('files', 'answer', 'none', 'help') then
    update public.notifications n set read_at = now() where n.portal_request_id = r.id and n.read_at is null;
    return null;
  end if;
  select x.member into recipient
  from (select r.asked_by as member, 1 as at
        union all select w.owner_id, 2 from public.waiting_item_parts p join public.waiting_items w on w.id = p.item_id where p.id = r.part_id
        union all select w.backup_id, 3 from public.waiting_item_parts p join public.waiting_items w on w.id = p.item_id where p.id = r.part_id
        union all select m.lead_id, 4 from public.matters m where m.id = r.matter_id) x
  where x.member is not null and private.agreement_member_reads_matter(x.member, r.matter_id)
  order by x.at limit 1;
  delete from public.notifications n where n.portal_request_id = r.id and n.read_at is null;
  if recipient is not null and not exists (
    select 1 from public.notification_preferences p where p.workspace_id = r.workspace_id and p.user_id = recipient and not p.assignments
  ) then
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, portal_request_id, detail)
    select r.workspace_id, recipient, 'client_reply', 'matter', r.matter_id, r.id, left(a.name, 200) from public.portal_access a where a.id = r.access_id;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_portal_request() from public, anon, authenticated;
create trigger portal_request_notes_notify after insert on public.portal_request_notes
  for each row execute function private.notify_portal_request();
create trigger portal_requests_notify_over after update of state on public.portal_requests
  for each row when (old.state <> 'closed' and new.state = 'closed') execute function private.notify_portal_request();

-- ───────────────────────────── the firm's audit log ─────────────────────────────
-- What was asked of whom, what they did about it, and what the firm did with that, behind the matter's wall. Never their
-- words, or a file's name.
create or replace function private.audit_portal_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_requests;
  who text;
  did text;
begin
  if tg_table_name = 'portal_requests' then
    r := new;
    did := case when tg_op = 'INSERT' then 'asked' else 'closed' end;
  else
    select * into r from public.portal_requests x where x.id = new.request_id;
    did := new.kind;
  end if;
  select a.name into who from public.portal_access a where a.id = r.access_id;
  perform private.audit(r.workspace_id, 'portal.request_' || did,
    format(case did
      when 'asked' then 'Asked %1$s for %2$s in the client portal'
      when 'closed' then 'Stopped asking %1$s for %2$s'
      when 'files' then '%1$s sent files for %2$s in the client portal'
      when 'answer' then '%1$s answered %2$s in the client portal'
      when 'none' then '%1$s said they don''t have %2$s'
      when 'help' then '%1$s asked for help with %2$s'
      when 'reply' then 'Answered %1$s about %2$s'
      when 'sent_back' then 'Sent %2$s back to %1$s'
      else 'Accepted %2$s from %1$s' end, who, r.what),
    'matter', r.matter_id::text, jsonb_build_object('request', r.id), p_matter => r.matter_id);
  return null;
end;
$$;
revoke all on function private.audit_portal_request() from public, anon, authenticated;
create trigger portal_requests_audit_asked after insert on public.portal_requests
  for each row execute function private.audit_portal_request();
create trigger portal_requests_audit_closed after update of state on public.portal_requests
  for each row when (old.state <> 'closed' and new.state = 'closed') execute function private.audit_portal_request();
create trigger portal_request_notes_audit after insert on public.portal_request_notes
  for each row execute function private.audit_portal_request();
