-- The firm profile (Phase 1, Slice 1): the firm's size, the states it practises in, its practice areas and fee
-- models, and who sees a new matter. The plan's guided setup starts here, and the profile drives its
-- recommendations (the template gallery, the new-matter form).
--
-- 1. The profile is columns on the firm's own row. Only firms fill them; a personal workspace keeps them empty,
--    and the audit trigger skips it as before.
-- 2. The lists are fixed and match @spector/core's (packages/core/src/firm/profile.ts). Each list column holds
--    each value at most once; packages/db/test/firm-profile.test.ts tries every app value against these checks.
-- 3. Owners and admins edit the profile: the existing workspaces_update_admin policy already says so, and the
--    column grant below names the new columns.
-- 4. New matters stay open to their team only unless the firm opens them. Firms that exist keep what they had;
--    widening access is the firm's choice, never a migration's. Walled is a choice for one matter, never a default.
-- 5. Every change is one audit line: the profile fields a save changed, named in one sentence, and the
--    new-matter choice on its own line, because it decides who sees client data.

-- ───────────────────────────── a set from a list ─────────────────────────────
-- True when `a` is a flat list of values from `allowed`, each at most once and none null. Check constraints
-- can't hold a subquery, so the duplicate test lives here.
create or replace function private.is_set_of(a text[], allowed text[])
returns boolean language sql immutable set search_path = '' as $$
  select a operator(pg_catalog.<@) allowed
     and coalesce(pg_catalog.array_ndims(a), 1) = 1
     and pg_catalog.cardinality(a) = (select count(distinct x) from pg_catalog.unnest(a) as x)
$$;
-- Check constraints run it as whoever writes the row (Postgres 17 rule, 20261207500000: members may execute
-- every function; this one reads nothing).
revoke all on function private.is_set_of(text[], text[]) from public, anon;
grant execute on function private.is_set_of(text[], text[]) to authenticated, service_role;

-- ───────────────────────────── the profile ─────────────────────────────
alter table public.workspaces
  add column size text
    check (size in ('solo', '2_10', '11_50', '51_200', '201_plus')),
  add column states text[] not null default '{}'
    check (private.is_set_of(states, array[
      'AL', 'AK', 'AS', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'GU', 'HI', 'ID', 'IL', 'IN', 'IA',
      'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC',
      'ND', 'MP', 'OH', 'OK', 'OR', 'PA', 'PR', 'RI', 'SC', 'SD', 'TN', 'TX', 'VI', 'UT', 'VT', 'VA', 'WA', 'WV',
      'WI', 'WY'
    ])),
  add column practice_areas text[] not null default '{}'
    check (private.is_set_of(practice_areas, array[
      'bankruptcy', 'business', 'criminal_defense', 'employment', 'estate_planning', 'family', 'immigration',
      'intellectual_property', 'litigation', 'personal_injury', 'real_estate', 'tax'
    ])),
  add column fee_models text[] not null default '{}'
    check (private.is_set_of(fee_models, array['hourly', 'flat', 'contingency', 'retainer', 'subscription'])),
  add column new_matter_access public.matter_access not null default 'team'
    check (new_matter_access in ('open', 'team'));

grant update (name, timezone, size, states, practice_areas, fee_models, new_matter_access) on public.workspaces to authenticated;

-- ───────────────────────────── audit ─────────────────────────────
-- Firm workspaces: created, renamed, time zone changed (as before), profile changed, new-matter access changed.
create or replace function private.audit_workspace()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  fields text[] := '{}';
  words text[] := '{}';
  n integer;
begin
  if new.kind <> 'org' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.audit(new.id, 'firm.created', format('Created %s', new.name),
      'workspace', new.id::text, '{}'::jsonb, new.created_by);
    return null;
  end if;

  if new.name is distinct from old.name then
    perform private.audit(new.id, 'firm.renamed', format('Renamed the firm from %s to %s', old.name, new.name),
      'workspace', new.id::text, jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  if new.timezone is distinct from old.timezone then
    perform private.audit(new.id, 'firm.timezone_changed',
      format('Changed the firm''s time zone from %s to %s', old.timezone, new.timezone),
      'workspace', new.id::text, jsonb_build_object('from', old.timezone, 'to', new.timezone));
  end if;

  if new.size is distinct from old.size then
    fields := fields || 'size'::text; words := words || 'size'::text;
  end if;
  if new.states is distinct from old.states then
    fields := fields || 'states'::text; words := words || 'states'::text;
  end if;
  if new.practice_areas is distinct from old.practice_areas then
    fields := fields || 'practice_areas'::text; words := words || 'practice areas'::text;
  end if;
  if new.fee_models is distinct from old.fee_models then
    fields := fields || 'fee_models'::text; words := words || 'fee models'::text;
  end if;
  n := cardinality(words);
  if n > 0 then
    perform private.audit(new.id, 'firm.profile_changed',
      format('Changed the firm''s %s',
        case when n = 1 then words[1]
             else array_to_string(words[1:n - 1], ', ') || ' and ' || words[n] end),
      'workspace', new.id::text, jsonb_build_object('fields', to_jsonb(fields)));
  end if;

  if new.new_matter_access is distinct from old.new_matter_access then
    perform private.audit(new.id, 'firm.new_matter_access_changed',
      case when new.new_matter_access = 'open' then 'New matters are now open to the firm'
           else 'New matters are now open to their team only' end,
      'workspace', new.id::text,
      jsonb_build_object('from', old.new_matter_access::text, 'to', new.new_matter_access::text));
  end if;
  return null;
end;
$$;

drop trigger workspaces_audit on public.workspaces;
create trigger workspaces_audit
  after insert or update of name, timezone, size, states, practice_areas, fee_models, new_matter_access
  on public.workspaces
  for each row execute function private.audit_workspace();
