-- M1 Clients and matters (HubSpot), slice 3, task 25 (docs/phases/m1-clients-and-matters.md): admins
-- edit a pipeline's stages, as in HubSpot's pipeline editor. One save adds, renames, reorders and
-- removes stages and sets when each one stalls and what it requires. A removed stage's matters move to
-- the stage the admin picks for them. Open and Closed stay where they are: last, and named as they are.
--
-- Walls hold. The save runs as the database, so it counts and names only the matters the admin can read:
-- an admin outside a walled matter's team learns nothing of it from the editor. A walled matter in a
-- removed stage still moves: to the stage picked, or to the first stage kept when it can't go there.
-- The audit line is written as main's are, from a trigger on the save's own write (the pipeline's
-- updated_at, which only the database sets), with what the save hands it.

create or replace function public.save_pipeline(pipeline uuid, expected_updated_at timestamptz, stages jsonb, moves jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  canonical constant text[] := array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'];
  ws uuid;
  p public.pipelines;
  given text[];
  before jsonb;
  s record;
  e record;
  dest public.pipeline_stages;
  live integer;
  unready integer;
  needs jsonb := '[]'::jsonb;
  draft uuid;
  draft_name text;
  req text[];
  pos integer := 0;
  kept uuid[] := '{}';
  added text[] := '{}';
  renamed jsonb := '[]'::jsonb;
  removed jsonb := '[]'::jsonb;
  last_by text;
  last_at timestamptz;
begin
  -- Only the firm's owners and admins edit its pipelines; another firm's isn't there at all.
  select t.workspace_id into ws from public.pipelines t where t.id = pipeline;
  if not found or not private.is_workspace_admin(ws) then
    return jsonb_build_object('saved', false, 'reason', 'forbidden');
  end if;
  moves := coalesce(moves, '{}'::jsonb);
  if jsonb_typeof(stages) is distinct from 'array' or jsonb_typeof(moves) <> 'object' then
    raise exception 'The stages are a list, and the moves say where each removed stage''s matters go.' using errcode = '22023';
  end if;
  -- One save at a time.
  select * into p from public.pipelines t where t.id = pipeline for update;

  select coalesce(array_agg(x.value ->> 'id'), '{}') into given
  from jsonb_array_elements(stages) x where x.value ->> 'id' is not null;
  if cardinality(given) <> (select count(distinct g) from unnest(given) g) then
    raise exception 'Each stage is listed once.' using errcode = '22023';
  end if;

  -- Someone saved since this editor opened, or removed a stage it still shows: say who, and when.
  if p.updated_at is distinct from expected_updated_at
     or exists (select 1 from unnest(given) g
                where not exists (select 1 from public.pipeline_stages t where t.pipeline_id = pipeline and t.id::text = g)) then
    select a.actor_label, a.at into last_by, last_at
    from public.audit_events a
    where a.workspace_id = ws and a.action = 'pipeline.stages_edited' and a.target_id = pipeline::text
    order by a.id desc
    limit 1;
    return jsonb_build_object('saved', false, 'reason', 'changed', 'by', last_by, 'at', last_at);
  end if;

  if not exists (
    select 1 from jsonb_array_elements(stages) x
    where x.value ->> 'id' is null
       or exists (select 1 from public.pipeline_stages t where t.id::text = x.value ->> 'id' and t.kind = 'active')) then
    raise exception 'A pipeline keeps at least one stage before Open.' using errcode = '23514';
  end if;

  -- Where each removed stage's matters go: a stage this save keeps. Only the live matters the admin can
  -- read are counted; the rest move without a word. A matter that can't open stays out of Open, however
  -- it would get there.
  for s in
    select t.id, t.name from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.kind = 'active' and not (t.id::text = any (given))
    order by t.position
  loop
    select count(*) into live from public.matters m
    where m.workspace_id = ws and m.deleted_at is null
      and s.id = case p.kind when 'work' then m.work_stage_id else m.intake_stage_id end
      and private.can_read_matter(m.id);
    select t.* into dest from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.id::text = moves ->> s.id::text and (t.kind <> 'active' or t.id::text = any (given));
    if live > 0 and dest.id is null then
      needs := needs || jsonb_build_object('id', s.id, 'name', s.name, 'matters', live);
    elsif live > 0 and dest.kind = 'open' then
      select count(*) into unready from public.matters m
      where m.workspace_id = ws and m.deleted_at is null and m.intake_stage_id = s.id
        and (m.conflicts_status <> 'cleared' or m.engagement_status <> 'signed')
        and private.can_read_matter(m.id);
      if unready > 0 then
        return jsonb_build_object('saved', false, 'reason', 'not_ready', 'id', s.id, 'stage', s.name, 'matters', unready);
      end if;
    end if;
  end loop;
  if jsonb_array_length(needs) > 0 then
    return jsonb_build_object('saved', false, 'reason', 'needs_destination', 'stages', needs);
  end if;

  -- Every stage steps aside from its name first, so names can trade places in one save.
  select jsonb_object_agg(t.id, t.name) into before from public.pipeline_stages t where t.pipeline_id = pipeline;
  update public.pipeline_stages t set name = t.id::text where t.pipeline_id = pipeline and t.kind = 'active';

  for e in select x.value as v from jsonb_array_elements(stages) with ordinality x order by x.ordinality loop
    req := array(select jsonb_array_elements_text(coalesce(e.v -> 'required', '[]'::jsonb)));
    if not (req <@ canonical) then
      raise exception 'A stage requires only properties a matter has.' using errcode = '22023';
    end if;
    -- Kept in the order the app lists them.
    req := array(select c.r from unnest(canonical) with ordinality c(r, o) where c.r = any (req) order by c.o);
    draft := (e.v ->> 'id')::uuid;
    draft_name := btrim(e.v ->> 'name');
    if draft is not null and (select t.kind from public.pipeline_stages t where t.id = draft) <> 'active' then
      -- Open and Closed: only what they require changes.
      update public.pipeline_stages t set required = req where t.id = draft;
      continue;
    end if;
    if draft is null then
      insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, kind, stalled_after_days, required)
      values (ws, pipeline, draft_name, pos, 'active', (e.v ->> 'stalled_after_days')::integer, req)
      returning id into draft;
      added := added || draft_name;
    else
      update public.pipeline_stages t
      set name = draft_name, position = pos, stalled_after_days = (e.v ->> 'stalled_after_days')::integer, required = req
      where t.id = draft;
      if before ->> draft::text is distinct from draft_name then
        renamed := renamed || jsonb_build_object('from', before ->> draft::text, 'to', draft_name);
      end if;
    end if;
    kept := kept || draft;
    pos := pos + 1;
  end loop;

  -- The removed stages' matters move, and then the stages go. A deleted matter goes with the others,
  -- or to the first stage when it was alone there or can't open.
  for s in
    select t.id from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.kind = 'active' and not (t.id = any (kept))
  loop
    select t.* into dest from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.id::text = moves ->> s.id::text and (t.kind <> 'active' or t.id = any (kept));
    if p.kind = 'work' then
      update public.matters m set work_stage_id = coalesce(dest.id, kept[1])
      where m.workspace_id = ws and m.work_stage_id = s.id;
    else
      update public.matters m
      set intake_stage_id = case
        when dest.id is not null and (dest.kind <> 'open' or (m.conflicts_status = 'cleared' and m.engagement_status = 'signed')) then dest.id
        else kept[1]
      end
      where m.workspace_id = ws and m.intake_stage_id = s.id;
    end if;
    removed := removed || jsonb_build_object('name', before ->> s.id::text, 'moved_to', dest.name);
    delete from public.pipeline_stages t where t.id = s.id;
  end loop;

  -- Open, then Closed, end the intake pipeline.
  update public.pipeline_stages t set position = pos + case t.kind when 'open' then 0 else 1 end
  where t.pipeline_id = pipeline and t.kind <> 'active';
  -- The save's own write, and what the audit line keeps of it (private.audit_stages_edited).
  perform set_config('spector.stages_edited',
    jsonb_build_object('added', to_jsonb(added), 'renamed', renamed, 'removed', removed)::text, true);
  update public.pipelines t set updated_at = now() where t.id = pipeline;
  perform set_config('spector.stages_edited', '', true);

  -- The pipeline's shape is checked now, so a bad save is refused here and not at commit.
  set constraints public.pipeline_stages_position_key, public.pipeline_stages_shape, public.pipelines_shape immediate;
  set constraints public.pipeline_stages_position_key, public.pipeline_stages_shape, public.pipelines_shape deferred;
  return jsonb_build_object('saved', true);
end;
$$;

revoke all on function public.save_pipeline(uuid, timestamptz, jsonb, jsonb) from public, anon;
grant execute on function public.save_pipeline(uuid, timestamptz, jsonb, jsonb) to authenticated, service_role;

-- Every save of a pipeline's stages, as save_pipeline hands it over. Only the database sets a pipeline's
-- updated_at (members may change its name alone), so a member can't write this line any other way.
create or replace function private.audit_stages_edited()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  edited jsonb := nullif(current_setting('spector.stages_edited', true), '')::jsonb;
begin
  if edited is null then
    return null;
  end if;
  perform set_config('spector.stages_edited', '', true);
  perform private.audit(new.workspace_id, 'pipeline.stages_edited', format('Edited the stages of %s', new.name),
    'pipeline', new.id::text, edited);
  return null;
end;
$$;

revoke all on function private.audit_stages_edited() from public;

create trigger pipelines_audit_stages_edited
  after update of updated_at on public.pipelines
  for each row execute function private.audit_stages_edited();
