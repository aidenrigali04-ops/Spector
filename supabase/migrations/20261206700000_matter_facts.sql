-- The matter fact sheet (C5).
--
-- A fact is a short labelled value a person approved for a matter: a party, the court, the jurisdiction, a
-- key date, a position, or anything else. Spector proposes facts from documents in a matter chat, but a
-- proposal is stored nowhere until a person adds it; the row records who approved it (always the person
-- adding it) and who last changed it.
--
-- A fact follows its matter's wall: anyone who can read the matter reads, adds, changes and deletes its
-- facts; nobody else sees them. For a signed-in person, a walled matter's id and a missing one fail the same
-- way ('matter not found', 23503), ahead of row-level security. A fact never moves to another matter or firm
-- and keeps its approver. Each addition, change and removal leaves one line on the matter's trail, with the
-- fact's label.

create table public.matter_facts (
  id uuid primary key default gen_random_uuid(),
  matter_id uuid not null references public.matters (id) on delete cascade,
  workspace_id uuid not null,
  kind text not null check (kind in ('party', 'court', 'jurisdiction', 'key_date', 'position', 'other')),
  label text not null check (length(label) between 1 and 120),
  value text not null check (length(value) between 1 and 1000),
  source_quote text,
  approved_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz
);
create index matter_facts_matter_id_idx on public.matter_facts (matter_id, created_at);
create index matter_facts_approved_by_idx on public.matter_facts (approved_by);

-- ───────────────────────────── integrity ─────────────────────────────
-- A new fact takes its matter's firm; a fact never moves, keeps its approver and creation time; a change
-- stamps who and when.
create or replace function private.check_matter_fact()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
    if new.workspace_id is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    new.created_at := now();
    new.updated_by := null;
    new.updated_at := null;
  else
    if new.matter_id is distinct from old.matter_id
      or new.workspace_id is distinct from old.workspace_id
      or new.approved_by is distinct from old.approved_by
      or new.created_at is distinct from old.created_at
    then
      raise exception 'a fact cannot move to another matter or change who approved it' using errcode = 'check_violation';
    end if;
    new.updated_by := coalesce((select auth.uid()), new.updated_by);
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_matter_fact() from public;

create trigger matter_facts_check
  before insert or update on public.matter_facts
  for each row execute function private.check_matter_fact();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.matter_facts enable row level security;
revoke all on public.matter_facts from anon;

create policy matter_facts_select on public.matter_facts for select to authenticated
  using ((select private.can_read_matter(matter_id)));

create policy matter_facts_insert on public.matter_facts for insert to authenticated
  with check (approved_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));

create policy matter_facts_update on public.matter_facts for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check ((select private.can_read_matter(matter_id)));

create policy matter_facts_delete on public.matter_facts for delete to authenticated
  using ((select private.can_read_matter(matter_id)));

-- ───────────────────────────── audit ─────────────────────────────
-- Every action so far (20261206300000_audit_and_wall_fixes), plus the fact sheet's three.
alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  'signed_in', 'signed_out', 'client_created', 'matter_created', 'matter_access_changed',
  'matter_team_added', 'matter_team_removed', 'matter_team_role_changed', 'check_filed', 'check_unfiled',
  'matter_fact_added', 'matter_fact_changed', 'matter_fact_removed'
));

-- The actor is the signed-in person; a server write falls back to who approved or last changed the fact.
-- A change that touches no kind, label or value (none today) leaves no line. Facts removed with their
-- matter are not a person removing a fact.
create or replace function private.audit_matter_fact()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_events (workspace_id, actor_id, action, matter_id, detail)
    values (new.workspace_id, coalesce((select auth.uid()), new.approved_by), 'matter_fact_added', new.matter_id,
            jsonb_build_object('label', new.label));
  elsif tg_op = 'UPDATE' then
    if new.kind is distinct from old.kind or new.label is distinct from old.label or new.value is distinct from old.value then
      insert into public.audit_events (workspace_id, actor_id, action, matter_id, detail)
      values (new.workspace_id, coalesce((select auth.uid()), new.updated_by, new.approved_by), 'matter_fact_changed', new.matter_id,
              jsonb_build_object('label', new.label));
    end if;
  elsif exists (select 1 from public.matters m where m.id = old.matter_id) then
    insert into public.audit_events (workspace_id, actor_id, action, matter_id, detail)
    values (old.workspace_id, coalesce((select auth.uid()), old.updated_by, old.approved_by), 'matter_fact_removed', old.matter_id,
            jsonb_build_object('label', old.label));
  end if;
  return null;
end;
$$;
revoke all on function private.audit_matter_fact() from public;

create trigger matter_facts_audit
  after insert or update or delete on public.matter_facts
  for each row execute function private.audit_matter_fact();
