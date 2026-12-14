-- M1 Clients and matters, Task 33a: duplicates and merge.
--
-- 1. record_merges: each merge, kept with the transaction it ran in. Only merge_records writes it, so the two
--    guards a merge passes (a matter's client, a colleague's activity) can ask it whether this transaction is a
--    merge of exactly these two records.
-- 2. duplicate_dismissals: pairs someone in the firm marked as not duplicates.
-- 3. duplicate_pairs: the firm's suggested pairs, by import's keys, as the reader can see them.
-- 4. merge_records: checks, moves, picks and deletes, in one transaction and in the merger's name.
-- 5. The timeline shows a merge on both records.

-- ───────────────────────────── 1. record_merges ─────────────────────────────
create table public.record_merges (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person')),
  kept_id uuid not null,
  merged_id uuid not null,
  merged_name text not null check (length(merged_name) <= 300),
  -- The keys the person picked from the merged record.
  took text[] not null default '{}',
  -- What moved, counted: {matters, people, parties, activities, tasks, documents, emails}.
  moved jsonb not null default '{}'::jsonb check (jsonb_typeof(moved) = 'object'),
  merged_by uuid references auth.users (id),
  merged_at timestamptz not null default now(),
  -- The transaction that merged: the guards below allow a merge's moves only inside it.
  txid bigint not null default pg_catalog.txid_current(),
  check (kept_id <> merged_id)
);
create index record_merges_kept_idx on public.record_merges (object, kept_id);
create index record_merges_merged_idx on public.record_merges (object, merged_id);
create index record_merges_workspace_idx on public.record_merges (workspace_id);
create index record_merges_merged_by_idx on public.record_merges (merged_by);
create index record_merges_txid_idx on public.record_merges (txid);

alter table public.record_merges enable row level security;
revoke all on public.record_merges from anon;
revoke insert, update, delete, truncate on public.record_merges from authenticated;
-- Whoever can see either record reads the merge, as its timeline shows it.
create policy record_merges_select on public.record_merges for select to authenticated
  using ((select private.can_see_record(workspace_id, object, kept_id)) or (select private.can_see_record(workspace_id, object, merged_id)));

-- "Merged the client Ridgeway Holdings into Ridgeway Holdings LLC", with what moved and what was picked, written as
-- merge_records records what moved. A person's line sits behind their client's wall, as delete's does.
create or replace function private.audit_record_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kept_label text;
  behind_client uuid;
begin
  if new.object = 'client' then
    select c.name into kept_label from public.clients c where c.id = new.kept_id;
  else
    select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email), p.client_id into kept_label, behind_client
    from public.people p where p.id = new.kept_id;
  end if;
  perform private.audit(new.workspace_id, new.object || '.merged',
    format('Merged the %s %s into %s', new.object, new.merged_name, kept_label),
    new.object, new.kept_id::text,
    jsonb_build_object('merged_id', new.merged_id, 'merged_name', new.merged_name, 'moved', new.moved, 'took', to_jsonb(new.took)),
    new.merged_by, null, behind_client);
  return null;
end;
$$;
revoke all on function private.audit_record_merge() from public, anon, authenticated;
create trigger record_merges_audit after update of moved on public.record_merges
  for each row execute function private.audit_record_merge();

-- Is this transaction merging from_id into to_id? Only merge_records writes the row it looks for.
create or replace function private.merging(kind text, from_id uuid, to_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.record_merges r
    where r.object = kind and r.merged_id = from_id and r.kept_id = to_id and r.txid = pg_catalog.txid_current()
  );
$$;
-- Members may execute it (every function, for the Postgres 17 image): it only reads, and they can't write the row.
revoke all on function private.merging(text, uuid, uuid) from public, anon;
grant execute on function private.merging(text, uuid, uuid) to authenticated, service_role;

-- As 20261206300000's, except that a merge moves a matter to the kept client.
create or replace function private.check_matter_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    (new.client_id is distinct from old.client_id and not private.merging('client', old.client_id, new.client_id))
    or new.workspace_id is distinct from old.workspace_id
    or new.created_by is distinct from old.created_by
  ) then
    raise exception 'a matter cannot move to another client or firm' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and (select auth.uid()) is not null and not private.can_read_client(new.client_id) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  if not exists (select 1 from public.clients c where c.id = new.client_id and c.workspace_id = new.workspace_id) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

-- As 20261209001000's, except that a merge moves a colleague's note, call or meeting to the kept record and
-- changes nothing else about it.
create or replace function private.check_activity_author()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from old.created_by then
    if tg_op = 'UPDATE'
       and (to_jsonb(new) - array['client_id', 'person_id']) = (to_jsonb(old) - array['client_id', 'person_id'])
       and (new.client_id is not distinct from old.client_id or private.merging('client', old.client_id, new.client_id))
       and (new.person_id is not distinct from old.person_id or private.merging('person', old.person_id, new.person_id)) then
      return new;
    end if;
    raise exception 'Only the colleague who logged this can change it.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- ───────────────────────────── 2. duplicate_dismissals ─────────────────────────────
create table public.duplicate_dismissals (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person')),
  low_id uuid not null,
  high_id uuid not null,
  dismissed_by uuid not null default auth.uid() references auth.users (id),
  dismissed_at timestamptz not null default now(),
  primary key (object, low_id, high_id),
  check (low_id < high_id)
);
create index duplicate_dismissals_workspace_idx on public.duplicate_dismissals (workspace_id);
create index duplicate_dismissals_dismissed_by_idx on public.duplicate_dismissals (dismissed_by);

-- Both records are the firm's, and the member can see both.
create or replace function private.can_see_pair(ws uuid, kind text, a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws)
    and case kind
      when 'client' then (select count(*) from public.clients c where c.id in (a, b) and c.workspace_id = ws) = 2
      when 'person' then (select count(*) from public.people p where p.id in (a, b) and p.workspace_id = ws) = 2
      else false
    end
    and private.can_see_record(ws, kind, a) and private.can_see_record(ws, kind, b);
$$;
revoke all on function private.can_see_pair(uuid, text, uuid, uuid) from public, anon;
grant execute on function private.can_see_pair(uuid, text, uuid, uuid) to authenticated, service_role;

alter table public.duplicate_dismissals enable row level security;
revoke all on public.duplicate_dismissals from anon;
revoke update, truncate on public.duplicate_dismissals from authenticated;
create policy duplicate_dismissals_select on public.duplicate_dismissals for select to authenticated
  using ((select private.can_see_pair(workspace_id, object, low_id, high_id)));
create policy duplicate_dismissals_insert on public.duplicate_dismissals for insert to authenticated
  with check (dismissed_by = (select auth.uid()) and (select private.can_see_pair(workspace_id, object, low_id, high_id)));
create policy duplicate_dismissals_delete on public.duplicate_dismissals for delete to authenticated
  using ((select private.can_see_pair(workspace_id, object, low_id, high_id)));

-- ───────────────────────────── 3. duplicate_pairs ─────────────────────────────
-- Live records sharing one of import's keys (a client by name, domain, email or phone; a person by full name,
-- email or phone), minus dismissed pairs, most shared keys first. Invoker: a record the reader can't see is
-- never paired.
create or replace function public.duplicate_pairs(target_object text, firm uuid, size integer default 200)
returns table (record_a uuid, record_b uuid, reasons text[])
language sql stable security invoker set search_path = '' as $$
  with keyed as (
    select c.id, c.name_folded as sort_name, k
    from public.clients c, unnest(private.import_keys(c.name, c.domain, c.email, c.phone)) k
    where target_object = 'client' and c.workspace_id = firm and c.deleted_at is null
    union all
    select p.id, p.name_folded, k
    from public.people p, unnest(private.import_keys(concat_ws(' ', p.first_name, p.last_name), null, p.email, p.phone)) k
    where target_object = 'person' and p.workspace_id = firm and p.deleted_at is null
  ),
  paired as (
    select a.id as record_a, b.id as record_b, min(a.sort_name) as sort_name,
      array_agg(distinct case left(a.k, 1) when 'n' then 'name' when 'd' then 'domain' when 'e' then 'email' else 'phone' end) as reasons
    from keyed a
    join keyed b on b.k = a.k and b.id > a.id
    group by a.id, b.id
  )
  select p.record_a, p.record_b, p.reasons
  from paired p
  where not exists (
    select 1 from public.duplicate_dismissals d
    where d.object = target_object and d.low_id = p.record_a and d.high_id = p.record_b
  )
  order by cardinality(p.reasons) desc, p.sort_name, p.record_a, p.record_b
  limit least(greatest(coalesce(size, 200), 1), 500)
$$;
revoke all on function public.duplicate_pairs(text, uuid, integer) from public, anon;
grant execute on function public.duplicate_pairs(text, uuid, integer) to authenticated, service_role;

-- ───────────────────────────── 4. merge_records ─────────────────────────────
-- Moves everything on `other` to `keep`, takes the values listed in `take` from `other` (as edits, with history
-- via merge), and sends `other` to Recently deleted. Security definer, so it can move what belongs to colleagues
-- (their follows, notices, notes); everything is checked in the caller's own name first. Answers rather than
-- raises each reason a merge can't happen:
--   missing            either record is gone, deleted, not the caller's to see, or they're the same
--   not_allowed        only owners, admins and attorneys merge
--   different_clients  two people at two clients may be two people
--   restricted         the other record has something on a matter the caller can't open
create or replace function public.merge_records(target_object text, keep uuid, other uuid, take text[] default '{}')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  tbl text;
  ws uuid;
  k_row jsonb;
  o_row jsonb;
  label text;
  kept_label text;
  prop text;
  allowed text[];
  seen jsonb;
  wanted jsonb;
  answer jsonb;
  merge_id uuid;
  moved_counts jsonb;
  n_matters integer := 0;
  n_people integer := 0;
  n_parties integer := 0;
  n_activities integer := 0;
  n_tasks integer := 0;
  n_documents integer := 0;
  n_emails integer := 0;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if target_object not in ('client', 'person') then
    raise exception 'Only clients and people are merged' using errcode = '22023';
  end if;
  take := coalesce(take, '{}');
  -- What one-at-a-time edits may change (update_property's list), less a client's name: a client's name is the
  -- only one in the firm, so the kept record's name stays.
  allowed := case target_object
    when 'client' then array['email', 'phone', 'status', 'responsible_id', 'originating_id', 'practice_area', 'domain',
                             'industry', 'address', 'source', 'ai_consent', 'client_since']
    else array['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'client_roles']
  end;
  foreach prop in array take loop
    if not (prop = any (allowed) or prop ~ '^properties\.[a-z][a-z0-9_]{0,39}$') then
      raise exception 'Only a listed property can be taken from the merged record' using errcode = '22023';
    end if;
  end loop;

  if keep is null or other is null or keep = other then
    return jsonb_build_object('merged', false, 'reason', 'missing');
  end if;

  -- Both rows, locked in a fixed order so two merges of one pair can't deadlock.
  tbl := case target_object when 'client' then 'clients' else 'people' end;
  execute format('select count(*) from (select 1 from public.%I t where t.id in ($1, $2) order by t.id for update) x', tbl)
    using keep, other;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into k_row using keep;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into o_row using other;
  if k_row is null or o_row is null
     or (k_row ->> 'workspace_id') is distinct from (o_row ->> 'workspace_id')
     or k_row ->> 'deleted_at' is not null or o_row ->> 'deleted_at' is not null
     or not private.can_see_record((k_row ->> 'workspace_id')::uuid, target_object, keep)
     or not private.can_see_record((o_row ->> 'workspace_id')::uuid, target_object, other) then
    return jsonb_build_object('merged', false, 'reason', 'missing');
  end if;
  ws := (k_row ->> 'workspace_id')::uuid;

  if not private.can_create_in_firm(ws) then
    return jsonb_build_object('merged', false, 'reason', 'not_allowed');
  end if;

  if target_object = 'person' and (k_row ->> 'client_id') is not null and (o_row ->> 'client_id') is not null
     and (k_row ->> 'client_id') <> (o_row ->> 'client_id') then
    return jsonb_build_object('merged', false, 'reason', 'different_clients');
  end if;

  -- Nothing moves that the caller can't see. A client's activities, tasks, documents and threads on a matter
  -- are on its own matters, so its matters and parties cover them.
  if target_object = 'client' then
    if exists (select 1 from public.matters m where m.client_id = other and not private.can_read_matter(m.id))
       or exists (select 1 from public.matter_parties mp where mp.client_id = other and not private.can_read_matter(mp.matter_id)) then
      return jsonb_build_object('merged', false, 'reason', 'restricted');
    end if;
  elsif exists (select 1 from public.matter_parties mp where mp.person_id = other and not private.can_read_matter(mp.matter_id))
     or exists (select 1 from public.activities a where a.person_id = other and a.matter_id is not null and not private.can_read_matter(a.matter_id))
     or exists (select 1 from public.tasks t where t.person_id = other and t.matter_id is not null and not private.can_read_matter(t.matter_id)) then
    return jsonb_build_object('merged', false, 'reason', 'restricted');
  end if;

  label := case target_object when 'client' then o_row ->> 'name'
    else coalesce(nullif(concat_ws(' ', o_row ->> 'first_name', o_row ->> 'last_name'), ''), o_row ->> 'email') end;
  kept_label := case target_object when 'client' then k_row ->> 'name'
    else coalesce(nullif(concat_ws(' ', k_row ->> 'first_name', k_row ->> 'last_name'), ''), k_row ->> 'email') end;

  -- The row the guards ask about. From here on, this transaction is a merge of exactly these two.
  insert into public.record_merges (workspace_id, object, kept_id, merged_id, merged_name, took, merged_by)
  values (ws, target_object, keep, other, left(label, 300), take, me)
  returning id into merge_id;

  perform set_config('spector.change_source', 'merge', true);

  -- The picks, as edits. A value the other doesn't hold is never taken: a merge clears nothing.
  foreach prop in array take loop
    if prop like 'properties.%' then
      wanted := o_row -> 'properties' -> substr(prop, 12);
      seen := coalesce(k_row -> 'properties' -> substr(prop, 12), 'null'::jsonb);
    else
      wanted := o_row -> prop;
      seen := coalesce(k_row -> prop, 'null'::jsonb);
    end if;
    continue when wanted is null or wanted = 'null'::jsonb or wanted = seen;
    answer := public.update_property(target_object, keep, prop, seen, wanted);
    if not coalesce((answer ->> 'saved')::boolean, false) then
      raise exception 'The kept record changed while it was being merged.' using errcode = '40001';
    end if;
  end loop;

  -- A person with no client takes the other's, with its roles.
  if target_object = 'person' and (k_row ->> 'client_id') is null and (o_row ->> 'client_id') is not null then
    update public.people p
    set client_id = (o_row ->> 'client_id')::uuid,
        client_roles = case when cardinality(p.client_roles) = 0
                            then array(select jsonb_array_elements_text(o_row -> 'client_roles')) else p.client_roles end
    where p.id = keep;
  end if;

  if target_object = 'client' then
    update public.matters set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_matters = row_count;
    update public.people set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_people = row_count;
    -- A party the kept client already is (same matter, same role) is dropped rather than doubled; of the two,
    -- the one still on the matter stays.
    delete from public.matter_parties d using public.matter_parties k
    where d.client_id = other and k.client_id = keep and k.matter_id = d.matter_id and k.role = d.role
      and not (d.removed_at is null and k.removed_at is not null);
    delete from public.matter_parties k using public.matter_parties d
    where k.client_id = keep and d.client_id = other and k.matter_id = d.matter_id and k.role = d.role;
    update public.matter_parties set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_parties = row_count;
    -- Matters first: an activity, task, document or thread on a matter is on its matter's client.
    update public.activities set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_activities = row_count;
    update public.tasks set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_tasks = row_count;
    update public.documents set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_documents = row_count;
    update public.mail_threads set client_id = keep where client_id = other and workspace_id = ws;
    get diagnostics n_emails = row_count;
    moved_counts := jsonb_build_object('matters', n_matters, 'people', n_people, 'parties', n_parties, 'activities', n_activities,
      'tasks', n_tasks, 'documents', n_documents, 'emails', n_emails);
  else
    delete from public.matter_parties d using public.matter_parties k
    where d.person_id = other and k.person_id = keep and k.matter_id = d.matter_id and k.role = d.role
      and not (d.removed_at is null and k.removed_at is not null);
    delete from public.matter_parties k using public.matter_parties d
    where k.person_id = keep and d.person_id = other and k.matter_id = d.matter_id and k.role = d.role;
    update public.matter_parties set person_id = keep where person_id = other and workspace_id = ws;
    get diagnostics n_parties = row_count;
    update public.activities set person_id = keep where person_id = other and workspace_id = ws;
    get diagnostics n_activities = row_count;
    update public.tasks set person_id = keep where person_id = other and workspace_id = ws;
    get diagnostics n_tasks = row_count;
    moved_counts := jsonb_build_object('parties', n_parties, 'activities', n_activities, 'tasks', n_tasks);
  end if;

  -- Everyone's follows, segment memberships and notices, never doubled; the pin, if the kept record has none,
  -- still in the name of whoever pinned it.
  delete from public.follows f
  where f.object = target_object and f.record_id = other
    and exists (select 1 from public.follows g where g.user_id = f.user_id and g.object = target_object and g.record_id = keep);
  update public.follows set record_id = keep where object = target_object and record_id = other;
  delete from public.segment_members s
  where s.record_id = other and s.workspace_id = ws
    and exists (select 1 from public.segment_members t where t.segment_id = s.segment_id and t.record_id = keep);
  update public.segment_members set record_id = keep where record_id = other and workspace_id = ws;
  update public.notifications set record_id = keep where object = target_object and record_id = other and workspace_id = ws;
  if not exists (select 1 from public.record_pins rp where rp.object = target_object and rp.record_id = keep) then
    insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by, pinned_at)
    select rp.workspace_id, rp.object, keep, rp.activity_id, rp.pinned_by, rp.pinned_at
    from public.record_pins rp where rp.object = target_object and rp.record_id = other;
  end if;
  delete from public.record_pins where object = target_object and record_id = other;

  -- To Recently deleted, as delete does: in the caller's name, now.
  execute format('update public.%I set deleted_at = now() where id = $1', tbl) using other;

  -- Its audit line is written as the counts are (private.audit_record_merge).
  update public.record_merges set moved = moved_counts where id = merge_id;
  perform set_config('spector.change_source', '', true);

  return jsonb_build_object('merged', true, 'moved', moved_counts);
end;
$$;
revoke all on function public.merge_records(text, uuid, uuid, text[]) from public, anon;
grant execute on function public.merge_records(text, uuid, uuid, text[]) to authenticated, service_role;

-- ───────────────────────────── 5. the timeline ─────────────────────────────
-- As 20261209001500's, with a merge on both records: "Merged X into this record" on the kept one, "Merged into Y"
-- on the merged one. Its id is the other record's.
create or replace function public.timeline(
  target_object text,
  target_id uuid,
  kinds text[] default null,
  by_member uuid default null,
  before_at timestamptz default null,
  before_key text default null,
  size integer default 50,
  pinned_only boolean default false
)
returns table (
  key text,
  kind text,
  id uuid,
  at timestamptz,
  by_id uuid,
  by_name text,
  title text,
  body text,
  matter_id uuid,
  matter_number text,
  person_id uuid,
  data jsonb,
  pinned boolean
)
language sql stable security invoker set search_path = '' as $$
  with items as (
    select a.kind::text as kind, a.id::text as ref, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}'))) as data
    from public.activities a
    where a.deleted_at is null
      and ((target_object = 'client' and a.client_id = target_id)
        or (target_object = 'person' and a.person_id = target_id)
        or (target_object = 'matter' and a.matter_id = target_id))
    union all
    select 'task', t.id::text, t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id)
        or (target_object = 'person' and t.person_id = target_id)
        or (target_object = 'matter' and t.matter_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id::text, m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
           jsonb_build_object(
             'messages', counted.n,
             'last_from', coalesce(nullif(last.from_name, ''), last.from_address, ''),
             'last_inbound', coalesce(last.direction::text = 'inbound', false)
           )
    from public.mail_threads m
    join public.mailboxes b on b.id = m.mailbox_id
    cross join lateral (select count(*)::int as n from public.mail_messages x where x.thread_id = m.id) counted
    left join lateral (
      select x.direction, x.from_name, x.from_address, x.body_text
      from public.mail_messages x where x.thread_id = m.id
      order by x.sent_at desc limit 1
    ) last on true
    where (target_object = 'client' and m.client_id = target_id)
       or (target_object = 'matter' and m.matter_id = target_id)
    union all
    -- A move between stages. A matter placed in its first work stage as it opens hasn't moved there:
    -- its move to Open says so. Its id is the matter's, for opening it.
    select 'stage', lpad(pc.id::text, 19, '0'), sm.id, pc.changed_at, pc.changed_by,
           'Moved to ' || coalesce(ts.name, 'a stage since removed'), '', sm.id, null::uuid,
           jsonb_build_object('from', fs.name, 'to', ts.name, 'pipeline', tp.name,
             'matter_number', sm.number, 'matter_name', sm.name)
    from public.property_changes pc
    join public.matters sm on sm.id = pc.record_id
    left join public.pipeline_stages ts on ts.id::text = pc.new_value #>> '{}'
    left join public.pipelines tp on tp.id = ts.pipeline_id
    left join public.pipeline_stages fs on fs.id::text = pc.old_value #>> '{}'
    where pc.object = 'matter'
      and jsonb_typeof(pc.new_value) = 'string'
      and (pc.property = 'intake_stage_id' or (pc.property = 'work_stage_id' and jsonb_typeof(pc.old_value) = 'string'))
      and sm.deleted_at is null
      and ((target_object = 'matter' and sm.id = target_id) or (target_object = 'client' and sm.client_id = target_id))
    union all
    -- A merge, on both records.
    select 'merge', r.id::text,
           case when r.kept_id = target_id then r.merged_id else r.kept_id end,
           r.merged_at, r.merged_by,
           case when r.kept_id = target_id then 'Merged ' || r.merged_name || ' into this record'
                else 'Merged into ' || coalesce(kept.name, 'another record') end,
           '', null::uuid, null::uuid,
           jsonb_build_object(
             'role', case when r.kept_id = target_id then 'kept' else 'merged' end,
             'other_id', case when r.kept_id = target_id then r.merged_id else r.kept_id end,
             'other_name', case when r.kept_id = target_id then r.merged_name else kept.name end,
             'moved', r.moved,
             'took', to_jsonb(r.took))
    from public.record_merges r
    left join lateral (
      select c.name from public.clients c where r.object = 'client' and c.id = r.kept_id
      union all
      select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email)
      from public.people p where r.object = 'person' and p.id = r.kept_id
    ) kept on true
    where r.object = target_object and (r.kept_id = target_id or r.merged_id = target_id)
  ),
  keyed as (
    select i.kind || ':' || i.ref as key, i.* from items i
  ),
  pin as (
    select rp.activity_id from public.record_pins rp where rp.object = target_object and rp.record_id = target_id
  )
  select k.key, k.kind, k.id, k.at, k.by_id,
         case when k.by_id is null then null else coalesce(nullif(p.display_name, ''), p.email, 'Former member') end,
         k.title, k.body, k.matter_id, mt.number, k.person_id, k.data,
         k.kind = 'note' and k.id in (select pin.activity_id from pin)
  from keyed k
  left join public.profiles p on p.id = k.by_id
  left join public.matters mt on mt.id = k.matter_id
  where (kinds is null or k.kind = any (kinds))
    and (by_member is null or k.by_id = by_member)
    and (before_at is null or (k.at, k.key) < (before_at, before_key))
    and (not pinned_only or (k.kind = 'note' and k.id in (select pin.activity_id from pin)))
  order by k.at desc, k.key desc
  limit least(greatest(coalesce(size, 50), 1), 200)
$$;
