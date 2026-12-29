-- An import took anyone with the same phone number for the same person. Two people at one office, or in one home, share a
-- number: the second was left out of the import, or, when matches are updated, their email and title were written onto the
-- first one's record. And a second person of the same name was left out whatever their email.
--
-- Now, for a person:
--   The same email is the same person.
--   The same full name is too, unless both have an email and they differ (and their phones aren't the same).
--   The same phone is only with the same first name, last names that fit ("Lena M" is Lena Marsh) and no other email.
-- For a client: the same email, domain or name, as before; the same phone only with the same first word of the name ("The"
-- aside) and no other email or domain. For a client who is a person, their last names fit too.
-- Anyone else is added. Where a client's name is taken, or a phone differs, by someone of the same name, the row is left out
-- and says why. Suggested duplicates still pair by phone or name alone (private.import_keys): a person looks at each pair.

-- What someone is matched on. who: contact, or a client's type.
create or replace function private.import_facts(who text, full_name text, domain text, email text, phone text)
returns jsonb language sql immutable parallel safe set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'who', who,
    'name', private.import_folded(full_name),
    'domain', nullif(lower(btrim(domain)), ''),
    'email', nullif(lower(btrim(email)), ''),
    'phone', private.import_phone(phone)));
$$;

-- A file row's, by the table it goes to.
create or replace function private.import_row_facts(tbl text, vals jsonb)
returns jsonb language sql immutable parallel safe set search_path = '' as $$
  select case tbl
    when 'clients' then private.import_facts(coalesce(nullif(btrim(vals ->> 'kind'), ''), 'organization'), vals ->> 'name',
      vals ->> 'domain', vals ->> 'email', vals ->> 'phone')
    else private.import_facts('contact', concat_ws(' ', btrim(vals ->> 'first_name'), btrim(vals ->> 'last_name')), null,
      vals ->> 'email', vals ->> 'phone')
  end;
$$;

-- The keys a record and a row are looked up by.
create or replace function private.import_match_keys(facts jsonb)
returns text[] language sql immutable parallel safe set search_path = '' as $$
  select array_remove(array[
    'n:' || (facts ->> 'name'),
    'd:' || (facts ->> 'domain'),
    'e:' || (facts ->> 'email'),
    'p:' || (facts ->> 'phone') || ':' || split_part(regexp_replace(facts ->> 'name', '^the ', ''), ' ', 1)
  ], null);
$$;

-- Two that share a key, and are two people or two clients all the same.
create or replace function private.import_someone_else(a jsonb, b jsonb)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select case
    when a ->> 'email' = b ->> 'email' or a ->> 'domain' = b ->> 'domain' then false
    -- A client's name is the firm's only one, so another of that name can't be added.
    when a ->> 'name' = b ->> 'name' then
      a ->> 'who' = 'contact' and (a ->> 'email' <> b ->> 'email') is true and (a ->> 'phone' = b ->> 'phone') is not true
    -- They share a phone and a first name, or a first word.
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
revoke all on function private.import_facts(text, text, text, text, text), private.import_row_facts(text, jsonb),
  private.import_match_keys(jsonb), private.import_someone_else(jsonb, jsonb) from public, anon;
grant execute on function private.import_facts(text, text, text, text, text), private.import_row_facts(text, jsonb),
  private.import_match_keys(jsonb), private.import_someone_else(jsonb, jsonb) to authenticated, service_role;

-- As 20261223002300_imports, matching as above. What each row adds is kept in lists, not in objects copied with every row,
-- so the largest file takes less time than it did.
create or replace function public.import_records(
  target_object text,
  firm uuid,
  file_name text,
  on_match text,
  mapping jsonb,
  file_rows jsonb,
  dry boolean default false,
  file_headers jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := case target_object when 'client' then 'clients' when 'person' then 'people' end;
  importable text[] := case target_object
    when 'client' then array['name', 'kind', 'status', 'email', 'phone', 'domain', 'industry', 'address', 'source',
                             'practice_area', 'client_since', 'responsible_id', 'originating_id']
    when 'person' then array['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'client']
  end;
  -- What an update leaves as it is: what the row is matched by, and what no one-at-a-time edit changes (a client's
  -- type, a person's client; update_property allows neither).
  held text[] := case target_object when 'client' then array['name', 'kind'] else array['first_name', 'last_name', 'client_id'] end;
  -- What each record and this row are matched on (private.import_facts).
  known_facts jsonb;
  facts jsonb;
  theirs jsonb;
  -- The keys more than one of the file's rows have, each with those rows' numbers.
  shared jsonb;
  -- What each row done so far is matched on, by its number: with the record's own when it is one Spector has.
  sent jsonb[] := '{}';
  prior_source text := coalesce(current_setting('spector.change_source', true), '');
  bad text;
  headers jsonb;
  known jsonb;
  client_names jsonb := '{}'::jsonb;
  defs jsonb;
  written jsonb := '{}'::jsonb;
  outcomes jsonb[] := '{}';
  item jsonb;
  row_n integer;
  vals jsonb;
  plain jsonb;
  props jsonb;
  row_keys text[];
  ids uuid[];
  earlier integer;
  linked uuid[];
  def jsonb;
  prop_key text;
  rec uuid;
  outcome text;
  why text;
  about text;
  said text;
  changed jsonb;
  hits jsonb;
  now_row jsonb;
  wanted jsonb;
  sets text;
  new_props jsonb;
  st text;
  msg text;
  cons text;
  colname text;
  refusal jsonb;
begin
  dry := coalesce(dry, false);
  if tbl is null then
    raise exception 'Only clients and people are imported' using errcode = '22023';
  end if;
  if on_match is null or on_match not in ('skip', 'update') then
    raise exception 'A row that matches a record either skips it or updates it' using errcode = '22023';
  end if;
  if file_name is null or length(btrim(file_name)) not between 1 and 255 or jsonb_typeof(mapping) is distinct from 'object'
     or jsonb_typeof(file_rows) is distinct from 'array' then
    raise exception 'An import needs its file''s name, its columns and its rows' using errcode = '22023';
  end if;
  if jsonb_typeof(file_headers) is distinct from 'array' or jsonb_array_length(file_headers) > 200
     or exists (select 1 from jsonb_array_elements(file_headers) h where jsonb_typeof(h) <> 'string' or length(h #>> '{}') not between 1 and 200) then
    raise exception 'A file''s columns are a list of their names' using errcode = '22023';
  end if;
  if jsonb_array_length(file_rows) > 10000 then
    raise exception 'At most 10,000 rows are imported at once' using errcode = '22023';
  end if;
  if not private.can_create_in_firm(firm) then
    raise exception 'Only the firm''s owners, admins and attorneys import clients and people' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(file_rows) r where coalesce(r ->> 'n', '') !~ '^[1-9][0-9]{0,5}$')
     or (select count(distinct r ->> 'n') <> count(*) from jsonb_array_elements(file_rows) r) then
    raise exception 'Each row needs its own row number' using errcode = '22023';
  end if;
  select k into bad
  from jsonb_array_elements(file_rows) r,
       jsonb_object_keys(case when jsonb_typeof(r -> 'values') = 'object' then r -> 'values' else '{}'::jsonb end) k
  where not (k = any(importable) or k ~ '^properties\.[a-z][a-z0-9_]{0,39}$')
  limit 1;
  if bad is not null then
    raise exception '% isn''t a property that can be imported', left(bad, 60) using errcode = '22023';
  end if;

  -- Each property, the file's column mapped to it: refusals name the column.
  select coalesce(jsonb_object_agg(m.value, m.key), '{}'::jsonb) into headers from jsonb_each_text(mapping) m;

  -- What the importer can see, by what it's matched on. Read as them, so a walled record isn't here.
  if tbl = 'clients' then
    with r as materialized (
      select c.id, private.import_facts(c.kind::text, c.name, c.domain, c.email, c.phone) as f
      from public.clients c
      where c.workspace_id = firm and c.deleted_at is null
    )
    select
      (select coalesce(jsonb_object_agg(x.key, x.ids), '{}'::jsonb)
       from (select u.key, jsonb_agg(r.id) as ids from r, unnest(private.import_match_keys(r.f)) as u (key) group by u.key) x),
      (select coalesce(jsonb_object_agg(r.id, r.f), '{}'::jsonb) from r)
      into known, known_facts;
  else
    with r as materialized (
      select p.id, private.import_facts('contact', p.first_name || coalesce(' ' || p.last_name, ''), null, p.email, p.phone) as f
      from public.people p
      where p.workspace_id = firm and p.deleted_at is null
    )
    select
      (select coalesce(jsonb_object_agg(x.key, x.ids), '{}'::jsonb)
       from (select u.key, jsonb_agg(r.id) as ids from r, unnest(private.import_match_keys(r.f)) as u (key) group by u.key) x),
      (select coalesce(jsonb_object_agg(r.id, r.f), '{}'::jsonb) from r)
      into known, known_facts;
    -- A person's client, by its name.
    select coalesce(jsonb_object_agg(x.folded, x.ids), '{}'::jsonb) into client_names
    from (
      select private.import_folded(c.name) as folded, jsonb_agg(c.id) as ids
      from public.clients c
      where c.workspace_id = firm and c.deleted_at is null
      group by 1
    ) x
    where x.folded is not null;
  end if;

  select coalesce(jsonb_object_agg(d.key, to_jsonb(d)), '{}'::jsonb) into defs
  from public.property_definitions d
  where d.workspace_id = firm and d.object = target_object and d.archived_at is null;

  select coalesce(jsonb_object_agg(x.key, x.rows), '{}'::jsonb) into shared
  from (
    select u.key, jsonb_agg(r -> 'n') as rows
    from jsonb_array_elements(file_rows) r, unnest(private.import_match_keys(private.import_row_facts(tbl, r -> 'values'))) as u (key)
    where not r ? 'refused'
    group by u.key having count(*) > 1
  ) x;

  begin
    perform set_config('spector.change_source', 'import', true);

    for item in select r from jsonb_array_elements(file_rows) r loop
      row_n := (item ->> 'n')::integer;
      rec := null; outcome := null; why := null; about := null; said := null; changed := null;
      row_keys := '{}';

      if item ? 'refused' then
        -- A cell the app couldn't read.
        outcome := 'refused';
        why := 'invalid';
        about := left(item -> 'refused' ->> 'column', 200);
        said := left(item -> 'refused' ->> 'detail', 500);
      else
        -- Text trimmed; an empty cell sets nothing.
        select coalesce(jsonb_object_agg(e.key,
                 case when jsonb_typeof(e.value) = 'string' then to_jsonb(btrim(e.value #>> '{}')) else e.value end), '{}'::jsonb)
          into vals
        from jsonb_each(case when jsonb_typeof(item -> 'values') = 'object' then item -> 'values' else '{}'::jsonb end) e
        where e.value <> 'null'::jsonb and not (jsonb_typeof(e.value) = 'string' and btrim(e.value #>> '{}') = '');
        if vals ? 'domain' then
          vals := jsonb_set(vals, '{domain}', to_jsonb(lower(vals ->> 'domain')));
        end if;

        facts := private.import_row_facts(tbl, vals);
        row_keys := private.import_match_keys(facts);
        select coalesce(array_agg(distinct x.id::uuid), '{}') into ids
        from unnest(row_keys) as u (key), jsonb_array_elements_text(known -> u.key) as x (id)
        -- One a row before this updated has what that row gave, under its own name.
        where not private.import_someone_else(facts, case when written ? x.id
          then sent[(written ->> x.id)::integer] || jsonb_build_object('name', known_facts -> x.id -> 'name')
          else known_facts -> x.id end);
        select min(x.n::integer) into earlier
        from unnest(row_keys) as u (key), jsonb_array_elements_text(shared -> u.key) as x (n)
        where sent[x.n::integer] is not null and not private.import_someone_else(facts, sent[x.n::integer]);
        if earlier is null and cardinality(ids) = 1 then
          -- Two rows updating one record: the first does.
          earlier := (written ->> ids[1]::text)::integer;
        end if;

        if cardinality(ids) > 1 then
          outcome := 'skipped';
          why := 'ambiguous';
          said := format('Matches %s records', cardinality(ids));
        elsif earlier is not null then
          outcome := 'skipped';
          why := 'duplicate_in_file';
          said := format('Repeats row %s', earlier);
        elsif cardinality(ids) = 1 and import_records.on_match = 'skip' then
          outcome := 'skipped';
          why := 'duplicate';
          rec := ids[1];
        else
          plain := vals - array(select x from jsonb_object_keys(vals) x where x like 'properties.%');
          select coalesce(jsonb_object_agg(substr(e.key, 12), e.value), '{}'::jsonb) into props
          from jsonb_each(vals) e where e.key like 'properties.%';

          -- A custom value is checked here to name its column; the database checks it again as it saves.
          for prop_key in select x from jsonb_object_keys(props) x order by x loop
            def := defs -> prop_key;
            if def is null then
              outcome := 'refused';
              why := 'invalid';
              about := left(coalesce(headers ->> ('properties.' || prop_key), prop_key), 200);
              said := format('There''s no %s property “%s” to fill in.', target_object, prop_key);
            elsif not private.custom_value_ok(jsonb_populate_record(null::public.property_definitions, def), props -> prop_key) then
              outcome := 'refused';
              why := 'invalid';
              about := left(coalesce(headers ->> ('properties.' || prop_key), def ->> 'label'), 200);
              said := left(format('%s can''t hold “%s”.', def ->> 'label', props ->> prop_key), 500);
            end if;
            exit when outcome is not null;
          end loop;

          -- A new person's client is named in the file, and found among the clients the importer can see. An update
          -- leaves a person's client as it is, so its row's client isn't looked up.
          if cardinality(ids) = 1 then
            plain := plain - 'client';
          end if;
          if outcome is null and plain ? 'client' then
            select coalesce(array_agg(x.id::uuid), '{}') into linked
            from jsonb_array_elements_text(client_names -> private.import_folded(plain ->> 'client')) as x (id);
            if cardinality(linked) = 1 then
              plain := (plain - 'client') || jsonb_build_object('client_id', linked[1]);
            else
              outcome := 'refused';
              why := case when cardinality(linked) = 0 then 'client_not_found' else 'client_ambiguous' end;
              about := left(coalesce(headers ->> 'client', 'client'), 200);
              said := left(case when cardinality(linked) = 0
                then format('There''s no client named %s.', plain ->> 'client')
                else format('%s client are named %s.', cardinality(linked), plain ->> 'client') end, 500);
            end if;
          end if;

          if outcome is null then
            begin
              if cardinality(ids) = 0 then
                if tbl = 'clients' then
                  -- As Create client: the conflict search on its name, kept with the client's audit line.
                  select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into hits
                  from public.conflict_search(plain ->> 'name', firm) h;
                  perform set_config('spector.conflict_check',
                    jsonb_build_object('query', plain ->> 'name', 'hits', hits)::text, true);
                  -- Its id chosen here: RETURNING would check the new row against the read wall, which can't see
                  -- it yet (as create_client).
                  rec := gen_random_uuid();
                  insert into public.clients (id, workspace_id, kind, name, status, email, phone, domain, industry, address,
                    source, practice_area, client_since, responsible_id, originating_id, properties, created_by)
                  select rec, firm, coalesce(x.kind, 'organization'), x.name, coalesce(x.status, 'lead'), x.email, x.phone,
                    x.domain, x.industry, x.address, x.source, x.practice_area, x.client_since, x.responsible_id,
                    x.originating_id, props, (select auth.uid())
                  from jsonb_populate_record(null::public.clients, plain) x;
                  perform set_config('spector.conflict_check', '', true);
                else
                  rec := gen_random_uuid();
                  insert into public.people (id, workspace_id, first_name, last_name, email, phone, title, company, client_id,
                    properties, created_by)
                  select rec, firm, x.first_name, x.last_name, x.email, x.phone, x.title, x.company, x.client_id, props,
                    (select auth.uid())
                  from jsonb_populate_record(null::public.people, plain) x;
                end if;
                outcome := 'created';
              else
                -- Update the matching record: only the mapped columns with a value, each kept in its history.
                rec := ids[1];
                execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into now_row using rec;
                execute format('select to_jsonb(x) from jsonb_populate_record(null::public.%I, $1) x', tbl) into wanted using plain;
                changed := '{}'::jsonb;
                -- Someone matched by name alone, whose row gives another email or phone than theirs, may be someone else
                -- of that name: skipped rather than overwritten. (An organization of that name is that client.)
                if tbl = 'people' or now_row ->> 'kind' = 'person' then
                  theirs := case tbl
                    when 'clients' then private.import_facts('person', now_row ->> 'name', now_row ->> 'domain', now_row ->> 'email', now_row ->> 'phone')
                    else private.import_facts('contact', concat_ws(' ', now_row ->> 'first_name', now_row ->> 'last_name'), null,
                      now_row ->> 'email', now_row ->> 'phone')
                  end;
                  if facts ->> 'name' = theirs ->> 'name'
                    and (facts ->> 'email' = theirs ->> 'email' or facts ->> 'phone' = theirs ->> 'phone'
                      or facts ->> 'domain' = theirs ->> 'domain') is not true
                    and (facts ->> 'email' <> theirs ->> 'email' or facts ->> 'phone' <> theirs ->> 'phone') is true then
                    outcome := 'skipped';
                    why := 'ambiguous';
                    said := format('Matches a %s by name, but not their email or phone', target_object);
                  end if;
                end if;
                for prop_key in select x from jsonb_object_keys(plain) x order by x loop
                  continue when outcome is not null or prop_key = any(held);
                  if (now_row -> prop_key) is distinct from (wanted -> prop_key) then
                    changed := changed || jsonb_build_object(prop_key,
                      jsonb_build_object('before', now_row -> prop_key, 'after', wanted -> prop_key));
                  end if;
                end loop;
                for prop_key in select x from jsonb_object_keys(props) x order by x loop
                  if (now_row -> 'properties' -> prop_key) is distinct from (props -> prop_key) then
                    changed := changed || jsonb_build_object('properties.' || prop_key,
                      jsonb_build_object('before', now_row -> 'properties' -> prop_key, 'after', props -> prop_key));
                  end if;
                end loop;

                if outcome is not null then
                  changed := null;
                elsif changed = '{}'::jsonb then
                  outcome := 'skipped';
                  why := 'unchanged';
                  changed := null;
                else
                  select string_agg(format('%I = x.%I', x, x), ', ') into sets
                  from jsonb_object_keys(changed) x where x not like 'properties.%';
                  select jsonb_object_agg(substr(x, 12), changed -> x -> 'after') into new_props
                  from jsonb_object_keys(changed) x where x like 'properties.%';
                  execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $2) x where t.id = $1',
                    tbl, concat_ws(', ', sets, case when new_props is not null then 'properties = t.properties || $3' end), tbl)
                    using rec, plain, new_props;
                  outcome := 'updated';
                  written := written || jsonb_build_object(rec::text, row_n);
                end if;
              end if;
            exception when others then
              get stacked diagnostics st = returned_sqlstate, msg = message_text, cons = constraint_name, colname = column_name;
              refusal := private.import_refusal(tbl, st, msg, cons, colname, plain, headers);
              outcome := 'refused';
              rec := case when cardinality(ids) = 1 then ids[1] end;
              changed := null;
              why := refusal ->> 'reason';
              about := refusal ->> 'column';
              said := refusal ->> 'detail';
            end;
          end if;
        end if;
      end if;

      -- A later row that shares a key with this one repeats it, unless it's someone else. One that is a record Spector
      -- has, or repeats a row, is matched on what that has as well.
      if outcome <> 'refused' then
        sent[row_n] := case
          when why = 'duplicate_in_file' then sent[earlier] || facts
          when rec is not null and why is distinct from 'ambiguous' then coalesce(known_facts -> rec::text, '{}'::jsonb) || facts
          else facts
        end;
      end if;

      outcomes := array_append(outcomes, jsonb_build_object('n', row_n, 'outcome', outcome, 'record_id', rec, 'reason', why,
        'column', about, 'detail', said, 'changes', changed, 'cells', item -> 'cells'));
    end loop;

    perform set_config('spector.change_source', prior_source, true);
    if dry then
      -- Every write above is taken back; the outcomes stay.
      raise exception 'dry run' using errcode = 'SPDRY';
    end if;
  exception when sqlstate 'SPDRY' then
    null;
  end;

  return jsonb_build_object(
    'run', case when not dry then private.keep_import_run(firm, target_object, btrim(file_name), on_match, mapping, file_headers, to_jsonb(outcomes)) end,
    'counts', (
      select jsonb_build_object(
        'created', count(*) filter (where o ->> 'outcome' = 'created'),
        'updated', count(*) filter (where o ->> 'outcome' = 'updated'),
        'skipped', count(*) filter (where o ->> 'outcome' = 'skipped'),
        'refused', count(*) filter (where o ->> 'outcome' = 'refused'))
      from unnest(outcomes) o),
    'rows', (
      select coalesce(jsonb_agg(
        (o - 'cells') || case when dry and o ->> 'outcome' = 'created' then '{"record_id": null}'::jsonb else '{}'::jsonb end
        order by i), '[]'::jsonb)
      from unnest(outcomes) with ordinality as x (o, i)));
end;
$$;
revoke all on function public.import_records(text, uuid, text, text, jsonb, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.import_records(text, uuid, text, text, jsonb, jsonb, boolean, jsonb) to authenticated, service_role;
