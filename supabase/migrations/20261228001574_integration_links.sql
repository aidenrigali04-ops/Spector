-- Integrations: which record in a connected tool each client and person is (docs/phases/integrations.md, Slice 2).
--
-- A company brought in from HubSpot was matched by its name, domain, email or phone, so once either side renamed it, the
-- next import made it a second time. Now Spector keeps HubSpot's id for it.
--
-- 1. integration_links: the tool, the account in it, the record there, and the client or person it is here. Read by whoever
--    can read that client or person.
-- 2. A record in the tool is one client here, and one person: someone can be both. As with a client's name (private.client_name_free), one the person can't open
--    neither stands in the way nor shows that it's there: theirs is made, and linked too.
-- 3. import_records takes the record a row is linked to. A file has none, so a file is matched as it was.
-- 4. A merge moves the links: the kept record is found by either id.

-- ───────────────────────────── 1. the links ─────────────────────────────
create table public.integration_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid,
  person_id uuid,
  tool text not null check (tool in ('hubspot')),
  -- An id there is only one account's.
  account text not null check (account ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Where the account is opened, for "Open in HubSpot": it depends on where HubSpot keeps it. Only HubSpot's own addresses
  -- (HUBSPOT_HOST in the app), so nobody can point a colleague's link at another site. Another tool's migration adds its own.
  host text not null check (host ~ '^app(-[a-z0-9]+)?\.hubspot\.com$'),
  kind text not null check (kind in ('company', 'contact')),
  outside_id text not null check (outside_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The import made the client or person. If not, Spector had them.
  made boolean not null,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  constraint integration_links_one_target check (num_nonnulls(client_id, person_id) = 1),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (person_id, workspace_id) references public.people (id, workspace_id) on delete cascade
);
create unique index integration_links_once on public.integration_links
  (workspace_id, tool, account, kind, outside_id, coalesce(client_id, person_id));
create index integration_links_client_idx on public.integration_links (client_id, workspace_id) where client_id is not null;
create index integration_links_person_idx on public.integration_links (person_id, workspace_id) where person_id is not null;
create index integration_links_created_by_idx on public.integration_links (created_by);

alter table public.integration_links enable row level security;
revoke all on public.integration_links from public, anon, authenticated;
grant select, insert on public.integration_links to authenticated;
grant all on public.integration_links to service_role;

create policy integration_links_select on public.integration_links for select to authenticated
  using (case when client_id is not null then private.can_read_client(client_id) else private.can_read_person(person_id) end);
create policy integration_links_insert on public.integration_links for insert to authenticated
  with check (
    created_by = (select auth.uid()) and (select private.can_create_in_firm(workspace_id))
    and case when client_id is not null then private.can_read_client(client_id) else private.can_read_person(person_id) end
  );

create trigger a_view_only before insert or update or delete on public.integration_links
  for each row execute function private.refuse_viewer();
create trigger a_view_only_after after insert or update on public.integration_links
  for each row execute function private.refuse_viewer();

-- ───────────────────────────── 2. one there is one here ─────────────────────────────
-- One import from an account at a time in a firm: the next waits, and then sees what this one linked.
create or replace function private.integration_lock(ws uuid, tool text, account text)
returns bigint language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.hashtextextended('integration_links/' || ws::text || '/' || tool || '/' || account, 0);
$$;
revoke all on function private.integration_lock(uuid, text, text) from public, anon;
grant execute on function private.integration_lock(uuid, text, text) to authenticated, service_role;

-- As the person linking, so a record they can't open isn't seen here.
create or replace function private.one_integration_link()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(private.integration_lock(new.workspace_id, new.tool, new.account));
  if exists (
    select 1 from public.integration_links l
    where l.workspace_id = new.workspace_id and l.tool = new.tool and l.account = new.account and l.kind = new.kind
      and l.outside_id = new.outside_id and coalesce(l.client_id, l.person_id) = coalesce(new.client_id, new.person_id)
  ) then
    return null;
  end if;
  if exists (
    select 1 from public.integration_links l
    left join public.clients c on c.id = l.client_id
    left join public.people p on p.id = l.person_id
    where l.workspace_id = new.workspace_id and l.tool = new.tool and l.account = new.account and l.kind = new.kind
      and l.outside_id = new.outside_id and (l.client_id is null) = (new.client_id is null)
      and case when l.client_id is not null then c.id is not null and c.deleted_at is null else p.id is not null and p.deleted_at is null end
  ) then
    raise exception 'That record is already in Spector' using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.one_integration_link() from public, anon, authenticated;
create trigger integration_links_one
  before insert on public.integration_links
  for each row execute function private.one_integration_link();

-- ───────────────────────────── 3. a row that says which record it is ─────────────────────────────
-- As 20261228001565's, with `record`.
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
  -- This row says which record it is (integration_links), and the importer can see it.
  told boolean;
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
  if exists (select 1 from jsonb_array_elements(file_rows) r
             where r ? 'record' and coalesce(r ->> 'record', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then
    raise exception 'A row''s record is its id' using errcode = '22023';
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
        told := coalesce(known_facts ? (item ->> 'record'), false);
        if told then
          -- The record it came in as before, whatever either has been renamed to since. One the importer can't see, or that
          -- was deleted, isn't among these: the row is matched like any other, and nothing says why.
          ids := array[(item ->> 'record')::uuid];
          earlier := null;
        else
          select coalesce(array_agg(distinct x.id::uuid), '{}') into ids
          from unnest(row_keys) as u (key), jsonb_array_elements_text(known -> u.key) as x (id)
          -- One a row before this updated has what that row gave, under its own name.
          where not private.import_someone_else(facts, case when written ? x.id
            then sent[(written ->> x.id)::integer] || jsonb_build_object('name', known_facts -> x.id -> 'name')
            else known_facts -> x.id end);
          select min(x.n::integer) into earlier
          from unnest(row_keys) as u (key), jsonb_array_elements_text(shared -> u.key) as x (n)
          where sent[x.n::integer] is not null and not private.import_someone_else(facts, sent[x.n::integer]);
        end if;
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
                if not told and (tbl = 'people' or now_row ->> 'kind' = 'person') then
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

-- ───────────────────────────── 4. a merge moves them ─────────────────────────────
-- As 20261228001562's, with the links.
create or replace function private.move_client_rows(gone uuid, keep uuid, moved uuid[], by_whom uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t text;
  shared record;
begin
  if not private.merging('client', gone, keep) then
    raise exception 'A client''s records move only as it''s merged.' using errcode = '42501';
  end if;
  -- Updates before promises (a promise is kept by an update to the same client).
  for t in select u.name from unnest(array[
    'events', 'meeting_sessions', 'invoices', 'time_entries', 'expenses', 'client_updates', 'client_promises',
    'intake_inquiries', 'intake_assumptions', 'intake_reviews', 'case_theory_versions', 'release_requests',
    'workflow_runs', 'workflow_proposals', 'workflow_jobs', 'workflow_events', 'profile_requests', 'intake_links'
  ]) with ordinality as u (name, at) order by u.at loop
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using keep, gone;
  end loop;

  delete from public.name_aliases a
  where a.client_id = gone and exists (select 1 from public.name_aliases k where k.client_id = keep and k.alias_folded = a.alias_folded);
  update public.name_aliases set client_id = keep where client_id = gone;

  delete from public.integration_links l
  where l.client_id = gone and exists (
    select 1 from public.integration_links k
    where k.client_id = keep and k.tool = l.tool and k.account = l.account and k.kind = l.kind and k.outside_id = l.outside_id);
  update public.integration_links set client_id = keep where client_id = gone;

  -- Someone the client was shared with keeps the matters that share showed them, and gets none of the kept client's. A
  -- share of the matter itself gives way to it when it's from before they last joined the firm, when it only lets them
  -- view and this one lets them work, or when it lets them do the same and ends sooner.
  update public.access_grants o set revoked_at = now(), revoked_by = by_whom
  from public.access_grants g join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
  where g.client_id = gone and g.revoked_at is null and (g.ends_at is null or g.ends_at > now()) and g.created_at >= wm.created_at
    and o.matter_id = any (moved) and o.grantee_id = g.grantee_id and o.revoked_at is null
    and (o.created_at < wm.created_at or (o.level = 'viewer' and g.level = 'member')
      or (o.level = g.level and o.ends_at is not null and (g.ends_at is null or o.ends_at < g.ends_at)));
  for shared in
    insert into public.access_grants (workspace_id, grantee_id, matter_id, level, ends_at, note, granted_by, created_at)
    select g.workspace_id, g.grantee_id, m.id, g.level, g.ends_at, g.note, g.granted_by, g.created_at
    from public.access_grants g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
    -- An open one too: it may be made its team's later. A wall was never opened by a share.
    join public.matters m on m.id = any (moved) and m.access <> 'walled'
    where g.client_id = gone and g.revoked_at is null and (g.ends_at is null or g.ends_at > now()) and g.created_at >= wm.created_at
      and not exists (select 1 from public.access_grants o where o.matter_id = m.id and o.grantee_id = g.grantee_id and o.revoked_at is null)
    returning id, workspace_id, matter_id, grantee_id, ends_at
  loop
    perform private.access_audit(shared.workspace_id, 'access.shared', shared.matter_id, keep, shared.grantee_id,
      'Kept a matter shared with ' || private.access_member_name(shared.grantee_id) || ' as its client was merged',
      'access_grant', shared.id, jsonb_build_object('ends_at', shared.ends_at, 'merged', gone));
  end loop;
  update public.access_grants set revoked_at = now(), revoked_by = by_whom where client_id = gone and revoked_at is null;
  update public.access_grants set client_id = keep where client_id = gone;

  -- Each matter that moves is billed as it was. Where both clients have a rate for someone, the merged client's becomes
  -- the rate of each matter that came with it (from before the matter's own first rate, since a matter's own always
  -- won), and so does the firm's from before the merged client's first. Where only the merged one has, it's the client's.
  insert into public.billing_rates (workspace_id, timekeeper_id, matter_id, rate_cents, effective_from, created_by, created_at)
  select r.workspace_id, r.timekeeper_id, m.id, r.rate_cents, r.effective_from, r.created_by, r.created_at
  from public.billing_rates r cross join unnest(moved) as m (id)
  where r.client_id = gone
    and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = r.timekeeper_id)
    and not exists (select 1 from public.billing_rates o where o.matter_id = m.id and o.timekeeper_id = r.timekeeper_id and o.effective_from <= r.effective_from)
  on conflict on constraint billing_rates_one do nothing;
  insert into public.billing_rates (workspace_id, timekeeper_id, matter_id, rate_cents, effective_from, created_by, created_at)
  select d.workspace_id, d.timekeeper_id, m.id, d.rate_cents, d.effective_from, d.created_by, d.created_at
  from public.billing_rates d
  join (select r.workspace_id, r.timekeeper_id, min(r.effective_from) as starts from public.billing_rates r
        where r.client_id = gone group by r.workspace_id, r.timekeeper_id) g
    on g.workspace_id = d.workspace_id and g.timekeeper_id = d.timekeeper_id and d.effective_from < g.starts
  cross join unnest(moved) as m (id)
  where d.client_id is null and d.matter_id is null
    and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = d.timekeeper_id)
    and not exists (select 1 from public.billing_rates o where o.matter_id = m.id and o.timekeeper_id = d.timekeeper_id and o.effective_from <= d.effective_from)
  on conflict on constraint billing_rates_one do nothing;
  delete from public.billing_rates r
  where r.client_id = gone and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = r.timekeeper_id);
  update public.billing_rates set client_id = keep where client_id = gone;
end;
$$;

-- As 20261224012910's, with the links.
create or replace function private.move_person_rows(gone uuid, keep uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.merging('person', gone, keep) then
    raise exception 'A person''s records move only as they''re merged.' using errcode = '42501';
  end if;
  update public.agreement_recipients set person_id = keep where person_id = gone;
  update public.client_promises set audience_id = keep where audience_id = gone;
  delete from public.name_aliases a
  where a.person_id = gone and exists (select 1 from public.name_aliases k where k.person_id = keep and k.alias_folded = a.alias_folded);
  update public.name_aliases set person_id = keep where person_id = gone;
  delete from public.integration_links l
  where l.person_id = gone and exists (
    select 1 from public.integration_links k
    where k.person_id = keep and k.tool = l.tool and k.account = l.account and k.kind = l.kind and k.outside_id = l.outside_id);
  update public.integration_links set person_id = keep where person_id = gone;
end;
$$;
