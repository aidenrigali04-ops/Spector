-- O: firm operations, slice 4. The discovery register: a matter's discovery, received and served, tracked item by
-- item. A set (interrogatories, requests for production or for admission) holds numbered requests, and a request may
-- have subparts. Each item carries its objections, who it's assigned to, a deadline, and its history: when the set was
-- served, every response (a new response is a new version, never an edit), and every extension.
--
-- No AI, no sending: people enter everything. Every decision records who made it, when, and against what: a review
-- names the response version it read, an objection's resolution the latest version when it was resolved, an extension
-- the deadline it replaced. Everything follows the matter's wall (can_read_matter): a walled colleague sees nothing,
-- and a walled matter answers as a missing one.
--
-- An item's state (public.discovery_item_status) is worked out, never stored:
--   requested        nothing answered yet
--   partly_answered  some subparts answered, not all (a partial response closes a subpart, never the request)
--   answered         answered, not yet reviewed
--   supplemented     answered again since the first response
--   reviewed         an attorney reviewed the latest response
--   disputed         a substantive objection waits for an attorney's resolution (this comes first)

-- ───────────────────────────── helpers ─────────────────────────────
-- Whether a given member of the matter's firm may read the matter (can_read_matter, for someone other than the caller).
create or replace function private.discovery_member_reads(p_matter uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = p_user
    where x.id = p_matter
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
      )
  );
$$;
revoke all on function private.discovery_member_reads(uuid, uuid) from public, anon;
grant execute on function private.discovery_member_reads(uuid, uuid) to authenticated, service_role;

-- A lawyer of the firm: who may resolve a substantive objection or review a response.
create or replace function private.discovery_is_lawyer(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid()) and wm.role::text in ('owner', 'admin', 'attorney')
  );
$$;
revoke all on function private.discovery_is_lawyer(uuid) from public, anon;
grant execute on function private.discovery_is_lawyer(uuid) to authenticated, service_role;

-- ───────────────────────────── sets ─────────────────────────────
create table public.discovery_sets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  -- received: the other side served it on the firm's client, who owes the answers. served: the firm served it.
  direction text not null check (direction in ('received', 'served')),
  kind text not null check (kind in ('interrogatories', 'production', 'admissions', 'other')),
  title text not null check (length(btrim(title)) between 1 and 200),
  -- Who served it (received) or who it was served on (served).
  other_party text check (length(btrim(other_party)) between 1 and 200),
  served_on date,
  response_due_on date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, matter_id)
);
create index discovery_sets_matter_idx on public.discovery_sets (matter_id, created_at);
create index discovery_sets_workspace_idx on public.discovery_sets (workspace_id);
create index discovery_sets_created_by_idx on public.discovery_sets (created_by);

-- ───────────────────────────── items ─────────────────────────────
create table public.discovery_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  set_id uuid not null,
  -- A subpart names its request; a request names none. One level only.
  parent_id uuid,
  -- The request's number; a subpart carries its request's.
  number integer not null check (number between 1 and 9999),
  subpart text check (subpart ~ '^[a-z]{1,3}$'),
  body text not null check (length(btrim(body)) between 1 and 20000),
  assigned_to uuid references auth.users (id) on delete set null,
  -- This item's own deadline, when it differs from its request's or its set's.
  due_on date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((parent_id is null) = (subpart is null)),
  unique (id, set_id),
  unique (id, matter_id),
  foreign key (set_id, matter_id) references public.discovery_sets (id, matter_id) on delete cascade,
  foreign key (parent_id, set_id) references public.discovery_items (id, set_id) on delete cascade
);
create unique index discovery_items_number on public.discovery_items (set_id, number) where parent_id is null;
create unique index discovery_items_subpart on public.discovery_items (parent_id, subpart) where parent_id is not null;
create index discovery_items_set_idx on public.discovery_items (set_id, matter_id);
create index discovery_items_parent_idx on public.discovery_items (parent_id, set_id);
create index discovery_items_matter_idx on public.discovery_items (matter_id);
create index discovery_items_workspace_idx on public.discovery_items (workspace_id);
create index discovery_items_assigned_idx on public.discovery_items (assigned_to);
create index discovery_items_created_by_idx on public.discovery_items (created_by);

-- ───────────────────────────── responses, one version each ─────────────────────────────
create table public.discovery_response_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  item_id uuid not null,
  version integer not null check (version >= 1),
  body text not null check (length(btrim(body)) between 1 and 50000),
  served_on date,
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  unique (item_id, version),
  unique (id, item_id),
  foreign key (item_id, matter_id) references public.discovery_items (id, matter_id) on delete cascade
);
create index discovery_responses_item_idx on public.discovery_response_versions (item_id, matter_id);
create index discovery_responses_matter_idx on public.discovery_response_versions (matter_id);
create index discovery_responses_workspace_idx on public.discovery_response_versions (workspace_id);
create index discovery_responses_recorded_by_idx on public.discovery_response_versions (recorded_by);

-- ───────────────────────────── objections ─────────────────────────────
create table public.discovery_objections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  item_id uuid not null,
  ground text not null check (length(btrim(ground)) between 1 and 2000),
  -- Substantive (privilege, relevance, burden) rather than form (vague, compound): only an attorney resolves it.
  substantive boolean not null,
  raised_by uuid references auth.users (id) on delete set null,
  raised_at timestamptz not null default now(),
  outcome text check (outcome in ('withdrawn', 'stands', 'resolved')),
  outcome_note text check (length(btrim(outcome_note)) between 1 and 2000),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  -- The item's latest response version when it was resolved; none when it had no response yet.
  resolved_against_version integer,
  check ((outcome is null) = (resolved_at is null)),
  check (outcome is not null or outcome_note is null),
  foreign key (item_id, matter_id) references public.discovery_items (id, matter_id) on delete cascade
);
create index discovery_objections_item_idx on public.discovery_objections (item_id, matter_id);
create index discovery_objections_matter_idx on public.discovery_objections (matter_id);
create index discovery_objections_workspace_idx on public.discovery_objections (workspace_id);
create index discovery_objections_raised_by_idx on public.discovery_objections (raised_by);
create index discovery_objections_resolved_by_idx on public.discovery_objections (resolved_by);

-- ───────────────────────────── reviews ─────────────────────────────
-- An attorney's review of one response version. A newer version needs a new review.
create table public.discovery_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  item_id uuid not null,
  response_id uuid not null,
  version integer not null,
  note text check (length(btrim(note)) between 1 and 2000),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz not null default now(),
  foreign key (item_id, matter_id) references public.discovery_items (id, matter_id) on delete cascade,
  foreign key (response_id, item_id) references public.discovery_response_versions (id, item_id) on delete cascade
);
create index discovery_reviews_item_idx on public.discovery_reviews (item_id, matter_id);
create index discovery_reviews_response_idx on public.discovery_reviews (response_id, item_id);
create index discovery_reviews_matter_idx on public.discovery_reviews (matter_id);
create index discovery_reviews_workspace_idx on public.discovery_reviews (workspace_id);
create index discovery_reviews_reviewed_by_idx on public.discovery_reviews (reviewed_by);

-- ───────────────────────────── extensions ─────────────────────────────
-- A new deadline for a whole set (no item) or one item, with the one it replaced. The latest one counts.
create table public.discovery_extensions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  set_id uuid not null,
  item_id uuid,
  due_on date not null,
  prior_due_on date,
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  foreign key (set_id, matter_id) references public.discovery_sets (id, matter_id) on delete cascade,
  foreign key (item_id, set_id) references public.discovery_items (id, set_id) on delete cascade
);
create index discovery_extensions_set_idx on public.discovery_extensions (set_id, matter_id);
create index discovery_extensions_item_idx on public.discovery_extensions (item_id, set_id);
create index discovery_extensions_matter_idx on public.discovery_extensions (matter_id);
create index discovery_extensions_workspace_idx on public.discovery_extensions (workspace_id);
create index discovery_extensions_recorded_by_idx on public.discovery_extensions (recorded_by);

-- ───────────────────────────── production links ─────────────────────────────
-- A record from the matter's records store produced for an item, with its Bates range. Unlinking keeps the row.
create table public.discovery_production_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  item_id uuid not null,
  evidence_file_id uuid not null references public.evidence_files (id) on delete cascade,
  bates text check (length(btrim(bates)) between 1 and 100),
  linked_by uuid references auth.users (id) on delete set null,
  linked_at timestamptz not null default now(),
  unlinked_by uuid references auth.users (id) on delete set null,
  unlinked_at timestamptz,
  foreign key (item_id, matter_id) references public.discovery_items (id, matter_id) on delete cascade
);
create unique index discovery_links_once on public.discovery_production_links (item_id, evidence_file_id) where unlinked_at is null;
create index discovery_links_item_idx on public.discovery_production_links (item_id, matter_id);
create index discovery_links_matter_idx on public.discovery_production_links (matter_id);
create index discovery_links_workspace_idx on public.discovery_production_links (workspace_id);
create index discovery_links_file_idx on public.discovery_production_links (evidence_file_id);
create index discovery_links_linked_by_idx on public.discovery_production_links (linked_by);
create index discovery_links_unlinked_by_idx on public.discovery_production_links (unlinked_by);

-- ───────────────────────────── triggers ─────────────────────────────
-- A set: its firm comes from its matter, which the member must be able to read and which isn't deleted.
create or replace function private.check_discovery_set()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_ws uuid;
  matter_deleted timestamptz;
begin
  if tg_op = 'INSERT' then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id, m.deleted_at into matter_ws, matter_deleted from public.matters m where m.id = new.matter_id;
    if matter_ws is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    if matter_deleted is not null then
      raise exception 'nothing new is filed on a deleted matter' using errcode = 'check_violation';
    end if;
    new.workspace_id := matter_ws;
    new.created_at := now();
    if private.is_member_session() then
      new.created_by := (select auth.uid());
    end if;
  end if;
  return new;
end;
$$;
create trigger discovery_sets_check before insert on public.discovery_sets
  for each row execute function private.check_discovery_set();

-- An item: its matter and firm come from its set; a subpart takes its request's number, under a request that has no
-- response of its own (a request with subparts is answered through them). The assignee must be able to read the matter.
create or replace function private.check_discovery_item()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parent public.discovery_items;
  was_assigned uuid;
begin
  if tg_op = 'INSERT' then
    select s.matter_id, s.workspace_id into new.matter_id, new.workspace_id from public.discovery_sets s where s.id = new.set_id;
    if new.matter_id is null then
      raise exception 'discovery set not found' using errcode = 'foreign_key_violation';
    end if;
    perform private.refuse_unreadable_matter(new.matter_id);
    if new.parent_id is not null then
      select * into parent from public.discovery_items i where i.id = new.parent_id and i.set_id = new.set_id for update;
      if not found then
        raise exception 'request not found' using errcode = 'foreign_key_violation';
      end if;
      if parent.parent_id is not null then
        raise exception 'a subpart has no subparts' using errcode = 'check_violation';
      end if;
      if exists (select 1 from public.discovery_response_versions r where r.item_id = parent.id) then
        raise exception 'this request is already answered as a whole' using errcode = 'check_violation';
      end if;
      new.number := parent.number;
    end if;
    new.created_at := now();
    if private.is_member_session() then
      new.created_by := (select auth.uid());
    end if;
  end if;
  if tg_op = 'UPDATE' then
    was_assigned := old.assigned_to;
  end if;
  if new.assigned_to is not null and new.assigned_to is distinct from was_assigned
     and not private.discovery_member_reads(new.matter_id, new.assigned_to) then
    raise exception 'assign it to someone who can open the matter' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger discovery_items_check before insert or update on public.discovery_items
  for each row execute function private.check_discovery_item();

-- A response version: the next number for its item, recorded by whoever recorded it. Only an item with no subparts
-- takes a response.
create or replace function private.check_discovery_response()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item public.discovery_items;
begin
  select * into item from public.discovery_items i where i.id = new.item_id for update;
  if not found then
    raise exception 'item not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(item.matter_id);
  if exists (select 1 from public.discovery_items c where c.parent_id = item.id) then
    raise exception 'answer this request through its subparts' using errcode = 'check_violation';
  end if;
  new.matter_id := item.matter_id;
  new.workspace_id := item.workspace_id;
  new.version := coalesce((select max(r.version) from public.discovery_response_versions r where r.item_id = item.id), 0) + 1;
  new.recorded_at := now();
  if private.is_member_session() then
    new.recorded_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger discovery_responses_check before insert on public.discovery_response_versions
  for each row execute function private.check_discovery_response();

-- An objection is raised once and resolved once; a substantive one only by an attorney.
create or replace function private.check_discovery_objection()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select i.matter_id, i.workspace_id into new.matter_id, new.workspace_id from public.discovery_items i where i.id = new.item_id;
    if new.matter_id is null then
      raise exception 'item not found' using errcode = 'foreign_key_violation';
    end if;
    perform private.refuse_unreadable_matter(new.matter_id);
    new.raised_at := now();
    new.outcome := null;
    new.outcome_note := null;
    new.resolved_by := null;
    new.resolved_at := null;
    new.resolved_against_version := null;
    if private.is_member_session() then
      new.raised_by := (select auth.uid());
    end if;
    return new;
  end if;
  if old.outcome is not null then
    raise exception 'this objection is already resolved' using errcode = 'check_violation';
  end if;
  if new.outcome is null then
    raise exception 'choose how the objection was resolved' using errcode = 'check_violation';
  end if;
  if old.substantive and private.is_member_session() and not private.discovery_is_lawyer(old.workspace_id) then
    raise exception 'an attorney resolves a substantive objection' using errcode = 'insufficient_privilege';
  end if;
  new.resolved_at := now();
  new.resolved_against_version := (select max(r.version) from public.discovery_response_versions r where r.item_id = old.item_id);
  if private.is_member_session() then
    new.resolved_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger discovery_objections_check before insert or update on public.discovery_objections
  for each row execute function private.check_discovery_objection();

-- A review is an attorney's, of a response version of the item it names.
create or replace function private.check_discovery_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  resp public.discovery_response_versions;
begin
  select * into resp from public.discovery_response_versions r where r.id = new.response_id;
  if not found then
    raise exception 'response not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(resp.matter_id);
  if private.is_member_session() and not private.discovery_is_lawyer(resp.workspace_id) then
    raise exception 'an attorney reviews a response' using errcode = 'insufficient_privilege';
  end if;
  new.item_id := resp.item_id;
  new.matter_id := resp.matter_id;
  new.workspace_id := resp.workspace_id;
  new.version := resp.version;
  new.reviewed_at := now();
  if private.is_member_session() then
    new.reviewed_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger discovery_reviews_check before insert on public.discovery_reviews
  for each row execute function private.check_discovery_review();

-- The deadline an item or set has now: its latest extension, else its own date, else what it falls under.
create or replace function private.discovery_due(p_set uuid, p_item uuid)
returns date language sql stable security invoker set search_path = '' as $$
  with item as (select i.id, i.parent_id, i.due_on from public.discovery_items i where i.id = p_item),
       parent as (select p.id, p.due_on from public.discovery_items p where p.id = (select parent_id from item))
  select coalesce(
    (select e.due_on from public.discovery_extensions e where p_item is not null and e.item_id = p_item
     order by e.recorded_at desc, e.id desc limit 1),
    (select due_on from item),
    (select e.due_on from public.discovery_extensions e where e.item_id = (select id from parent)
     order by e.recorded_at desc, e.id desc limit 1),
    (select due_on from parent),
    (select e.due_on from public.discovery_extensions e where e.set_id = p_set and e.item_id is null
     order by e.recorded_at desc, e.id desc limit 1),
    (select s.response_due_on from public.discovery_sets s where s.id = p_set)
  );
$$;
revoke all on function private.discovery_due(uuid, uuid) from public, anon;
grant execute on function private.discovery_due(uuid, uuid) to authenticated, service_role;

create or replace function private.check_discovery_extension()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select s.matter_id, s.workspace_id into new.matter_id, new.workspace_id from public.discovery_sets s where s.id = new.set_id;
  if new.matter_id is null then
    raise exception 'discovery set not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(new.matter_id);
  new.prior_due_on := private.discovery_due(new.set_id, new.item_id);
  new.recorded_at := clock_timestamp();
  if private.is_member_session() then
    new.recorded_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger discovery_extensions_check before insert on public.discovery_extensions
  for each row execute function private.check_discovery_extension();

-- A production link: the record must be on the item's own matter, still filed, and readable by whoever links it.
-- Unlinking stamps who and when, once.
create or replace function private.check_discovery_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  file_matter uuid;
  file_removed timestamptz;
begin
  if tg_op = 'INSERT' then
    select i.matter_id, i.workspace_id into new.matter_id, new.workspace_id from public.discovery_items i where i.id = new.item_id;
    if new.matter_id is null then
      raise exception 'item not found' using errcode = 'foreign_key_violation';
    end if;
    perform private.refuse_unreadable_matter(new.matter_id);
    select f.matter_id, f.removed_at into file_matter, file_removed from public.evidence_files f where f.id = new.evidence_file_id;
    -- A record on another matter (walled or not) answers as one that doesn't exist.
    if file_matter is null or file_matter <> new.matter_id
       or ((select auth.uid()) is not null and not private.can_read_matter(file_matter)) then
      raise exception 'record not found' using errcode = 'foreign_key_violation';
    end if;
    if file_removed is not null then
      raise exception 'this record was removed' using errcode = 'check_violation';
    end if;
    new.linked_at := now();
    new.unlinked_at := null;
    new.unlinked_by := null;
    if private.is_member_session() then
      new.linked_by := (select auth.uid());
    end if;
    return new;
  end if;
  if old.unlinked_at is not null then
    raise exception 'this record is already unlinked' using errcode = 'check_violation';
  end if;
  new.unlinked_at := now();
  if private.is_member_session() then
    new.unlinked_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger discovery_links_check before insert or update on public.discovery_production_links
  for each row execute function private.check_discovery_link();

-- ───────────────────────────── row-level security ─────────────────────────────
-- Read and written with the matter. Only the columns a person may change are granted; a response, a review and an
-- extension are never changed or deleted, and nothing here is deleted by a member.
alter table public.discovery_sets enable row level security;
alter table public.discovery_items enable row level security;
alter table public.discovery_response_versions enable row level security;
alter table public.discovery_objections enable row level security;
alter table public.discovery_reviews enable row level security;
alter table public.discovery_extensions enable row level security;
alter table public.discovery_production_links enable row level security;

revoke all on public.discovery_sets, public.discovery_items, public.discovery_response_versions, public.discovery_objections,
  public.discovery_reviews, public.discovery_extensions, public.discovery_production_links from anon, authenticated;
grant select, insert on public.discovery_sets, public.discovery_items, public.discovery_response_versions,
  public.discovery_objections, public.discovery_reviews, public.discovery_extensions, public.discovery_production_links
  to authenticated;
grant update (title, other_party, served_on) on public.discovery_sets to authenticated;
grant update (body, assigned_to) on public.discovery_items to authenticated;
grant update (outcome, outcome_note) on public.discovery_objections to authenticated;
grant update (unlinked_at) on public.discovery_production_links to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['discovery_sets', 'discovery_items', 'discovery_response_versions', 'discovery_objections',
                           'discovery_reviews', 'discovery_extensions', 'discovery_production_links'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using ((select private.can_read_matter(matter_id)))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check ((select private.can_read_matter(matter_id)))', t);
  end loop;
  foreach t in array array['discovery_sets', 'discovery_items', 'discovery_objections', 'discovery_production_links'] loop
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using ((select private.can_read_matter(matter_id))) with check ((select private.can_read_matter(matter_id)))', t);
  end loop;
end;
$$;

-- ───────────────────────────── each item's state ─────────────────────────────
-- Read as the member (security_invoker), so the wall holds. `late`: still open past its deadline (the database's day).
create view public.discovery_item_status with (security_invoker = true) as
with leaf as (
  select i.id, i.set_id, i.matter_id, i.workspace_id, i.parent_id,
         private.discovery_due(i.set_id, i.id) as due_on,
         lv.latest_version,
         exists (select 1 from public.discovery_objections o where o.item_id = i.id and o.substantive and o.outcome is null) as disputed_here,
         exists (select 1 from public.discovery_reviews v where v.item_id = i.id and v.version = lv.latest_version) as reviewed
  from public.discovery_items i
  left join lateral (select max(r.version) as latest_version from public.discovery_response_versions r where r.item_id = i.id) lv on true
),
judged as (
  select l.*, l.latest_version is not null as answered,
         case when l.disputed_here then 'disputed'
              when l.latest_version is null then 'requested'
              when l.reviewed then 'reviewed'
              when l.latest_version > 1 then 'supplemented'
              else 'answered' end as own_state
  from leaf l
)
select j.id as item_id, j.set_id, j.matter_id, j.workspace_id, j.parent_id, j.due_on, j.latest_version,
       coalesce(k.n, 0) as subparts, coalesce(k.answered_n, 0) as subparts_answered,
       case when j.disputed_here or coalesce(k.disputed_n, 0) > 0 then 'disputed'
            when coalesce(k.n, 0) = 0 then j.own_state
            when k.answered_n = 0 then 'requested'
            when k.answered_n < k.n then 'partly_answered'
            when k.reviewed_n = k.n then 'reviewed'
            when k.supplemented_n > 0 then 'supplemented'
            else 'answered' end as state,
       case when coalesce(k.n, 0) = 0 then j.answered else k.answered_n = k.n end as answered,
       case when coalesce(k.n, 0) = 0 then not j.answered and j.due_on < current_date
            else k.late_n > 0 end as late
from judged j
left join lateral (
  select count(*)::int as n,
         count(*) filter (where c.answered)::int as answered_n,
         count(*) filter (where c.own_state = 'disputed')::int as disputed_n,
         count(*) filter (where c.own_state = 'reviewed')::int as reviewed_n,
         count(*) filter (where c.own_state = 'supplemented')::int as supplemented_n,
         count(*) filter (where not c.answered and c.due_on < current_date)::int as late_n
  from judged c where c.parent_id = j.id
) k on true;
revoke all on public.discovery_item_status from anon, authenticated;
grant select on public.discovery_item_status to authenticated;
