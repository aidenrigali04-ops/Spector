-- From the shell branch's 20261207000500_update_property.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: edit a client's or a person's property in place, without overwriting a change you
-- didn't see.
--
-- The app sends the value the person saw along with the new one. The save goes through only while
-- the property still holds what they saw. The check is per property, not per record, so Marcus
-- changing Practice area doesn't block Rachel's change to Status. Otherwise nothing is saved, and
-- the answer says who changed it, when, and to what.
--
-- Only the properties a person edits by hand are listed. Ids, the firm, who created or deleted a
-- record, and a person's client (Add person and Remove do that) aren't. Every rename of a client
-- keeps the conflict search on its new name in the audit log, however it was made.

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
  else
    raise exception 'Only a listed property of a client or a person can be edited here' using errcode = '22023';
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

  select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
  from public.property_changes pc
  left join public.profiles p on p.id = pc.changed_by
  where pc.object = target_object and pc.record_id = target_id and pc.property = update_property.property
  order by pc.changed_at desc, pc.id desc
  limit 1;

  return jsonb_build_object('saved', false, 'reason', 'changed', 'value', now_holds, 'by', last_by, 'at', last_at);
end;
$$;

revoke all on function public.update_property(text, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.update_property(text, uuid, text, jsonb, jsonb) to anon, authenticated, service_role;

-- Every rename of a client, with the conflict search on the new name as evidence. update_property
-- hands over the search it ran as the person; a rename made any other way gets its own, run here.
create or replace function private.audit_client_rename()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  given jsonb := nullif(current_setting('spector.conflict_check', true), '')::jsonb;
  evidence jsonb;
begin
  if given is not null and given ->> 'query' = btrim(new.name) then
    evidence := given;
  else
    select jsonb_build_object('query', btrim(new.name), 'hits', coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb)) into evidence
    from public.conflict_search(new.name, new.workspace_id) h
    where not (h.kind = 'client' and h.record_id = new.id);
  end if;
  perform private.audit(new.workspace_id, 'client.renamed', format('Renamed the client %s to %s', old.name, new.name),
    'client', new.id::text, jsonb_build_object('from', old.name, 'to', new.name, 'conflict_check', evidence));
  return null;
end;
$$;

revoke all on function private.audit_client_rename() from public;

create trigger clients_audit_rename
  after update of name on public.clients
  for each row when (old.name is distinct from new.name)
  execute function private.audit_client_rename();
