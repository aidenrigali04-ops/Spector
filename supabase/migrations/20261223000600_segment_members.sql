-- M1 Clients and matters (HubSpot), slice 4 (docs/phases/m1-clients-and-matters.md): adding many records
-- to a fixed segment, and taking them out, in one statement each. Security invoker: the segment rules
-- (a live record of its kind, a fixed and live segment, the firm's own) hold as for one record.

-- Adds the records not in the segment yet, and returns those: what Undo takes out again.
create or replace function public.add_segment_members(segment uuid, ids uuid[])
returns uuid[]
language plpgsql security invoker set search_path = '' as $$
declare
  added uuid[];
begin
  perform private.bulk_limit(cardinality(ids));
  with done as (
    insert into public.segment_members (segment_id, workspace_id, record_id)
    select s.id, s.workspace_id, r.id
      from public.segments s, (select distinct unnest(ids) as id) r
     where s.id = add_segment_members.segment
    on conflict (segment_id, record_id) do nothing
    returning record_id
  )
  select coalesce(array_agg(d.record_id), '{}') into added from done d;
  return added;
end;
$$;

-- Takes the named records out of the segment, and returns those it took out: what Undo puts back.
create or replace function public.remove_segment_members(segment uuid, ids uuid[])
returns uuid[]
language plpgsql security invoker set search_path = '' as $$
declare
  removed uuid[];
begin
  perform private.bulk_limit(cardinality(ids));
  with done as (
    delete from public.segment_members m
     where m.segment_id = remove_segment_members.segment and m.record_id = any(ids)
    returning m.record_id
  )
  select coalesce(array_agg(d.record_id), '{}') into removed from done d;
  return removed;
end;
$$;

revoke all on function public.add_segment_members(uuid, uuid[]), public.remove_segment_members(uuid, uuid[]) from public, anon;
grant execute on function public.add_segment_members(uuid, uuid[]), public.remove_segment_members(uuid, uuid[]) to authenticated, service_role;
