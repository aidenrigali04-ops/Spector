-- M1 Clients and matters: whoever leads a matter can open it (docs/phases/m1-clients-and-matters.md).
--
-- "Lead attorney" is a property of a matter. Who can open the matter is its access and its team. Choosing a lead never
-- touched the team, so an attorney given a matter to lead couldn't open it unless they were an owner or an admin.
--
-- 1. A new matter's lead attorney joins its team as a lead, beside whoever made it.
-- 2. A new lead on a matter joins its team the same way when whoever chooses them could add them there
--    (private.can_manage_matter). When they couldn't, the choice stands only if the new lead can open the matter as it
--    is: choosing a lead is never a way past who can open a matter.
-- 3. A walled matter's team is its wall, so nobody is added there by the way: they're added to the team first.
-- 4. A matter that goes from the whole firm to its team takes its lead attorney along. One that was walled doesn't:
--    whoever leads it from outside stays out until they're added.
-- 5. Who may share a matter and answer requests for it is whoever leads its team, and the owners and admins who can open
--    it. Being named its lead attorney gives a place on the team, by 1, 2 and 4, and no say by itself.
-- 6. Bulk edit leaves out the matters where it can't be done and lists them, and its Undo takes the places it gave, and
--    gives none. Undo also puts back what it can when one record can't take its old value: before, it all failed.
-- 7. Matters that already have a lead who can't open them, or who's a plain member of their team, are put right by the
--    same rule, unless somebody took them off the team. A walled matter lets nobody in; its page says so
--    (public.matter_lead_shut_out).

-- Every table this changes, at once and before anything else. One after another, they'd deadlock with somebody at
-- work: a change to a matter, say, writes a notice. It waits a tenth of a second for each, then lets go of them all and
-- tries again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      -- Whoever joins a team joins its channel in Messages with it.
      lock table public.matters, public.matter_team, public.channels, public.channel_members in exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── what choosing a lead does ─────────────────────────────
-- What `who` leading matter `m` means for its team, for whoever is asking (the server, when nobody is signed in):
--   leads    they lead its team already
--   joins    they join it as a lead
--   rises    they're on it, and become a lead
--   opens    whoever asks can't change the team, and they can open the matter as it is
--   walled   only its team opens it, and they aren't on it
--   shut     they can't open it, and whoever asks can't change the team
-- Null for someone who can't read the matter.
create or replace function private.lead_place(m uuid, who uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  asks uuid := (select auth.uid());
  held public.matter_team_role;
begin
  if asks is not null and not private.can_read_matter(m) then
    return null;
  end if;
  select t.role into held from public.matter_team t where t.matter_id = m and t.user_id = who;
  if held = 'lead' then
    return 'leads';
  end if;
  if asks is not null and not private.can_manage_matter(m) then
    return case when private.agreement_member_reads_matter(who, m) then 'opens' else 'shut' end;
  end if;
  if held is not null then
    return 'rises';
  end if;
  return case when (select x.access from public.matters x where x.id = m) = 'walled' then 'walled' else 'joins' end;
end;
$$;
revoke all on function private.lead_place(uuid, uuid) from public, anon;
grant execute on function private.lead_place(uuid, uuid) to authenticated, service_role;

create or replace function private.bring_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  chosen boolean := tg_op = 'INSERT';
  place text := 'joins';
begin
  if coalesce(current_setting('spector.lead_put_back', true), '') = 'on' then
    return null; -- Undo of a bulk change: the matter goes back to how it was, and so does its team.
  end if;
  if tg_op = 'UPDATE' then
    chosen := new.lead_id is distinct from old.lead_id;
    place := private.lead_place(new.id, new.lead_id);
  end if;

  if chosen and place = 'shut' then
    raise exception 'They can''t open this matter. Whoever manages it adds them to its team first.'
      using errcode = '42501', hint = 'lead_cant_open';
  end if;
  if chosen and place = 'walled' and (select auth.uid()) is not null then
    raise exception 'Only this matter''s team can open it. Add them to the team first.'
      using errcode = '42501', hint = 'lead_not_on_team';
  end if;

  -- When nobody chose them just now, they may have left the firm and still be named as its lead.
  if (chosen and place in ('joins', 'rises')) or (place = 'joins' and exists (
    select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = new.lead_id)) then
    -- They hear that the matter is theirs to lead (private.notify_matter), so not also that they're on its team.
    perform set_config('spector.lead_joins', case when chosen then 'on' else '' end, true);
    insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by)
    values (new.id, new.workspace_id, new.lead_id, 'lead', coalesce((select auth.uid()), new.created_by))
    on conflict (matter_id, user_id) do update set role = 'lead' where matter_team.role <> 'lead';
    perform set_config('spector.lead_joins', '', true);
  end if;
  return null;
end;
$$;
revoke all on function private.bring_lead() from public, anon, authenticated;

-- Triggers fire in name order: after "matters_lead" has put whoever made the matter on its team, and before the
-- channel, the notices and the requests that wait for a lead (matters_follow_channel, matters_notify, matters_tell_…).
create trigger matters_lead_on_team after insert on public.matters
  for each row when (new.lead_id is not null) execute function private.bring_lead();
create trigger matters_bring_lead after update of lead_id, access on public.matters
  for each row when (new.lead_id is not null and (new.lead_id is distinct from old.lead_id or (new.access = 'team' and old.access = 'open')))
  execute function private.bring_lead();

-- 20261223001100's, quiet when somebody joins as the lead they were just made.
create or replace function private.notify_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('spector.lead_joins', true), '') = 'on' then
    return null;
  end if;
  perform private.notify(new.workspace_id, new.user_id, 'team', 'matter', new.matter_id, null, null, null, auth.uid());
  return null;
end;
$$;
revoke all on function private.notify_team() from public, anon, authenticated;

-- ───────────────────────────── in bulk ─────────────────────────────
-- Assign lead: every matter where it can be done. Returns bulk_update's answer, with the place each changed matter's
-- team gave the lead (`team`: joined or promoted), and `refused`: the matters left as they were.
create or replace function private.bulk_update_lead(ids uuid[], value jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  who uuid := (jsonb_populate_record(null::public.matters, jsonb_build_object('lead_id', coalesce(value, 'null'::jsonb)))).lead_id;
  changed jsonb;
  refused jsonb;
begin
  perform private.bulk_limit(cardinality(ids));
  with prior as materialized (
    select t.id, t.lead_id as was
      from public.matters t
     where t.id = any (ids) and t.deleted_at is null
       -- Theirs already, and they can't open it: choosing them again puts them on its team, as choosing them would.
       and (t.lead_id is distinct from who or public.matter_lead_shut_out(t.id) is not null)
       for update
  ), placed as materialized (
    select p.id, p.was, case when who is null then 'opens' else private.lead_place(p.id, who) end as place from prior p
  ), done as (
    update public.matters t set lead_id = who
      from placed p
     where t.id = p.id and p.place not in ('walled', 'shut') and p.was is distinct from who
    returning t.id
  )
  select
    coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'before', p.was) || case p.place
        when 'joins' then '{"team": "joined"}'::jsonb
        when 'rises' then '{"team": "promoted"}'::jsonb
        else '{}'::jsonb
      end) filter (where d.id is not null or (p.was = who and p.place = 'joins')), '[]'::jsonb),
    coalesce(jsonb_agg(p.id) filter (where p.place in ('walled', 'shut')), '[]'::jsonb)
  into changed, refused
  from placed p left join done d on d.id = p.id;

  insert into public.matter_team (matter_id, workspace_id, user_id, role)
  select t.id, t.workspace_id, who, 'lead' from public.matters t
  where t.id = any (array(select (c ->> 'id')::uuid from jsonb_array_elements(changed) c where c ->> 'before' = who::text))
  on conflict (matter_id, user_id) do nothing;

  return jsonb_build_object(
    'changed', changed,
    'unchanged', (select count(distinct x) from unnest(ids) x) - jsonb_array_length(changed) - jsonb_array_length(refused),
    'refused', refused);
end;
$$;

-- Puts back what each record held, where it still holds what the bulk change set. Returns the ones put back.
create or replace function private.bulk_put_back(tbl text, property text, value jsonb, changes jsonb)
returns uuid[]
language plpgsql security invoker set search_path = '' as $$
declare
  back uuid[];
begin
  execute format(
    'with undo as (
       select (c ->> ''id'')::uuid as id, coalesce(c -> ''before'', ''null''::jsonb) as was
         from jsonb_array_elements($1) c
     ), done as (
       update public.%1$I t set %2$I = r.%2$I
         from undo u, lateral jsonb_populate_record(null::public.%1$I, jsonb_build_object(%3$L, u.was)) r
        -- The ids by themselves too: joined on alone, one made from JSON has every record of the firm read.
        where t.id = u.id and t.id = any ($3) and t.deleted_at is null and (to_jsonb(t) -> %3$L) = $2
       returning t.id
     )
     select coalesce(array_agg(id), ''{}'') from done',
    tbl, bulk_put_back.property, bulk_put_back.property)
  into back
  using changes, value, array(select (c ->> 'id')::uuid from jsonb_array_elements(changes) c);
  return back;
end;
$$;

-- Undo of Assign lead takes back the places on a team it gave: whoever joined leaves, and a member is a member again.
-- Only a place whoever undoes it gave, and never the last lead's (private.keep_a_lead).
create or replace function private.bulk_lead_places_back(who uuid, changes jsonb, back uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  one record;
begin
  for one in
    select (c ->> 'id')::uuid as id, c ->> 'team' as team
      from jsonb_array_elements(changes) c
     where c ->> 'team' in ('joined', 'promoted') and (c ->> 'id')::uuid = any (back)
  loop
    begin
      if one.team = 'joined' then
        delete from public.matter_team t where t.matter_id = one.id and t.user_id = who and t.added_by = (select auth.uid());
      else
        update public.matter_team t set role = 'member' where t.matter_id = one.id and t.user_id = who and t.role = 'lead';
      end if;
    exception when check_violation then
      null; -- The only lead its team has now.
    end;
  end loop;
end;
$$;

revoke all on function private.bulk_update_lead(uuid[], jsonb), private.bulk_put_back(text, text, jsonb, jsonb),
  private.bulk_lead_places_back(uuid, jsonb, uuid[]) from public, anon;
grant execute on function private.bulk_update_lead(uuid[], jsonb), private.bulk_put_back(text, text, jsonb, jsonb),
  private.bulk_lead_places_back(uuid, jsonb, uuid[]) to authenticated, service_role;

-- 20261223001200's, with a matter's lead set by private.bulk_update_lead.
create or replace function public.bulk_update(target_object text, ids uuid[], property text, value jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text := private.bulk_custom_key(bulk_update.property);
  tbl text;
  wanted jsonb;
  changed jsonb;
begin
  if k is not null then
    return private.bulk_update_custom(target_object, ids, k, value);
  end if;
  tbl := private.bulk_target(target_object, bulk_update.property);
  if tbl = 'matters' and bulk_update.property = 'lead_id' then
    return private.bulk_update_lead(ids, value);
  end if;
  perform private.bulk_limit(cardinality(ids));

  -- The value as the column stores it: a value that can't be stored fails here, before anything changes.
  execute format('select to_jsonb(r) -> %L from jsonb_populate_record(null::public.%I, $1) r', bulk_update.property, tbl)
    into wanted using jsonb_build_object(bulk_update.property, coalesce(value, 'null'::jsonb));

  -- One statement. The rows are locked as they're read, so "before" is what each held when it changed.
  execute format(
    'with prior as (
       select t.id, to_jsonb(t) -> %2$L as was
         from public.%1$I t
        where t.id = any($2) and t.deleted_at is null and (to_jsonb(t) -> %2$L) is distinct from $3
          for update
     ), done as (
       update public.%1$I t set %3$I = r.%3$I
         from jsonb_populate_record(null::public.%1$I, $1) r, prior p
        where t.id = p.id
       returning t.id
     )
     select coalesce(jsonb_agg(jsonb_build_object(''id'', p.id, ''before'', p.was)), ''[]''::jsonb)
       from prior p join done d on d.id = p.id',
    tbl, bulk_update.property, bulk_update.property)
  into changed
  using jsonb_build_object(bulk_update.property, wanted), ids, wanted;

  return jsonb_build_object(
    'changed', changed,
    'unchanged', (select count(distinct x) from unnest(ids) x) - jsonb_array_length(changed));
end;
$$;

-- 20261223001200's, going one record at a time when one of them can't take its old value back (someone who has left
-- the firm, say), so the rest still do. `kept` counts those, as it does for a firm's own property.
create or replace function public.bulk_revert(target_object text, property text, value jsonb, changes jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text := private.bulk_custom_key(bulk_revert.property);
  tbl text;
  wanted jsonb;
  total integer;
  one jsonb;
  back uuid[];
  kept integer := 0;
begin
  if k is not null then
    return private.bulk_revert_custom(target_object, k, value, changes);
  end if;
  tbl := private.bulk_target(target_object, bulk_revert.property);
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Undo needs the list of changes' using errcode = '22023';
  end if;
  total := jsonb_array_length(changes);
  perform private.bulk_limit(total);

  execute format('select to_jsonb(r) -> %L from jsonb_populate_record(null::public.%I, $1) r', bulk_revert.property, tbl)
    into wanted using jsonb_build_object(bulk_revert.property, coalesce(value, 'null'::jsonb));

  perform set_config('spector.lead_put_back', 'on', true);
  begin
    back := private.bulk_put_back(tbl, bulk_revert.property, wanted, changes);
  exception when integrity_constraint_violation or insufficient_privilege then
    back := '{}';
    for one in select c from jsonb_array_elements(changes) c loop
      begin
        back := back || private.bulk_put_back(tbl, bulk_revert.property, wanted, jsonb_build_array(one));
      exception when integrity_constraint_violation or insufficient_privilege then
        kept := kept + 1;
      end;
    end loop;
  end;
  perform set_config('spector.lead_put_back', '', true);

  if tbl = 'matters' and bulk_revert.property = 'lead_id' and jsonb_typeof(wanted) = 'string' then
    perform private.bulk_lead_places_back((wanted #>> '{}')::uuid, changes, back);
  end if;
  return jsonb_build_object('reverted', cardinality(back), 'skipped', total - cardinality(back) - kept, 'kept', kept);
end;
$$;

-- ───────────────────────────── what a matter's page says ─────────────────────────────
-- Null when a matter's lead attorney can open it, when it has none, and when they've left the firm (it shows that
-- already). Otherwise what whoever asks can do about it: 'add' them to its team, or 'ask' someone who can.
create or replace function public.matter_lead_shut_out(p_matter uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  leads uuid;
begin
  if not private.can_read_matter(p_matter) then
    return null;
  end if;
  select m.lead_id into leads
  from public.matters m
  join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = m.lead_id
  where m.id = p_matter;
  if leads is null or private.agreement_member_reads_matter(leads, p_matter) then
    return null;
  end if;
  return case when private.can_manage_matter(p_matter) then 'add' else 'ask' end;
end;
$$;
revoke all on function public.matter_lead_shut_out(uuid) from public, anon;
grant execute on function public.matter_lead_shut_out(uuid) to authenticated, service_role;

-- ───────────────────────────── who has the say on who can open it ─────────────────────────────
-- 20261224012310's: a matter's lead attorney no longer has it by being named. Anyone who can open a matter may choose its
-- lead, themselves too.
create or replace function private.can_decide_access(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_manage_matter(m);
$$;

-- 20261228000910's two, for whoever isn't signed in: the same answer, and who hears of a request.
create or replace function private.answers_for(who uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who answers for a matter' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.matters m
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = who
    where m.id = p_matter and private.agreement_member_reads_matter(who, m.id)
      and (wm.role in ('owner', 'admin') or exists (
        select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = who and t.role = 'lead')));
end;
$$;
create or replace function private.access_answerers(p_matter uuid)
returns setof uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who answers for a matter' using errcode = 'insufficient_privilege';
  end if;
  return query
    with can as (
      select wm.user_id, exists (
               select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = wm.user_id and t.role = 'lead') as leads
      from public.matters m
      join public.workspace_members wm on wm.workspace_id = m.workspace_id
      where m.id = p_matter and private.answers_for(wm.user_id, m.id)
        and not exists (select 1 from public.notification_preferences p
                        where p.workspace_id = m.workspace_id and p.user_id = wm.user_id and not p.assignments)
    )
    select c.user_id from can c where c.leads or not exists (select 1 from can l where l.leads);
end;
$$;

-- ───────────────────────────── matters whose lead isn't one of their team's leads ─────────────────────────────
-- Where whoever chose the lead (whoever made the matter, when nobody chose since) could have made them one, and nobody
-- has taken them off the team, or made them a plain member, since. A lead who can open the matter without a place on its
-- team stays as they are. The log says that Spector did it, today: nobody at the firm did.
alter table public.matter_team disable trigger matter_team_audit;
with due as materialized (
  select m.id, m.workspace_id, m.lead_id, held.role as held, chose.id as chosen_by
  from public.matters m
  join public.workspace_members led on led.workspace_id = m.workspace_id and led.user_id = m.lead_id
  left join public.matter_team held on held.matter_id = m.id and held.user_id = m.lead_id
  cross join lateral (
    select coalesce((
      select pc.changed_by from public.property_changes pc
      where pc.object = 'matter' and pc.record_id = m.id and pc.property = 'lead_id' and pc.new_value #>> '{}' = m.lead_id::text
      order by pc.changed_at desc, pc.id desc limit 1), m.created_by) as id) chose
  join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = chose.id
  where m.deleted_at is null
    and (held.role = 'member' or (held.role is null and m.access <> 'walled' and not private.agreement_member_reads_matter(m.lead_id, m.id)))
    and private.agreement_member_reads_matter(chose.id, m.id)
    and (wm.role in ('owner', 'admin')
      or exists (select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = chose.id and t.role = 'lead'))
    and not exists (select 1 from public.audit_events a
      where a.matter_id = m.id and a.subject_user_id = m.lead_id and a.action in ('matter_team_removed', 'matter_team_role_changed'))
), joined as (
  insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by)
  select d.id, d.workspace_id, d.lead_id, 'lead', d.chosen_by from due d where d.held is null
  returning matter_id, workspace_id, user_id, 'matter_team_added' as action, '{"role": "lead"}'::jsonb as detail
), risen as (
  update public.matter_team t set role = 'lead' from due d
  where d.held = 'member' and t.matter_id = d.id and t.user_id = d.lead_id
  returning t.matter_id, t.workspace_id, t.user_id, 'matter_team_role_changed' as action, '{"from": "member", "to": "lead"}'::jsonb as detail
)
insert into public.audit_events (workspace_id, actor_id, actor_label, action, matter_id, subject_user_id, detail)
select x.workspace_id, w.created_by, 'Spector', x.action, x.matter_id, x.user_id, x.detail
from (select * from joined union all select * from risen) x join public.workspaces w on w.id = x.workspace_id;
alter table public.matter_team enable trigger matter_team_audit;

-- Who hears of a request that's still waiting changed with that: whoever no longer answers for its matter lets go of what
-- they haven't read, and a request nobody has is told again.
delete from public.notifications n
where n.kind = 'access_request' and n.read_at is null and not private.answers_for(n.user_id, n.record_id);
insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id, created_at)
select r.workspace_id, who, 'access_request', 'matter', r.matter_id, r.id, r.requester_id, r.created_at
from public.access_requests r cross join lateral private.access_answerers(r.matter_id) who
where r.status = 'pending' and who <> r.requester_id
  and not exists (select 1 from public.notifications n where n.access_request_id = r.id and n.kind = 'access_request');
