-- An import took a person and their company for one client when they shared a phone and the company's name began with the
-- person's: Dana Cole and Dana Cole Design LLC. To a law firm they're two clients, for conflicts and for who signs.
--
-- Now a person and an organization are one client only when their names are the same or their emails are. A row that gives
-- no type is an organization, as it is when it's added.
--
-- Otherwise as 20261228001565_import_shared_phones.
create or replace function private.import_someone_else(a jsonb, b jsonb)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select case
    when a ->> 'email' = b ->> 'email' or a ->> 'domain' = b ->> 'domain' then false
    -- A client's name is the firm's only one, so another of that name can't be added.
    when a ->> 'name' = b ->> 'name' then
      a ->> 'who' = 'contact' and (a ->> 'email' <> b ->> 'email') is true and (a ->> 'phone' = b ->> 'phone') is not true
    -- They share a phone and a first name, or a first word. A person and an organization that do are two clients.
    when a ->> 'who' <> b ->> 'who' then true
    else (a ->> 'email' <> b ->> 'email' or a ->> 'domain' <> b ->> 'domain') is true
      or (not (a ->> 'who' = 'organization' and b ->> 'who' = 'organization')
        and not (starts_with(x.rest_a, x.rest_b) or starts_with(x.rest_b, x.rest_a) or x.last_a = x.last_b))
  end
  from (
    select rtrim(coalesce(substring(a ->> 'name' from ' (.+)$'), ''), '.') as rest_a,
      rtrim(coalesce(substring(b ->> 'name' from ' (.+)$'), ''), '.') as rest_b,
      substring(a ->> 'name' from '[^ ]+$') as last_a, substring(b ->> 'name' from '[^ ]+$') as last_b
  ) x;
$$;
revoke all on function private.import_someone_else(jsonb, jsonb) from public, anon;
grant execute on function private.import_someone_else(jsonb, jsonb) to authenticated, service_role;
