-- M1 Clients and matters, slice 3's review.
--
-- 1. A deleted matter comes back as it was. An open matter whose conflicts went back to review while it
--    was open (a party joined it) is still open: restoring it doesn't open it, so opening's guard is
--    not asked again.
-- 2. A party is who it was added as, on the matter it was added to. A member changes its role and its
--    note, takes it off and puts it back; never who it is or which matter it's on. Someone else in a
--    party's place would be a name the last conflict search never saw.
-- 3. A deleted matter's parties stay as they were until it's restored: still in the conflict search,
--    marked, and not added to, changed, taken off or put back. The server's writes are taken as they are.
-- 4. A matter's creator, client and firm stay what they were, as a client's and a person's do. That
--    guard is already in place (private.check_matter_client), so nothing is added here.
-- 5. Opening a matter puts it in the first stage of its practice area's pipeline, so opening asks for
--    what that stage requires as well as what Open does.

-- ───────────────────────────── 1. restoring isn't opening ─────────────────────────────
-- As in move_matter, before deletion's restore clause.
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

-- ───────────────────────────── 2. a party is who it was added as ─────────────────────────────
revoke update on public.matter_parties from authenticated;
grant update (role, note, removed_at) on public.matter_parties to authenticated;

-- ───────────────────────────── 3. a deleted matter's parties stay as they were ─────────────────────────────
-- A party of a deleted matter isn't there to update: changing its role answers missing, and taking it
-- off or putting it back changes nothing, as for a party that's gone.
create policy matter_parties_insert_on_live_matter on public.matter_parties as restrictive for insert to authenticated
  with check (exists (select 1 from public.matters m where m.id = matter_parties.matter_id and m.deleted_at is null));
create policy matter_parties_update_on_live_matter on public.matter_parties as restrictive for update to authenticated
  using (exists (select 1 from public.matters m where m.id = matter_parties.matter_id and m.deleted_at is null));

-- ───────────────────────────── 4. a matter's creator and client ─────────────────────────────
-- Main's private.check_matter_client (20261206300000) already refuses a new creator, client or firm.
-- So a new client never needs its conflicts reopened.

-- ───────────────────────────── 5. opening asks for the first work stage's properties ─────────────────────────────
-- As in move_matter, with what the first stage of the matter's practice area requires added to Open's.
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
  first_work text[];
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
    -- Where opening puts it, as place_matter does.
    select s.required into first_work
    from public.pipelines p
    join public.pipeline_stages s on s.pipeline_id = p.id
    where p.workspace_id = matter_row.workspace_id and p.kind = 'work'
      and private.fold(p.practice_area) = private.fold(btrim(matter_row.practice_area))
    order by s.position
    limit 1;
  end if;

  -- In the order the app lists the properties, whatever order the stages keep them in.
  select coalesce(array_agg(r order by array_position(
           array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'], r)), '{}')
  into needed
  from (select unnest(dest.required) union select unnest(coalesce(first_work, '{}'))) asked (r)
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
