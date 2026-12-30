-- An import took two clients who are people for one when they had the same website. A person's website is often where they
-- work, so a firm whose clients are individuals lost one of every two at the same employer. A person and their own company
-- were one client too.
--
-- Now a website says who an organization is, and nothing about a person: it doesn't match them to anyone, doesn't tell them
-- apart, and doesn't vouch for a row that has their name with someone else's email. Two organizations with one website are
-- still one client.
--
-- It's left out here, of what a record and a row are matched on, so private.import_match_keys, private.import_someone_else
-- and import_records all follow. Otherwise as 20261228001565_import_shared_phones.
create or replace function private.import_facts(who text, full_name text, domain text, email text, phone text)
returns jsonb language sql immutable parallel safe set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'who', who,
    'name', private.import_folded(full_name),
    'domain', case when who = 'organization' then nullif(lower(btrim(domain)), '') end,
    'email', nullif(lower(btrim(email)), ''),
    'phone', private.import_phone(phone)));
$$;
revoke all on function private.import_facts(text, text, text, text, text) from public, anon;
grant execute on function private.import_facts(text, text, text, text, text) to authenticated, service_role;
