-- M1 Clients and matters (HubSpot), slice 4 review fixes (docs/phases/m1-clients-and-matters.md).
--
-- What can change in bulk now matches what Edit offers (BULK_PROPERTIES in @spector/core): a client's
-- website and address name the client, so they change one record at a time; and a matter's practice area
-- picks the matter's work stages (place_matter moves it to the new area's first stage), which Undo could
-- not put back, so it changes one matter at a time too.
create or replace function private.bulk_target(target_object text, property text default null)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if property is null then
    case target_object
      when 'client' then return 'clients';
      when 'person' then return 'people';
      when 'matter' then return 'matters';
      else null;
    end case;
  elsif target_object = 'client' and property in ('status', 'responsible_id', 'originating_id', 'practice_area',
       'industry', 'source', 'ai_consent', 'client_since') then
    return 'clients';
  elsif target_object = 'person' and property in ('title', 'company', 'client_roles') then
    return 'people';
  elsif target_object = 'matter' and property in ('jurisdiction', 'fee_terms', 'lead_id', 'originating_id',
       'engagement_status') then
    return 'matters';
  end if;
  raise exception 'Only a listed property of clients, people or matters can be changed in bulk' using errcode = '22023';
end;
$$;
