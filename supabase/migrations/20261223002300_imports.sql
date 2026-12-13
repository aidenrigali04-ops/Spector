-- M1 Clients and matters (HubSpot), slice 5, tasks 30 to 32 (docs/phases/m1-clients-and-matters.md): import.
--
-- 1. import_records turns a file's rows into clients or people as the person importing could make them one at
--    a time: security invoker, under the same policies, checks and walls. Each new client is conflict-searched
--    as Create client searches it. Each row runs in its own savepoint, so a refused row refuses only itself. A
--    dry run is the same run, rolled back, so it meets exactly what the run would.
-- 2. A row is a duplicate when it matches a record the importer can see (a client by domain, email, phone or
--    name; a person by email, phone or full name), or repeats an earlier row of the file. A record they can't
--    see isn't a match: the row makes a new record and nothing says the other exists, as with Create client.
-- 3. A run and its rows are kept for Import history: read by their maker and the firm's owners and admins, a
--    row only while its record can be seen. No one writes them directly; only the functions here do.
-- 4. undo_import takes back, once, what a run made (bulk delete's rule: a record that gained a matter or a
--    party since stays) and what it changed (bulk Undo's rule: a value changed since stays).

-- ───────────────────────────── 1. runs and their rows ─────────────────────────────
create table public.import_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person')),
  file_name text not null check (length(file_name) between 1 and 255),
  on_match text not null check (on_match in ('skip', 'update')),
  -- The file's columns, each to the property it was imported as: the next import's first guess.
  mapping jsonb not null default '{}'::jsonb check (jsonb_typeof(mapping) = 'object'),
  -- The file's columns in their order, so the rows not imported go back out as the file had them.
  headers jsonb not null default '[]'::jsonb check (jsonb_typeof(headers) = 'array' and jsonb_array_length(headers) <= 200),
  row_count integer not null default 0 check (row_count between 0 and 10000),
  created_count integer not null default 0 check (created_count >= 0),
  updated_count integer not null default 0 check (updated_count >= 0),
  skipped_count integer not null default 0 check (skipped_count >= 0),
  refused_count integer not null default 0 check (refused_count >= 0),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references auth.users (id),
  -- What Undo did: {deleted, kept: [{id, reason}], reverted, unchanged}.
  undo_result jsonb check (undo_result is null or jsonb_typeof(undo_result) = 'object'),
  check ((undone_at is null) = (undone_by is null))
);
create index import_runs_firm_idx on public.import_runs (workspace_id, created_at desc);
create index import_runs_created_by_idx on public.import_runs (created_by);
create index import_runs_undone_by_idx on public.import_runs (undone_by) where undone_by is not null;

create table public.import_rows (
  run_id uuid not null references public.import_runs (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person')),
  -- The row's line in the file: the header is row 1.
  row_number integer not null check (row_number >= 1),
  outcome text not null check (outcome in ('created', 'updated', 'skipped', 'refused')),
  record_id uuid,
  -- duplicate, duplicate_in_file, ambiguous, unchanged, invalid, name_taken, client_not_found, client_ambiguous,
  -- not_allowed.
  reason text check (reason is null or reason ~ '^[a-z][a-z_]{0,39}$'),
  -- The file's column a refusal is about, and why.
  file_column text check (file_column is null or length(file_column) between 1 and 200),
  detail text check (detail is null or length(detail) <= 500),
  -- What an update changed, each key {before, after}: what Undo puts back.
  changes jsonb check (changes is null or jsonb_typeof(changes) = 'object'),
  -- A row that wasn't imported keeps its cells, to download, fix and import again.
  cells jsonb check (cells is null or jsonb_typeof(cells) = 'array'),
  primary key (run_id, row_number)
);
create index import_rows_record_idx on public.import_rows (record_id) where record_id is not null;
create index import_rows_firm_idx on public.import_rows (workspace_id);

-- A run: its maker, and the firm's owners and admins.
create or replace function private.can_read_import_run(run uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.import_runs r
    where r.id = run and private.is_workspace_member(r.workspace_id)
      and (r.created_by = (select auth.uid()) or private.is_workspace_admin(r.workspace_id))
  );
$$;
revoke all on function private.can_read_import_run(uuid) from public, anon;
grant execute on function private.can_read_import_run(uuid) to authenticated, service_role;

alter table public.import_runs enable row level security;
alter table public.import_rows enable row level security;
revoke all on public.import_runs, public.import_rows from anon, authenticated;
grant select on public.import_runs, public.import_rows to authenticated;
grant all on public.import_runs, public.import_rows to service_role;

create policy import_runs_select on public.import_runs for select to authenticated
  using (
    (select private.is_workspace_member(workspace_id))
    and (created_by = (select auth.uid()) or (select private.is_workspace_admin(workspace_id)))
  );
-- A row names its record only while the reader can see that record.
create policy import_rows_select on public.import_rows for select to authenticated
  using (
    private.can_read_import_run(run_id)
    and (record_id is null or private.can_see_record(workspace_id, object, record_id))
  );

-- ───────────────────────────── 2. matching ─────────────────────────────
-- A name as the conflict search folds it, with its spaces collapsed.
create or replace function private.import_folded(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select nullif(regexp_replace(private.fold(btrim(t)), '\s+', ' ', 'g'), '');
$$;

-- A phone number's digits, its last ten; fewer than seven digits is no number to match on.
create or replace function private.import_phone(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when length(d) >= 7 then right(d, 10) end
  from (select regexp_replace(coalesce(t, ''), '\D', '', 'g') as d) x;
$$;

-- What a record or a row is matched on.
create or replace function private.import_keys(full_name text, domain text, email text, phone text)
returns text[] language sql immutable parallel safe set search_path = '' as $$
  select array_remove(array[
    'n:' || private.import_folded(full_name),
    'd:' || nullif(lower(btrim(domain)), ''),
    'e:' || nullif(lower(btrim(email)), ''),
    'p:' || private.import_phone(phone)
  ], null);
$$;

revoke all on function private.import_folded(text), private.import_phone(text), private.import_keys(text, text, text, text)
  from public, anon;
grant execute on function private.import_folded(text), private.import_phone(text), private.import_keys(text, text, text, text)
  to authenticated, service_role;

-- Why the database refused a row, said about the file's column: {reason, column, detail}. Invoker.
create or replace function private.import_refusal(tbl text, state text, msg text, cons text, colname text, vals jsonb, headers jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  prop text := nullif(colname, '');
  try_key text;
  label text;
  given text;
begin
  if state = '23505' then
    return jsonb_build_object('reason', 'name_taken', 'column', coalesce(headers ->> 'name', 'name'),
      'detail', left(format('A client named %s already exists, perhaps in Recently deleted.', vals ->> 'name'), 500));
  end if;
  if state = '42501' then
    return jsonb_build_object('reason', 'not_allowed', 'column', null, 'detail', 'You can''t make or change this record.');
  end if;

  -- The column: from the constraint that refused it, else the first value its column won't hold.
  if prop is null and nullif(cons, '') is not null then
    select a.attname into prop
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[cardinality(c.conkey)]
    where c.conname = cons and c.conrelid = ('public.' || tbl)::regclass;
  end if;
  if prop is null then
    for try_key in select x from jsonb_object_keys(vals) x where x not like 'properties.%' order by x loop
      begin
        execute format('select jsonb_populate_record(null::public.%I, $1)', tbl) using jsonb_build_object(try_key, vals -> try_key);
      exception when others then
        prop := try_key;
        exit;
      end;
    end loop;
  end if;
  if prop is null then
    return jsonb_build_object('reason', 'invalid', 'column', null, 'detail', left(msg, 500));
  end if;

  if prop = 'client_id' then prop := 'client'; end if;
  label := left(coalesce(headers ->> prop, prop), 200);
  given := vals ->> prop;
  return jsonb_build_object('reason', 'invalid', 'column', label,
    'detail', left(case
      when given is null then format('%s is required.', label)
      else format('“%s” can''t be saved as %s.', left(given, 60), label)
    end, 500));
end;
$$;
revoke all on function private.import_refusal(text, text, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function private.import_refusal(text, text, text, text, text, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── 3. keeping a run ─────────────────────────────
-- Writes a run and its rows in the name of the person importing. Definer, so no one writes the tables
-- directly; the API reaches it only through import_records. Returns the run.
create or replace function private.keep_import_run(ws uuid, p_object text, p_file text, p_on_match text, p_mapping jsonb, p_headers jsonb, p_rows jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  run uuid;
begin
  if (select auth.uid()) is null or not private.can_create_in_firm(ws) then
    raise exception 'Only the firm''s owners, admins and attorneys import clients and people' using errcode = '42501';
  end if;
  insert into public.import_runs (workspace_id, object, file_name, on_match, mapping, headers, row_count,
    created_count, updated_count, skipped_count, refused_count, created_by)
  select ws, p_object, p_file, p_on_match, p_mapping, p_headers, count(*),
    count(*) filter (where x.outcome = 'created'), count(*) filter (where x.outcome = 'updated'),
    count(*) filter (where x.outcome = 'skipped'), count(*) filter (where x.outcome = 'refused'),
    (select auth.uid())
  from jsonb_to_recordset(p_rows) as x (outcome text)
  returning id into run;

  insert into public.import_rows (run_id, workspace_id, object, row_number, outcome, record_id, reason, file_column,
    detail, changes, cells)
  select run, ws, p_object, x.n, x.outcome, x.record_id, x.reason, nullif(left(x."column", 200), ''), left(x.detail, 500),
    x.changes, case when x.outcome in ('skipped', 'refused') then x.cells end
  from jsonb_to_recordset(p_rows) as x (n integer, outcome text, record_id uuid, reason text, "column" text,
    detail text, changes jsonb, cells jsonb);
  return run;
end;
$$;
revoke all on function private.keep_import_run(uuid, text, text, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function private.keep_import_run(uuid, text, text, text, jsonb, jsonb, jsonb) to authenticated, service_role;

-- Marks a run undone, once, by its maker or an owner or admin. Definer, as above.
create or replace function private.close_import_run(run uuid, result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.import_runs r
     set undone_at = now(), undone_by = (select auth.uid()), undo_result = result
   where r.id = run and r.undone_at is null and (select auth.uid()) is not null
     and private.is_workspace_member(r.workspace_id)
     and (r.created_by = (select auth.uid()) or private.is_workspace_admin(r.workspace_id));
  if not found then
    raise exception 'This import has already been undone' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.close_import_run(uuid, jsonb) from public, anon;
grant execute on function private.close_import_run(uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── 4. import_records ─────────────────────────────
-- rows: [{n, values: {property: value}, cells}] or, for a row the app couldn't read, [{n, refused: {column,
-- detail}, cells}]. A property is one of Spector's below or 'properties.<key>'. file_headers: the file's columns in
-- their order, which each row's cells follow. Returns {run, counts, rows:
-- [{n, outcome, record_id, reason, column, detail, changes}]}; a dry run returns no run, and no id for what it
-- would create.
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
  record_keys text[];
  prior_source text := coalesce(current_setting('spector.change_source', true), '');
  bad text;
  headers jsonb;
  known jsonb;
  client_names jsonb := '{}'::jsonb;
  defs jsonb;
  seen jsonb := '{}'::jsonb;
  written jsonb := '{}'::jsonb;
  outcomes jsonb := '[]'::jsonb;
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
    select coalesce(jsonb_object_agg(x.key, x.ids), '{}'::jsonb) into known
    from (
      select u.key, jsonb_agg(distinct c.id) as ids
      from public.clients c, unnest(private.import_keys(c.name, c.domain, c.email, c.phone)) as u (key)
      where c.workspace_id = firm and c.deleted_at is null
      group by u.key
    ) x;
  else
    select coalesce(jsonb_object_agg(x.key, x.ids), '{}'::jsonb) into known
    from (
      select u.key, jsonb_agg(distinct p.id) as ids
      from public.people p,
           unnest(private.import_keys(p.first_name || coalesce(' ' || p.last_name, ''), null, p.email, p.phone)) as u (key)
      where p.workspace_id = firm and p.deleted_at is null
      group by u.key
    ) x;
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

        row_keys := case tbl
          when 'clients' then private.import_keys(vals ->> 'name', vals ->> 'domain', vals ->> 'email', vals ->> 'phone')
          else private.import_keys(concat_ws(' ', vals ->> 'first_name', vals ->> 'last_name'), null, vals ->> 'email', vals ->> 'phone')
        end;
        select coalesce(array_agg(distinct x.id::uuid), '{}') into ids
        from unnest(row_keys) as u (key), jsonb_array_elements_text(known -> u.key) as x (id);
        select min((seen ->> u.key)::integer) into earlier from unnest(row_keys) as u (key);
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
                -- A person matched by name alone, whose row gives another email or phone than theirs, may be someone
                -- else of that name: skipped rather than overwritten. (A client's name is the firm's only one.)
                if tbl = 'people' then
                  record_keys := private.import_keys(null, null, now_row ->> 'email', now_row ->> 'phone');
                  if not exists (select 1 from unnest(row_keys) k where k = any(record_keys))
                    and ((vals ? 'email' and coalesce(now_row ->> 'email', '') <> ''
                          and lower(btrim(now_row ->> 'email')) <> lower(btrim(vals ->> 'email')))
                      or (vals ? 'phone' and private.import_phone(now_row ->> 'phone') is not null
                          and private.import_phone(now_row ->> 'phone') is distinct from private.import_phone(vals ->> 'phone'))) then
                    outcome := 'skipped';
                    why := 'ambiguous';
                    said := 'Matches a person by name, but not their email or phone';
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

      -- A later row that shares a key with this one repeats it.
      if outcome <> 'refused' then
        select seen || coalesce(jsonb_object_agg(u.key, row_n), '{}'::jsonb) into seen
        from unnest(row_keys) as u (key) where not seen ? u.key;
      end if;

      outcomes := outcomes || jsonb_build_object('n', row_n, 'outcome', outcome, 'record_id', rec, 'reason', why,
        'column', about, 'detail', said, 'changes', changed, 'cells', item -> 'cells');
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
    'run', case when not dry then private.keep_import_run(firm, target_object, btrim(file_name), on_match, mapping, file_headers, outcomes) end,
    'counts', (
      select jsonb_build_object(
        'created', count(*) filter (where o ->> 'outcome' = 'created'),
        'updated', count(*) filter (where o ->> 'outcome' = 'updated'),
        'skipped', count(*) filter (where o ->> 'outcome' = 'skipped'),
        'refused', count(*) filter (where o ->> 'outcome' = 'refused'))
      from jsonb_array_elements(outcomes) o),
    'rows', (
      select coalesce(jsonb_agg(
        (o - 'cells') || case when dry and o ->> 'outcome' = 'created' then '{"record_id": null}'::jsonb else '{}'::jsonb end
        order by i), '[]'::jsonb)
      from jsonb_array_elements(outcomes) with ordinality as x (o, i)));
end;
$$;
revoke all on function public.import_records(text, uuid, text, text, jsonb, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.import_records(text, uuid, text, text, jsonb, jsonb, boolean, jsonb) to authenticated, service_role;

-- ───────────────────────────── 5. undo_import ─────────────────────────────
-- Once, by the run's maker or an owner or admin. Returns {deleted, kept: [{id, reason}], reverted, unchanged}.
create or replace function public.undo_import(run uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  r public.import_runs;
  tbl text;
  prior_source text := coalesce(current_setting('spector.change_source', true), '');
  made uuid[];
  gone jsonb;
  kept jsonb;
  reverted integer := 0;
  unchanged integer := 0;
  item record;
  change_key text;
  change jsonb;
  touched integer;
  result jsonb;
begin
  select * into r from public.import_runs x where x.id = run;
  if not found then
    raise exception 'There''s no such import' using errcode = 'P0002';
  end if;
  if r.undone_at is not null then
    raise exception 'This import has already been undone' using errcode = '22023';
  end if;
  tbl := case r.object when 'client' then 'clients' else 'people' end;
  perform set_config('spector.change_source', 'import', true);

  -- What it made goes to Recently deleted, as bulk delete takes it.
  select coalesce(array_agg(x.record_id), '{}') into made
  from public.import_rows x where x.run_id = run and x.outcome = 'created' and x.record_id is not null;
  gone := public.bulk_delete(r.object, made);
  select coalesce(jsonb_agg(jsonb_build_object('id', f ->> 'id', 'reason', f ->> 'reason') order by f ->> 'id'), '[]'::jsonb)
    into kept
  from jsonb_array_elements(gone -> 'refused') f;

  -- What it changed goes back, value by value, unless it's been changed since.
  for item in
    select x.record_id, x.changes from public.import_rows x
    where x.run_id = run and x.outcome = 'updated' and x.record_id is not null and x.changes is not null
    order by x.row_number
  loop
    for change_key, change in select e.key, e.value from jsonb_each(item.changes) e loop
      continue when change_key !~ '^(properties\.)?[a-z][a-z0-9_]{0,39}$';
      begin
        if change_key like 'properties.%' then
          execute format(
            'update public.%I t
                set properties = case when $3 = ''null''::jsonb then t.properties - $2 else jsonb_set(t.properties, array[$2], $3) end
              where t.id = $1 and t.deleted_at is null and coalesce(t.properties -> $2, ''null''::jsonb) = $4', tbl)
            using item.record_id, substr(change_key, 12), coalesce(change -> 'before', 'null'::jsonb),
              coalesce(change -> 'after', 'null'::jsonb);
        else
          execute format(
            'update public.%I t set %I = x.%I from jsonb_populate_record(null::public.%I, $2) x
              where t.id = $1 and t.deleted_at is null and to_jsonb(t) -> %L = $3', tbl, change_key, change_key, tbl, change_key)
            using item.record_id, jsonb_build_object(change_key, change -> 'before'), change -> 'after';
        end if;
        get diagnostics touched = row_count;
      exception when others then
        -- A value that can't be set again (an option archived since) stays as it is.
        touched := 0;
      end;
      if touched = 1 then
        reverted := reverted + 1;
      else
        unchanged := unchanged + 1;
      end if;
    end loop;
  end loop;

  perform set_config('spector.change_source', prior_source, true);
  result := jsonb_build_object('deleted', jsonb_array_length(gone -> 'deleted'), 'kept', kept, 'reverted', reverted,
    'unchanged', unchanged);
  perform private.close_import_run(run, result);
  return result;
end;
$$;
revoke all on function public.undo_import(uuid) from public, anon;
grant execute on function public.undo_import(uuid) to authenticated, service_role;

-- ───────────────────────────── 6. the audit log ─────────────────────────────
create or replace function private.audit_import_run()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  undo jsonb := coalesce(new.undo_result, '{}'::jsonb);
  parts text[];
begin
  if tg_op = 'INSERT' then
    parts := array_remove(array[
      case when new.created_count > 0 then format('%s %s created', new.created_count,
        case new.object when 'client' then case when new.created_count = 1 then 'client' else 'clients' end
                        else case when new.created_count = 1 then 'person' else 'people' end end) end,
      case when new.updated_count > 0 then format('%s updated', new.updated_count) end,
      case when new.skipped_count > 0 then format('%s skipped', new.skipped_count) end,
      case when new.refused_count > 0 then format('%s not imported', new.refused_count) end
    ], null);
    perform private.audit(new.workspace_id, 'import.ran',
      format('Imported %s: %s', new.file_name, coalesce(nullif(array_to_string(parts, ', '), ''), 'nothing imported')),
      'import', new.id::text,
      jsonb_build_object('object', new.object, 'on_match', new.on_match, 'rows', new.row_count,
        'created', new.created_count, 'updated', new.updated_count, 'skipped', new.skipped_count,
        'refused', new.refused_count));
  elsif old.undone_at is null and new.undone_at is not null then
    parts := array_remove(array[
      case when (undo ->> 'deleted')::integer > 0 then format('%s %s deleted', undo ->> 'deleted',
        case new.object when 'client' then case when (undo ->> 'deleted')::integer = 1 then 'client' else 'clients' end
                        else case when (undo ->> 'deleted')::integer = 1 then 'person' else 'people' end end) end,
      case when (undo ->> 'reverted')::integer > 0 then format('%s %s put back', undo ->> 'reverted',
        case when (undo ->> 'reverted')::integer = 1 then 'value' else 'values' end) end
    ], null);
    perform private.audit(new.workspace_id, 'import.undone',
      format('Undid the import of %s: %s', new.file_name, coalesce(nullif(array_to_string(parts, ', '), ''), 'nothing to take back')),
      'import', new.id::text,
      undo || jsonb_build_object('object', new.object));
  end if;
  return null;
end;
$$;
revoke all on function private.audit_import_run() from public, anon, authenticated;

create trigger import_runs_audit
  after insert or update of undone_at on public.import_runs
  for each row execute function private.audit_import_run();
