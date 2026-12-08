-- "Add to client context": where a fact sheet line came from.
--
-- A person can select text in a treatment passage, a check's results or a chat answer and add it, word for
-- word, to the open matter's fact sheet. The row keeps the text as its value and its quote, and now also its
-- source: the kind ('case' for a case or opinion, 'check' for a check run, 'chat' for a chat answer), a
-- reference (the opinion's link, the check's page, the chat's page) and a title as the person saw it. The
-- three come together or not at all; facts typed by hand or approved from a proposal have none.
--
-- Who added it and when are the existing approved_by and created_at. The wall, row-level security and the
-- integrity trigger are matter_facts' own (20261206700000) and are unchanged. The audit line for an added
-- fact now also names the source kind.
--
-- Provenance is fixed once written: the source and the quote can't be changed after insert, by the app or
-- through the Data API. The one exception is honest: when the value itself is edited, the quote and the
-- source no longer back it and may be cleared (to nothing, never to something else), and that edit leaves
-- its own 'matter_fact_changed' line.
--
-- Postgres 17 rule (20261207500000): this migration adds no function a member calls. It only replaces the
-- bodies of two trigger functions, which keep their grants (none to public) and run only as triggers.

alter table public.matter_facts
  add column source_kind text check (source_kind in ('case', 'check', 'chat')),
  add column source_ref text check (length(source_ref) between 1 and 2000),
  add column source_title text check (length(source_title) between 1 and 300),
  add constraint matter_facts_source_together check (
    (source_kind is null) = (source_ref is null) and (source_kind is null) = (source_title is null)
  );

-- matter_facts' integrity trigger (20261206700000), with the provenance rule added.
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
    if (new.source_quote is distinct from old.source_quote
          and not (new.source_quote is null and new.value is distinct from old.value))
      or ((new.source_kind is distinct from old.source_kind
            or new.source_ref is distinct from old.source_ref
            or new.source_title is distinct from old.source_title)
          and not (new.source_kind is null and new.value is distinct from old.value))
    then
      raise exception 'a fact''s source and quote cannot be changed' using errcode = 'check_violation';
    end if;
    new.updated_by := coalesce((select auth.uid()), new.updated_by);
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_matter_fact() from public;

create or replace function private.audit_matter_fact()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_events (workspace_id, actor_id, action, matter_id, detail)
    values (new.workspace_id, coalesce((select auth.uid()), new.approved_by), 'matter_fact_added', new.matter_id,
            jsonb_build_object('label', new.label)
              || case when new.source_kind is null then '{}'::jsonb else jsonb_build_object('source', new.source_kind) end);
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
