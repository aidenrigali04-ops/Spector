-- The shell's M1 slice 1 (its 20261206000300_crm_core; docs/phases/m1-clients-and-matters.md), on top of the
-- applied schema: the client properties the index shows, people, the parties to a matter, activities, tasks,
-- property history, the client index and the conflict search.
--
-- Unlike the shell's version, every new table follows matter access and walls: a row tied to a matter shows only
-- to those who can read the matter, a row tied to a client only to those who can read the client.

-- ───────────────────────────── folding ─────────────────────────────
-- Search ignores case and accents: José Álvarez is found as "jose alvarez". The app folds what
-- people type the same way (@spector/core `fold`: NFD, marks removed, lower case). This maps the
-- same Latin letters (U+00C0 to U+024F and U+1E00 to U+1EFF) explicitly, so the two agree whatever
-- the database's locale, without an extension.
create or replace function private.fold(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select lower(translate(t, 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĐĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦĨĩĪīĬĭĮįİĲĴĵĶķĹĺĻļĽľĿŁŃńŅņŇňŊŌōŎŏŐőŒŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžƁƂƄƆƇƉƊƋƎƏƐƑƓƔƖƗƘƜƝƟƠơƢƤƦƧƩƬƮƯưƱƲƳƵƷƸƼǄǅǇǈǊǋǍǎǏǐǑǒǓǔǕǖǗǘǙǚǛǜǞǟǠǡǢǣǤǦǧǨǩǪǫǬǭǮǯǰǱǲǴǵǶǷǸǹǺǻǼǽǾǿȀȁȂȃȄȅȆȇȈȉȊȋȌȍȎȏȐȑȒȓȔȕȖȗȘșȚțȜȞȟȠȢȤȦȧȨȩȪȫȬȭȮȯȰȱȲȳȺȻȽȾɁɃɄɅɆɈɊɌɎḀḁḂḃḄḅḆḇḈḉḊḋḌḍḎḏḐḑḒḓḔḕḖḗḘḙḚḛḜḝḞḟḠḡḢḣḤḥḦḧḨḩḪḫḬḭḮḯḰḱḲḳḴḵḶḷḸḹḺḻḼḽḾḿṀṁṂṃṄṅṆṇṈṉṊṋṌṍṎṏṐṑṒṓṔṕṖṗṘṙṚṛṜṝṞṟṠṡṢṣṤṥṦṧṨṩṪṫṬṭṮṯṰṱṲṳṴṵṶṷṸṹṺṻṼṽṾṿẀẁẂẃẄẅẆẇẈẉẊẋẌẍẎẏẐẑẒẓẔẕẖẗẘẙẛẞẠạẢảẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẸẹẺẻẼẽẾếỀềỂểỄễỆệỈỉỊịỌọỎỏỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỤụỦủỨứỪừỬửỮữỰựỲỳỴỵỶỷỸỹỺỼỾ', 'aaaaaaæceeeeiiiiðnoooooøuuuuyþaaaaaaceeeeiiiinooooouuuuyyaaaaaaccccccccddđeeeeeeeeeegggggggghhħiiiiiiiiiĳjjkkllllllŀłnnnnnnŋooooooœrrrrrrssssssssttttŧuuuuuuuuuuuuwwyyyzzzzzzɓƃƅɔƈɖɗƌǝəɛƒɠɣɩɨƙɯɲɵooƣƥʀƨʃƭʈuuʊʋƴƶʒƹƽǆǆǉǉǌǌaaiioouuuuuuuuuuaaaaææǥggkkooooʒʒjǳǳggƕƿnnaaææøøaaaaeeeeiiiioooorrrruuuussttȝhhƞȣȥaaeeooooooooyyⱥȼƚⱦɂƀʉʌɇɉɋɍɏaabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrrssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwyſßaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeiiiioooooooooooooooooooooooouuuuuuuuuuuuuuyyyyyyyyỻỽỿ'))
$$;
revoke all on function private.fold(text) from public;
grant execute on function private.fold(text) to authenticated, service_role;

-- ───────────────────────────── client properties ─────────────────────────────
-- HubSpot's lifecycle stage, in a firm's words. Former clients still count in conflict searches.
create type public.client_status as enum ('lead', 'client', 'former');

alter table public.clients
  add column status public.client_status not null default 'lead',
  -- HubSpot's owner: the responsible attorney. Origination credit is tracked on its own.
  add column responsible_id uuid,
  add column originating_id uuid,
  add column practice_area text check (practice_area is null or length(practice_area) between 1 and 80),
  add column domain text check (domain is null or domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  add column industry text check (industry is null or length(industry) between 1 and 80),
  add column address text check (address is null or length(address) between 1 and 300),
  add column source text check (source is null or length(source) between 1 and 80),
  -- Whether the client agreed to the firm using AI on their work. Null: not asked yet.
  add column ai_consent boolean,
  add column client_since date,
  add column last_activity_at timestamptz,
  -- Custom properties, keyed by the property's key (Slice 5 adds their definitions).
  add column properties jsonb not null default '{}'::jsonb check (jsonb_typeof(properties) = 'object'),
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users (id),
  add column search_text text generated always as (
    private.fold(name) || ' ' || coalesce(private.fold(email), '') || ' ' || coalesce(domain, '') || ' '
      || coalesce(regexp_replace(phone, '\D', '', 'g'), '')
  ) stored,
  add constraint clients_responsible_member foreign key (workspace_id, responsible_id)
    references public.workspace_members (workspace_id, user_id),
  add constraint clients_originating_member foreign key (workspace_id, originating_id)
    references public.workspace_members (workspace_id, user_id);

-- Clients made before this migration are clients: the applied schema had no leads.
update public.clients set status = 'client';

create index clients_live_status_idx on public.clients (workspace_id, status) where deleted_at is null;
create index clients_responsible_idx on public.clients (workspace_id, responsible_id);
create index clients_originating_idx on public.clients (workspace_id, originating_id);
create index clients_live_activity_idx on public.clients (workspace_id, last_activity_at desc nulls last)
  where deleted_at is null;
create index clients_deleted_by_idx on public.clients (deleted_by) where deleted_by is not null;

-- Logging activity moves last_activity_at without counting as an edit: updated_at is what the app
-- compares to notice that someone else changed a record while you had it open.
create or replace function private.set_updated_at_on_edit()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - '{updated_at,last_activity_at,search_text}'::text[])
     is distinct from (to_jsonb(old) - '{updated_at,last_activity_at,search_text}'::text[]) then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger clients_set_updated_at on public.clients;
create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function private.set_updated_at_on_edit();

-- HubSpot's "became a customer" date: the firm's today, when a lead becomes a client or a client
-- is added as one. A former client who comes back keeps their date, or none: today would be wrong.
create or replace function private.set_client_since()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'client' and new.client_since is null
     and (tg_op = 'INSERT' or old.status = 'lead') then
    new.client_since := (now() at time zone (select w.timezone from public.workspaces w where w.id = new.workspace_id))::date;
  end if;
  return new;
end;
$$;

create trigger clients_client_since
  before insert or update of status on public.clients
  for each row execute function private.set_client_since();

-- ───────────────────────────── people ─────────────────────────────
-- HubSpot's contacts: client contacts, adverse parties and their counsel, witnesses, experts and
-- referral sources. An individual client is a client record, not a second copy here.
create table public.people (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  first_name text not null check (length(first_name) between 1 and 100),
  last_name text check (last_name is null or length(last_name) between 1 and 100),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+$'),
  phone text check (phone is null or length(phone) <= 40),
  -- Their job: General counsel. `company` names their employer when it isn't a client.
  title text check (title is null or length(title) between 1 and 120),
  company text check (company is null or length(company) between 1 and 200),
  client_id uuid,
  client_roles text[] not null default '{}'
    check (client_roles <@ array['billing_contact', 'decision_maker', 'primary_contact']::text[]),
  last_activity_at timestamptz,
  properties jsonb not null default '{}'::jsonb check (jsonb_typeof(properties) = 'object'),
  search_text text generated always as (
    private.fold(first_name || coalesce(' ' || last_name, '')) || ' ' || coalesce(private.fold(email), '') || ' '
      || coalesce(private.fold(company), '') || ' ' || coalesce(regexp_replace(phone, '\D', '', 'g'), '')
  ) stored,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id)
);
create index people_workspace_name_idx on public.people (workspace_id, last_name, first_name);
create index people_client_idx on public.people (client_id, workspace_id);
create index people_created_by_idx on public.people (created_by);
create index people_deleted_by_idx on public.people (deleted_by) where deleted_by is not null;

create trigger people_set_updated_at
  before update on public.people
  for each row execute function private.set_updated_at_on_edit();

-- ───────────────────────────── the parties to a matter ─────────────────────────────
-- HubSpot's association labels. A party is a person, a client, or an organization named only here
-- (the other side's company). Roles feed the conflict search.
create type public.party_role as enum (
  'billing_contact', 'decision_maker', 'adverse_party', 'opposing_counsel', 'co_counsel',
  'related_party', 'witness', 'expert', 'referral_source'
);

create table public.matter_parties (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  role public.party_role not null,
  person_id uuid,
  client_id uuid,
  organization text check (organization is null or length(organization) between 1 and 200),
  note text check (note is null or length(note) <= 500),
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(person_id, client_id, organization) = 1),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (person_id, workspace_id) references public.people (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id)
);
create unique index matter_parties_person_role_key on public.matter_parties (matter_id, role, person_id)
  where person_id is not null;
create unique index matter_parties_client_role_key on public.matter_parties (matter_id, role, client_id)
  where client_id is not null;
create unique index matter_parties_organization_role_key
  on public.matter_parties (matter_id, role, private.fold(organization)) where organization is not null;
create index matter_parties_workspace_role_idx on public.matter_parties (workspace_id, role);
create index matter_parties_matter_idx on public.matter_parties (matter_id, workspace_id);
create index matter_parties_person_idx on public.matter_parties (person_id, workspace_id) where person_id is not null;
create index matter_parties_client_idx on public.matter_parties (client_id, workspace_id) where client_id is not null;
create index matter_parties_created_by_idx on public.matter_parties (created_by);

-- ───────────────────────────── activities and tasks ─────────────────────────────
-- HubSpot's engagements. Email comes from the mailbox, stage changes from the matters, documents
-- and chats from their own modules; the timeline gathers them all.
create type public.activity_kind as enum ('note', 'call', 'meeting');

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.activity_kind not null,
  client_id uuid,
  matter_id uuid,
  person_id uuid,
  occurred_at timestamptz not null default now(),
  title text check (title is null or length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 20000),
  -- Calls: which way, how it went and how long. Meetings use the duration only.
  direction text check (direction is null or direction in ('inbound', 'outbound')),
  outcome text check (outcome is null or outcome in ('connected', 'left_voicemail', 'no_answer', 'busy', 'wrong_number')),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 0 and 1440),
  -- Colleagues @mentioned in the body. They hear about it once notifications arrive (Slice 7).
  mentions uuid[] not null default '{}',
  -- One note per client sits at the top of its timeline, such as how the client likes to be reached.
  pinned boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (num_nonnulls(client_id, matter_id, person_id) > 0),
  check (not pinned or kind = 'note'),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  foreign key (person_id, workspace_id) references public.people (id, workspace_id)
);
create unique index activities_one_pin_per_client on public.activities (client_id)
  where pinned and deleted_at is null and client_id is not null;
-- Timelines read a record's activity newest first. These also serve the foreign keys, so they keep
-- deleted rows: a partial index on `deleted_at is null` couldn't check a key.
create index activities_workspace_idx on public.activities (workspace_id, occurred_at desc);
create index activities_client_idx on public.activities (client_id, workspace_id, occurred_at desc)
  where client_id is not null;
create index activities_matter_idx on public.activities (matter_id, workspace_id, occurred_at desc)
  where matter_id is not null;
create index activities_person_idx on public.activities (person_id, workspace_id, occurred_at desc)
  where person_id is not null;
create index activities_created_by_idx on public.activities (created_by);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  notes text check (notes is null or length(notes) <= 5000),
  due_at timestamptz,
  remind_at timestamptz,
  -- Whoever does it must be in the firm. Removing a member fails until their tasks have a new owner.
  assignee_id uuid not null default auth.uid(),
  client_id uuid,
  matter_id uuid,
  person_id uuid,
  completed_at timestamptz,
  completed_by uuid references auth.users (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (workspace_id, assignee_id) references public.workspace_members (workspace_id, user_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  foreign key (person_id, workspace_id) references public.people (id, workspace_id)
);
create index tasks_assignee_idx on public.tasks (workspace_id, assignee_id, due_at);
create index tasks_client_idx on public.tasks (client_id, workspace_id) where client_id is not null;
create index tasks_matter_idx on public.tasks (matter_id, workspace_id) where matter_id is not null;
create index tasks_person_idx on public.tasks (person_id, workspace_id) where person_id is not null;
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_completed_by_idx on public.tasks (completed_by) where completed_by is not null;

create trigger activities_set_updated_at
  before update on public.activities
  for each row execute function private.set_updated_at();
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function private.set_updated_at();

-- Work on a matter, or with a client's contact, shows on the client too.
create or replace function private.link_to_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not null then
    select m.client_id into new.client_id from public.matters m where m.id = new.matter_id;
  elsif new.client_id is null and new.person_id is not null then
    select p.client_id into new.client_id from public.people p where p.id = new.person_id;
  end if;
  return new;
end;
$$;

create trigger activities_link_to_client
  before insert or update of client_id, matter_id, person_id on public.activities
  for each row execute function private.link_to_client();
create trigger tasks_link_to_client
  before insert or update of client_id, matter_id, person_id on public.tasks
  for each row execute function private.link_to_client();

-- Whoever ticks a task off is who completed it.
create or replace function private.record_task_completion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.completed_at is null then
    new.completed_by := null;
  elsif tg_op = 'INSERT' or old.completed_at is null then
    new.completed_by := coalesce(auth.uid(), new.completed_by);
  end if;
  return new;
end;
$$;

create trigger tasks_record_completion
  before insert or update of completed_at on public.tasks
  for each row execute function private.record_task_completion();

-- ───────────────────────────── last activity ─────────────────────────────
-- HubSpot's last activity date: the latest logged call, meeting or note, completed task, or email
-- filed to the client. It only moves forward, and never past now.
create or replace function private.touch_client(target uuid, at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it.
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  update public.clients set last_activity_at = least(at, now())
  where id = target and (last_activity_at is null or last_activity_at < least(at, now()));
end;
$$;

create or replace function private.touch_person(target uuid, at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it.
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  update public.people set last_activity_at = least(at, now())
  where id = target and (last_activity_at is null or last_activity_at < least(at, now()));
end;
$$;

revoke all on function private.touch_client(uuid, timestamptz) from public, anon;
revoke all on function private.touch_person(uuid, timestamptz) from public, anon;
grant execute on function private.touch_client(uuid, timestamptz) to authenticated, service_role;
grant execute on function private.touch_person(uuid, timestamptz) to authenticated, service_role;

create or replace function private.touch_from_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is null then
    if new.client_id is not null then perform private.touch_client(new.client_id, new.occurred_at); end if;
    if new.person_id is not null then perform private.touch_person(new.person_id, new.occurred_at); end if;
  end if;
  return null;
end;
$$;

create trigger activities_touch_last_activity
  after insert on public.activities
  for each row execute function private.touch_from_activity();

create or replace function private.touch_from_task()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.completed_at is not null and (tg_op = 'INSERT' or old.completed_at is null) then
    if new.client_id is not null then perform private.touch_client(new.client_id, new.completed_at); end if;
    if new.person_id is not null then perform private.touch_person(new.person_id, new.completed_at); end if;
  end if;
  return null;
end;
$$;

create trigger tasks_touch_last_activity
  after insert or update of completed_at on public.tasks
  for each row execute function private.touch_from_task();

create or replace function private.touch_from_thread()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.client_id is not null then perform private.touch_client(new.client_id, new.last_message_at); end if;
  return null;
end;
$$;

create trigger mail_threads_touch_last_activity
  after insert or update of client_id, last_message_at on public.mail_threads
  for each row execute function private.touch_from_thread();

-- ───────────────────────────── property history ─────────────────────────────
-- Every change to a tracked property: who, when, and the old and new values. Append-only for
-- everyone, the server included. Names are kept as they were, like the audit log.
create table public.property_changes (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id),
  object text not null check (object in ('client', 'person', 'matter')),
  record_id uuid not null,
  property text not null check (length(property) between 1 and 120),
  old_value jsonb,
  new_value jsonb,
  changed_by uuid,
  changed_by_name text check (changed_by_name is null or length(changed_by_name) <= 200),
  -- app: a person in Spector; import, merge, ai: those flows; system: the server on its own.
  source text not null default 'app' check (source in ('app', 'import', 'merge', 'ai', 'system')),
  changed_at timestamptz not null default now()
);
create index property_changes_record_idx on public.property_changes (record_id, property, changed_at desc);
create index property_changes_workspace_idx on public.property_changes (workspace_id, changed_at desc);

create trigger property_changes_append_only
  before update or delete on public.property_changes
  for each row execute function private.forbid_update();
create trigger property_changes_no_truncate
  before truncate on public.property_changes
  for each statement execute function private.forbid_update();

-- Trigger arguments: the object, then the tracked columns. Each key of `properties` is tracked too.
-- A flow marks its changes with `set_config('spector.change_source', 'import', true)`.
create or replace function private.record_property_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  who uuid := auth.uid();
  who_name text;
  src text := coalesce(nullif(current_setting('spector.change_source', true), ''), 'app');
  col text;
  k text;
begin
  if src not in ('app', 'import', 'merge', 'ai', 'system') then src := 'app'; end if;
  if who is null and src = 'app' then src := 'system'; end if;
  select p.display_name into who_name from public.profiles p where p.id = who;

  for i in 1 .. tg_nargs - 1 loop
    col := tg_argv[i];
    if (o -> col) is distinct from (n -> col) then
      insert into public.property_changes (workspace_id, object, record_id, property, old_value, new_value,
        changed_by, changed_by_name, source)
      values (new.workspace_id, tg_argv[0], new.id, col, o -> col, n -> col, who, who_name, src);
    end if;
  end loop;

  for k in select jsonb_object_keys(coalesce(o -> 'properties', '{}'::jsonb) || coalesce(n -> 'properties', '{}'::jsonb)) loop
    if (o -> 'properties' -> k) is distinct from (n -> 'properties' -> k) then
      insert into public.property_changes (workspace_id, object, record_id, property, old_value, new_value,
        changed_by, changed_by_name, source)
      values (new.workspace_id, tg_argv[0], new.id, 'properties.' || k, o -> 'properties' -> k,
        n -> 'properties' -> k, who, who_name, src);
    end if;
  end loop;
  return null;
end;
$$;

create trigger clients_property_history
  after update on public.clients
  for each row execute function private.record_property_changes(
    'client', 'kind', 'name', 'email', 'phone', 'status', 'responsible_id', 'originating_id', 'practice_area',
    'domain', 'industry', 'address', 'source', 'ai_consent', 'client_since');
create trigger people_property_history
  after update on public.people
  for each row execute function private.record_property_changes(
    'person', 'first_name', 'last_name', 'email', 'phone', 'title', 'company', 'client_id', 'client_roles');
create trigger matters_property_history
  after update on public.matters
  for each row execute function private.record_property_changes(
    'matter', 'client_id', 'number', 'name', 'practice_area', 'status', 'stage', 'lead_id', 'opened_on', 'closed_on');

-- ───────────────────────────── the client index ─────────────────────────────
-- One row per live client with what the index shows and filters on. Security invoker: each reader
-- sees through their own row-level security, so unanswered emails are the reader's own.
create view public.client_index with (security_invoker = on) as
select
  c.id,
  c.workspace_id,
  c.kind,
  c.name,
  private.fold(c.name) as sort_name,
  c.email,
  c.phone,
  c.domain,
  c.status,
  c.practice_area,
  c.industry,
  c.source,
  c.address,
  c.ai_consent,
  c.client_since,
  c.responsible_id,
  r.display_name as responsible_name,
  c.originating_id,
  o.display_name as originating_name,
  c.last_activity_at,
  c.created_at,
  c.updated_at,
  c.properties,
  c.search_text,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'open') as open_matters,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'intake') as intake_matters,
  (select count(*) from public.tasks t
    where t.client_id = c.id and t.completed_at is null and t.deleted_at is null and t.due_at < now()) as overdue_tasks,
  (select count(*) from public.mail_threads th
    where th.client_id = c.id and th.last_message_at < now() - interval '2 days'
      and (select mm.direction from public.mail_messages mm
           where mm.thread_id = th.id order by mm.sent_at desc limit 1) = 'inbound') as unanswered_emails,
  coalesce((select string_agg(m.number, ' ' order by m.number) from public.matters m where m.client_id = c.id), '')
    as matter_numbers
from public.clients c
left join public.profiles r on r.id = c.responsible_id
left join public.profiles o on o.id = c.originating_id
where c.deleted_at is null;

revoke all on public.client_index from anon;
grant select on public.client_index to authenticated, service_role;

-- ───────────────────────────── conflict search ─────────────────────────────
-- Before a client is saved: clients (leads, current and former), people with each matter and role
-- they hold, clients named as parties, and organizations named as parties. Two characters at
-- least; % and _ are matched as text. Fuzzy and phonetic matching come with the conflicts engine
-- (Phase 3). Security invoker: another firm's records never match.
create or replace function public.conflict_search(q text)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text
)
language sql stable security invoker set search_path = '' as $$
  with needle as (
    select '%' || replace(replace(replace(private.fold(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    where length(btrim(q)) >= 2
  )
  select * from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text
    from public.clients c, needle
    where c.deleted_at is null and private.fold(c.name) like needle.pattern
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    cross join needle
    where c.deleted_at is null and private.fold(c.name) like needle.pattern
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    cross join needle
    where p.deleted_at is null and private.fold(p.first_name || coalesce(' ' || p.last_name, '')) like needle.pattern
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    cross join needle
    where mp.organization is not null and private.fold(mp.organization) like needle.pattern
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status)
  order by kind, name, matter_number nulls first
  limit 50
$$;

revoke all on function public.conflict_search(text) from public, anon;
grant execute on function public.conflict_search(text) to anon, authenticated, service_role;

-- ───────────────────────────── row-level security ─────────────────────────────
-- What a row is tied to decides who sees it: its firm, and its matter and client when it names them.
create or replace function private.can_see_linked(ws uuid, c uuid, m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws)
    and (m is null or private.can_read_matter(m))
    and (c is null or private.can_read_client(c));
$$;
revoke all on function private.can_see_linked(uuid, uuid, uuid) from public;
grant execute on function private.can_see_linked(uuid, uuid, uuid) to authenticated, service_role;

-- A person with a client follows the client. A person with no client (an adverse party, a witness, opposing
-- counsel) follows the matters they're a party on: readable when they're on none, or on one the member can read.
-- Only matter_parties is read, so this holds for a person being inserted too.
create or replace function private.person_unwalled(person uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_or(private.can_read_matter(mp.matter_id)), true)
  from public.matter_parties mp where mp.person_id = person;
$$;
revoke all on function private.person_unwalled(uuid) from public, anon;
grant execute on function private.person_unwalled(uuid) to authenticated, service_role;

create or replace function private.can_read_person(person uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.people p
    where p.id = person and private.is_workspace_member(p.workspace_id)
      and case when p.client_id is not null then private.can_read_client(p.client_id) else private.person_unwalled(p.id) end
  );
$$;
revoke all on function private.can_read_person(uuid) from public, anon;
grant execute on function private.can_read_person(uuid) to authenticated, service_role;

-- A record's history or pin follows the record.
create or replace function private.can_see_record(ws uuid, object text, record uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws) and case object
    when 'matter' then private.can_read_matter(record)
    when 'client' then private.can_read_client(record)
    when 'person' then private.can_read_person(record)
    else false
  end;
$$;
revoke all on function private.can_see_record(uuid, text, uuid) from public;
grant execute on function private.can_see_record(uuid, text, uuid) to authenticated, service_role;

alter table public.people enable row level security;
alter table public.matter_parties enable row level security;
alter table public.activities enable row level security;
alter table public.tasks enable row level security;
alter table public.property_changes enable row level security;
revoke all on public.people, public.matter_parties, public.activities, public.tasks, public.property_changes from anon;

create policy people_linked_all on public.people for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, null)) and (client_id is not null or private.person_unwalled(id)))
  with check ((select private.can_see_linked(workspace_id, client_id, null)) and (client_id is not null or private.person_unwalled(id)));
create policy matter_parties_linked_all on public.matter_parties for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)));
create policy activities_linked_all on public.activities for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (person_id is null or private.can_read_person(person_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (person_id is null or private.can_read_person(person_id)));
create policy tasks_linked_all on public.tasks for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (person_id is null or private.can_read_person(person_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (person_id is null or private.can_read_person(person_id)));

-- Nobody writes a row in someone else's name.
create policy people_insert_as_self on public.people as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy matter_parties_insert_as_self on public.matter_parties as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy activities_insert_as_self on public.activities as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy tasks_insert_as_self on public.tasks as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));

-- Property history: those who can see the record read it; only the trigger writes it.
create policy property_changes_select on public.property_changes for select to authenticated
  using ((select private.can_see_record(workspace_id, object, record_id)));
revoke insert, update, delete, truncate on public.property_changes from authenticated;
revoke update, delete, truncate on public.property_changes from service_role;
