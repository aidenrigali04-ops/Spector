-- From the shell branch's 20261207001100_move_matter.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters, slice 3: moving a matter between stages, checking its conflicts, and the
-- history both leave. A matter opens only once its conflicts are cleared, after a search, and its
-- engagement is signed. That holds by every path: move_matter, a direct write, or the server.

-- ───────────────────────────── 1. a matter can be deleted ─────────────────────────────
-- The columns now, so every read and write here leaves deleted matters out. Deleting and restoring
-- (who and when, the 90 days, the audit) come with the matter's record.
alter table public.matters
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users (id);
create index matters_deleted_by_idx on public.matters (deleted_by) where deleted_by is not null;

-- Who deleted a matter is the database's word (as for clients and people), the 90-day restore holds, and
-- deleting and restoring are in the audit log, behind the matter's wall.
create trigger matters_stamp_deletion before update of deleted_at, deleted_by on public.matters
  for each row execute function private.stamp_deletion();
create trigger matters_check_deletion before update of deleted_at on public.matters
  for each row execute function private.check_deletion();
create trigger matters_audit_deletion after update of deleted_at on public.matters
  for each row execute function private.audit_deletion();

-- ───────────────────────────── 2. a search on record, and clearing it ─────────────────────────────
-- A conflict search is on record because one ran: its time and its hits are written only by
-- check_matter_conflicts, which says so for its own write. The server may write them (the seed).
-- Clearing is a judgment on a search, so it needs one. A check constraint can't say this: matters
-- cleared before searches were kept have no search on record, and a constraint would refuse every
-- later write to them. So the rule is on the change to Cleared.
-- Clearing conflicts (or finding one) and signing the engagement are a lawyer's calls: the firm's owners,
-- admins and attorneys. Anyone who can read the matter may run the search, which puts it In review. The
-- search's marker (spector.conflicts_search) is a setting any caller can set, so it never lets a non-lawyer
-- set any other status: with or without it, only In review is theirs to write.
create or replace function private.guard_matter_conflicts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and not private.can_create_in_firm(new.workspace_id) and (
       (tg_op = 'INSERT' and (new.conflicts_status <> 'not_started' or new.engagement_status = 'signed'))
       or (tg_op = 'UPDATE' and (
         (new.conflicts_status is distinct from old.conflicts_status
          and not (new.conflicts_status = 'in_review'
                   and coalesce(current_setting('spector.conflicts_search', true), '') <> ''))
         or (new.engagement_status is distinct from old.engagement_status
             and 'signed' in (new.engagement_status, old.engagement_status))))) then
    raise exception 'Only the firm''s attorneys, admins and owners clear conflicts or sign an engagement.'
      using errcode = '42501';
  end if;
  if auth.uid() is not null and coalesce(current_setting('spector.conflicts_search', true), '') = ''
     and ((tg_op = 'INSERT' and (new.conflicts_checked_at is not null or new.conflicts_hits <> '[]'::jsonb))
       or (tg_op = 'UPDATE' and (new.conflicts_checked_at is distinct from old.conflicts_checked_at
                                 or new.conflicts_hits is distinct from old.conflicts_hits))) then
    raise exception 'A conflict search is recorded only by running one.' using errcode = '42501';
  end if;
  if new.conflicts_status = 'cleared' and new.conflicts_checked_at is null
     and (tg_op = 'INSERT' or old.conflicts_status is distinct from 'cleared') then
    raise exception 'Conflicts are cleared only after a conflict search.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_matter_conflicts() from public, anon, authenticated;

create trigger matters_guard_conflicts
  before insert or update on public.matters
  for each row execute function private.guard_matter_conflicts();

-- ───────────────────────────── 3. opening needs both ─────────────────────────────
-- After the row is placed, so it sees the status its stage gives it, whatever the write named.
create or replace function private.guard_matter_opening()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open')
     and (new.conflicts_status <> 'cleared' or new.engagement_status <> 'signed') then
    raise exception 'A matter opens only after its conflicts are cleared and its engagement is signed.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.guard_matter_opening() from public, anon, authenticated;

create trigger matters_guard_opening
  after insert or update on public.matters
  for each row execute function private.guard_matter_opening();

-- ───────────────────────────── 4. the audit log ─────────────────────────────
-- A matter added in intake was added, not opened: it opens when it enters Open. Each conflict
-- search is kept with what it searched and what it found, and each clearing with the hits it cleared.
create or replace function private.audit_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  hit_count integer;
  search jsonb;
begin
  -- Creation is logged by the applied trigger (matter_created).
  if tg_op = 'INSERT' then
    return null;
  end if;

  if new.status is distinct from old.status then
    perform private.audit(new.workspace_id, 'matter.status_changed',
      format('Moved %s from %s to %s', new.name, old.status, new.status),
      'matter', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;

  if new.conflicts_checked_at is not null and new.conflicts_checked_at is distinct from old.conflicts_checked_at then
    hit_count := jsonb_array_length(new.conflicts_hits);
    search := nullif(current_setting('spector.conflicts_search', true), '')::jsonb;
    perform private.audit(new.workspace_id, 'matter.conflicts_checked',
      format('Checked conflicts for %s (%s): %s', new.name, new.number,
        case hit_count when 0 then 'no possible conflicts' when 1 then '1 possible conflict'
          else hit_count || ' possible conflicts' end),
      'matter', new.id::text,
      jsonb_build_object('hits', new.conflicts_hits, 'checked_at', new.conflicts_checked_at)
        || case when search is null then '{}'::jsonb else jsonb_build_object('queries', search -> 'queries') end);
  end if;

  if new.conflicts_status = 'cleared' and old.conflicts_status is distinct from 'cleared' then
    perform private.audit(new.workspace_id, 'matter.conflicts_cleared',
      format('Cleared conflicts for %s (%s)', new.name, new.number),
      'matter', new.id::text,
      jsonb_build_object('hits', new.conflicts_hits, 'checked_at', new.conflicts_checked_at));
  end if;
  return null;
end;
$$;

-- ───────────────────────────── 5. the matter's history ─────────────────────────────
-- Every tracked property, the new ones too. A move between stages is a change of intake_stage_id or
-- work_stage_id, and the timeline reads it from here.
drop trigger matters_property_history on public.matters;
create trigger matters_property_history
  after update on public.matters
  for each row execute function private.record_property_changes(
    'matter', 'client_id', 'number', 'name', 'practice_area', 'status', 'lead_id', 'opened_on', 'closed_on',
    'jurisdiction', 'fee_terms', 'originating_id', 'conflicts_status', 'engagement_status',
    'intake_stage_id', 'work_stage_id');

-- ───────────────────────────── 6. moving a matter ─────────────────────────────
-- What a board does when a card is dropped in a stage. It answers, rather than raises, each reason
-- a move can't happen, in the order a person can act on them:
--   missing    the matter is gone, deleted, or not the caller's to see
--   stale      the stage is gone, or in a pipeline this matter isn't in
--   changed    the matter isn't where the caller saw it: where it is, who moved it and when
--   not_ready  it can't open yet: its conflicts aren't cleared, or its engagement isn't signed
--   required   the stage needs properties the matter doesn't have yet
-- A matter already in the stage asked for has moved: someone made the same move first.
create or replace function public.move_matter(target uuid, to_stage uuid, expected_stage uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  dest record;
  is_work boolean;
  where_now uuid;
  tracked text;
  blockers text[];
  needed text[];
  last_by text;
  last_at timestamptz;
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'missing');
  end if;

  select s.id, s.name, s.kind, s.required, p.kind as pipeline_kind, p.practice_area into dest
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id
  where s.id = to_stage and s.workspace_id = matter_row.workspace_id;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;
  if dest.pipeline_kind = 'work'
     and (matter_row.status <> 'open'
          or private.fold(dest.practice_area) is distinct from private.fold(btrim(matter_row.practice_area))) then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;

  is_work := dest.pipeline_kind = 'work';
  where_now := case when is_work then matter_row.work_stage_id else matter_row.intake_stage_id end;
  tracked := case when is_work then 'work_stage_id' else 'intake_stage_id' end;
  if where_now is not distinct from to_stage then
    return jsonb_build_object('moved', true);
  end if;
  if where_now is distinct from expected_stage then
    select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
    from public.property_changes pc
    left join public.profiles p on p.id = pc.changed_by
    where pc.object = 'matter' and pc.record_id = target and pc.property = tracked
    order by pc.changed_at desc, pc.id desc
    limit 1;
    return jsonb_build_object('moved', false, 'reason', 'changed',
      'stage', (select jsonb_build_object('id', s.id, 'name', s.name) from public.pipeline_stages s where s.id = where_now),
      'by', last_by, 'at', last_at);
  end if;

  if dest.kind = 'open' then
    blockers := array_remove(array[
      case when matter_row.conflicts_status <> 'cleared' then 'conflicts' end,
      case when matter_row.engagement_status <> 'signed' then 'engagement' end
    ], null);
    if cardinality(blockers) > 0 then
      return jsonb_build_object('moved', false, 'reason', 'not_ready', 'blockers', to_jsonb(blockers));
    end if;
  end if;

  -- In the order the app lists the properties, whatever order the stage keeps them in.
  select coalesce(array_agg(r order by array_position(
           array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'], r)), '{}')
  into needed
  from unnest(dest.required) r
  where case r
    when 'practice_area' then nullif(btrim(matter_row.practice_area), '') is null
    when 'jurisdiction' then nullif(btrim(matter_row.jurisdiction), '') is null
    when 'fee_terms' then matter_row.fee_terms is null
    when 'lead_id' then matter_row.lead_id is null
    when 'originating_id' then matter_row.originating_id is null
    else false
  end;
  if cardinality(needed) > 0 then
    return jsonb_build_object('moved', false, 'reason', 'required', 'missing', to_jsonb(needed));
  end if;

  if is_work then
    update public.matters t set work_stage_id = to_stage where t.id = target;
  else
    update public.matters t set intake_stage_id = to_stage where t.id = target;
  end if;
  return jsonb_build_object('moved', true);
end;
$$;

revoke all on function public.move_matter(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_matter(uuid, uuid, uuid) to anon, authenticated, service_role;

-- ───────────────────────────── 7. checking a matter's conflicts ─────────────────────────────
-- Searches the client's name and each party whose interests can cross the firm's other work: adverse
-- parties, opposing and co-counsel, related parties. Witnesses, experts and the client's own people
-- aren't searched. A hit on this matter, or on its own client's record, isn't a conflict. A record
-- found by more than one name is kept once, under the first name that found it. Each hit says which
-- name found it (query) and that name's place on this matter (as). The matter goes to In review.
create or replace function public.check_matter_conflicts(target uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  asked jsonb;
  result_hits jsonb;
  checked timestamptz := now();
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('checked', false, 'reason', 'missing');
  end if;

  with names as (
    select 0::bigint as ord, c.name as query, 'client'::text as role_as
    from public.clients c
    where c.id = matter_row.client_id
    union all
    select row_number() over (order by mp.created_at, mp.id),
           coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization),
           mp.role::text
    from public.matter_parties mp
    left join public.people pe on pe.id = mp.person_id
    left join public.clients c on c.id = mp.client_id
    where mp.matter_id = matter_row.id
      and mp.role in ('adverse_party', 'opposing_counsel', 'co_counsel', 'related_party')
  ),
  matched as (
    select n.ord, h.n as rank, h.kind, h.record_id, h.matter_id, h.role,
           (to_jsonb(h) - 'n') || jsonb_build_object('query', n.query, 'as', n.role_as) as hit
    from names n
    cross join lateral public.conflict_search(n.query, matter_row.workspace_id)
      with ordinality as h (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, n)
    where h.matter_id is distinct from matter_row.id
      and not (h.kind = 'client' and h.record_id = matter_row.client_id and h.matter_id is null)
  ),
  kept as (
    select distinct on (x.kind, x.record_id, x.matter_id, x.role) x.ord, x.rank, x.hit
    from matched x
    order by x.kind, x.record_id, x.matter_id, x.role, x.ord, x.rank
  )
  select coalesce((select jsonb_agg(k.hit order by k.ord, k.rank) from kept k), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('query', n.query, 'as', n.role_as) order by n.ord) from names n), '[]'::jsonb)
  into result_hits, asked;

  -- The search's own write, and what the audit log keeps of it.
  perform set_config('spector.conflicts_search', jsonb_build_object('queries', asked)::text, true);
  update public.matters t
  set conflicts_status = 'in_review', conflicts_checked_at = checked, conflicts_hits = result_hits
  where t.id = target;
  perform set_config('spector.conflicts_search', '', true);

  return jsonb_build_object('checked', true, 'hits', result_hits, 'checked_at', checked);
end;
$$;

revoke all on function public.check_matter_conflicts(uuid) from public, anon;
grant execute on function public.check_matter_conflicts(uuid) to anon, authenticated, service_role;

-- ───────────────────────────── 8. editing a matter's properties ─────────────────────────────
-- The same compare-and-set as a client's or a person's. A matter's status and stages aren't here:
-- they move through move_matter, which knows what a stage needs.
create or replace function public.update_property(
  target_object text,
  target_id uuid,
  property text,
  expected jsonb,
  value jsonb
)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text;
  -- What the person saw, and what they want. A missing value is JSON null, as to_jsonb writes it.
  seen jsonb := coalesce(expected, 'null'::jsonb);
  wanted jsonb := coalesce(value, 'null'::jsonb);
  ws uuid;
  hits jsonb;
  saved jsonb;
  now_holds jsonb;
  touched integer;
  last_by text;
  last_at timestamptz;
begin
  if target_object = 'client' and update_property.property in ('name', 'email', 'phone', 'status', 'responsible_id',
       'originating_id', 'practice_area', 'domain', 'industry', 'address', 'source', 'ai_consent', 'client_since') then
    tbl := 'clients';
  elsif target_object = 'person' and update_property.property in ('first_name', 'last_name', 'email', 'phone', 'title',
       'company', 'client_roles') then
    tbl := 'people';
  elsif target_object = 'matter' and update_property.property in ('name', 'number', 'practice_area', 'jurisdiction',
       'fee_terms', 'lead_id', 'originating_id', 'engagement_status', 'conflicts_status') then
    tbl := 'matters';
  else
    raise exception 'Only a listed property of a client, a person or a matter can be edited here' using errcode = '22023';
  end if;

  -- A record the person can't see, or a deleted one, can't be edited. Both answer the same way.
  execute format('select t.workspace_id from public.%I t where t.id = $1 and t.deleted_at is null', tbl)
    into ws using target_id;
  if ws is null then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;

  -- A new name for a client is checked for conflicts as it's saved. The rename's audit event keeps
  -- the search (see private.audit_client_rename); the client itself isn't a conflict.
  if tbl = 'clients' and update_property.property = 'name' and jsonb_typeof(wanted) = 'string' then
    select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into hits
    from public.conflict_search(wanted #>> '{}', ws) h
    where not (h.kind = 'client' and h.record_id = target_id);
    perform set_config('spector.conflict_check',
      jsonb_build_object('query', btrim(wanted #>> '{}'), 'hits', hits)::text, true);
  end if;

  -- One statement: the check and the write can't be split by someone else's save.
  execute format(
    'update public.%1$I t set %2$I = r.%2$I
       from jsonb_populate_record(null::public.%1$I, $1) r
      where t.id = $2 and t.deleted_at is null and (to_jsonb(t) -> %3$L) = $3
      returning to_jsonb(t) -> %3$L',
    tbl, update_property.property, update_property.property)
  into saved
  using jsonb_build_object(update_property.property, wanted), target_id, seen;
  get diagnostics touched = row_count;
  perform set_config('spector.conflict_check', '', true);

  if touched = 1 then
    return jsonb_build_object('saved', true, 'value', saved)
      || case when hits is null then '{}'::jsonb else jsonb_build_object('conflicts', hits) end;
  end if;

  -- Not saved: someone changed it first, or the record went away a moment ago.
  execute format('select to_jsonb(t) -> %L from public.%I t where t.id = $1 and t.deleted_at is null',
    update_property.property, tbl)
  into now_holds using target_id;
  get diagnostics touched = row_count;
  if touched = 0 then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;

  -- What the person wanted already holds: someone chose the same, or an earlier try went through
  -- and its answer was lost. That is saved, not a conflict.
  if now_holds = wanted then
    return jsonb_build_object('saved', true, 'value', now_holds);
  end if;

  select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
  from public.property_changes pc
  left join public.profiles p on p.id = pc.changed_by
  where pc.object = target_object and pc.record_id = target_id and pc.property = update_property.property
  order by pc.changed_at desc, pc.id desc
  limit 1;

  return jsonb_build_object('saved', false, 'reason', 'changed', 'value', now_holds, 'by', last_by, 'at', last_at);
end;
$$;

-- ───────────────────────────── 9. the timeline of a matter ─────────────────────────────
-- A matter's timeline is what's logged on it: its notes, calls and meetings, completed tasks and
-- filed email, and its moves between stages. A client's timeline shows its matters' moves too.
-- A move's key is its place in the history, so moves made at one moment keep their order.
create or replace function public.timeline(
  target_object text,
  target_id uuid,
  kinds text[] default null,
  by_member uuid default null,
  before_at timestamptz default null,
  before_key text default null,
  size integer default 50,
  pinned_only boolean default false
)
returns table (
  key text,
  kind text,
  id uuid,
  at timestamptz,
  by_id uuid,
  by_name text,
  title text,
  body text,
  matter_id uuid,
  matter_number text,
  person_id uuid,
  data jsonb,
  pinned boolean
)
language sql stable security invoker set search_path = '' as $$
  with items as (
    select a.kind::text as kind, a.id::text as ref, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}'))) as data
    from public.activities a
    where a.deleted_at is null
      and ((target_object = 'client' and a.client_id = target_id)
        or (target_object = 'person' and a.person_id = target_id)
        or (target_object = 'matter' and a.matter_id = target_id))
    union all
    select 'task', t.id::text, t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id)
        or (target_object = 'person' and t.person_id = target_id)
        or (target_object = 'matter' and t.matter_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id::text, m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
           jsonb_build_object(
             'messages', counted.n,
             'last_from', coalesce(nullif(last.from_name, ''), last.from_address, ''),
             'last_inbound', coalesce(last.direction::text = 'inbound', false)
           )
    from public.mail_threads m
    join public.mailboxes b on b.id = m.mailbox_id
    cross join lateral (select count(*)::int as n from public.mail_messages x where x.thread_id = m.id) counted
    left join lateral (
      select x.direction, x.from_name, x.from_address, x.body_text
      from public.mail_messages x where x.thread_id = m.id
      order by x.sent_at desc limit 1
    ) last on true
    where (target_object = 'client' and m.client_id = target_id)
       or (target_object = 'matter' and m.matter_id = target_id)
    union all
    -- A move between stages. A matter placed in its first work stage as it opens hasn't moved there:
    -- its move to Open says so. Its id is the matter's, for opening it.
    select 'stage', lpad(pc.id::text, 19, '0'), sm.id, pc.changed_at, pc.changed_by,
           'Moved to ' || coalesce(ts.name, 'a stage since removed'), '', sm.id, null::uuid,
           jsonb_build_object('from', fs.name, 'to', ts.name, 'pipeline', tp.name,
             'matter_number', sm.number, 'matter_name', sm.name)
    from public.property_changes pc
    join public.matters sm on sm.id = pc.record_id
    left join public.pipeline_stages ts on ts.id::text = pc.new_value #>> '{}'
    left join public.pipelines tp on tp.id = ts.pipeline_id
    left join public.pipeline_stages fs on fs.id::text = pc.old_value #>> '{}'
    where pc.object = 'matter'
      and jsonb_typeof(pc.new_value) = 'string'
      and (pc.property = 'intake_stage_id' or (pc.property = 'work_stage_id' and jsonb_typeof(pc.old_value) = 'string'))
      and sm.deleted_at is null
      and ((target_object = 'matter' and sm.id = target_id) or (target_object = 'client' and sm.client_id = target_id))
  ),
  keyed as (
    select i.kind || ':' || i.ref as key, i.* from items i
  ),
  pin as (
    select rp.activity_id from public.record_pins rp where rp.object = target_object and rp.record_id = target_id
  )
  select k.key, k.kind, k.id, k.at, k.by_id,
         case when k.by_id is null then null else coalesce(nullif(p.display_name, ''), p.email, 'Former member') end,
         k.title, k.body, k.matter_id, mt.number, k.person_id, k.data,
         k.kind = 'note' and k.id in (select pin.activity_id from pin)
  from keyed k
  left join public.profiles p on p.id = k.by_id
  left join public.matters mt on mt.id = k.matter_id
  where (kinds is null or k.kind = any (kinds))
    and (by_member is null or k.by_id = by_member)
    and (before_at is null or (k.at, k.key) < (before_at, before_key))
    and (not pinned_only or (k.kind = 'note' and k.id in (select pin.activity_id from pin)))
  order by k.at desc, k.key desc
  limit least(greatest(coalesce(size, 50), 1), 200)
$$;
