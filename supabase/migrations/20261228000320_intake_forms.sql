-- Phase 3: a firm's own intake forms (docs/phases/phase-3-client-portal.md).
--
-- 1. public.intake_forms: the forms a firm has, each a draft its owners and admins change. public.intake_form_versions:
--    what was published, kept as it was, so someone halfway through a form isn't cut off when the firm changes it.
--    A firm with none has Spector's own form, as before.
-- 2. What someone answers is kept on their inquiry with each question as it was asked, and who each other person is.
-- 3. A form sent to a client can be one of these.
--
-- packages/core/src/intake/forms.ts checks the same rules, with words for whoever is typing.

-- ───────────────────────────── 1. forms ─────────────────────────────

-- A form's content: how it asks what it's about, and at most twenty questions. A draft may be half written; what's
-- published may not.
create function private.intake_form_ok(form jsonb, whole boolean)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  q jsonb;
  seen text[] := '{}';
  leads jsonb := '{}';
  options jsonb;
begin
  if jsonb_typeof(form) is distinct from 'object' or jsonb_typeof(form -> 'ask') is distinct from 'object'
    or jsonb_typeof(form -> 'questions') is distinct from 'array' or jsonb_array_length(form -> 'questions') > 20
    or length(form::text) > 60000 then
    return false;
  end if;
  if not whole then return true; end if;
  if jsonb_typeof(form #> '{ask,label}') is distinct from 'string' or length(btrim(form #>> '{ask,label}')) not between 1 and 200
    or length(coalesce(form #>> '{ask,help}', '')) > 300 then
    return false;
  end if;
  for q in select x from jsonb_array_elements(form -> 'questions') with ordinality as e (x, at) order by e.at loop
    if jsonb_typeof(q) <> 'object' or coalesce(q ->> 'id', '') !~ '^[a-z0-9-]{1,40}$' or q ->> 'id' = any (seen)
      or coalesce(q ->> 'type', '') not in ('one', 'many', 'yesno', 'short', 'long', 'date', 'note')
      or length(btrim(coalesce(q ->> 'label', ''))) not between 1 and 200 or length(coalesce(q ->> 'help', '')) > 300 then
      return false;
    end if;
    options := case q ->> 'type' when 'yesno' then '["Yes", "No"]'::jsonb when 'one' then q -> 'options' when 'many' then q -> 'options' end;
    if q ->> 'type' in ('one', 'many') and (jsonb_typeof(options) is distinct from 'array' or jsonb_array_length(options) not between 2 and 12
      or exists (select 1 from jsonb_array_elements(options) o where jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 80)) then
      return false;
    end if;
    -- A follow-up comes after a question with one answer, and hangs on an answer it has.
    if q ? 'when' and not coalesce(leads -> (q #>> '{when,question}') ? (q #>> '{when,is}'), false) then
      return false;
    end if;
    seen := seen || (q ->> 'id');
    if q ->> 'type' in ('one', 'yesno') then leads := leads || jsonb_build_object(q ->> 'id', options); end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.intake_form_ok(jsonb, boolean) from public, anon;
grant execute on function private.intake_form_ok(jsonb, boolean) to authenticated, service_role;

create table public.intake_forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 60 and name = btrim(name)),
  -- The practice area it's for, by its name as clients and matters keep it; null for one of the firm's own.
  practice_area text check (practice_area is null or length(practice_area) between 1 and 80),
  -- What someone gets who picks "Something else": one a firm.
  general boolean not null default false,
  draft jsonb not null check (private.intake_form_ok(draft, false)),
  -- The version people get; null while it's a draft, or turned off.
  live_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check (deleted_at is null or live_id is null)
);
create unique index intake_forms_name_idx on public.intake_forms (workspace_id, lower(name)) where deleted_at is null;
create unique index intake_forms_general_idx on public.intake_forms (workspace_id) where general and deleted_at is null;
create index intake_forms_created_by_idx on public.intake_forms (created_by);
create index intake_forms_updated_by_idx on public.intake_forms (updated_by);

create table public.intake_form_versions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  content jsonb not null check (private.intake_form_ok(content, true)),
  published_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  unique (id, form_id),
  unique (id, workspace_id),
  foreign key (form_id, workspace_id) references public.intake_forms (id, workspace_id) on delete cascade
);
create index intake_form_versions_form_idx on public.intake_form_versions (form_id, workspace_id);
create index intake_form_versions_workspace_idx on public.intake_form_versions (workspace_id);
create index intake_form_versions_published_by_idx on public.intake_form_versions (published_by);
alter table public.intake_forms add constraint intake_forms_live foreign key (live_id, id) references public.intake_form_versions (id, form_id);
create index intake_forms_live_idx on public.intake_forms (live_id, id);

-- Everyone at the firm reads them. Owners and admins make and change them; publishing, turning off and deleting go
-- through the functions below.
alter table public.intake_forms enable row level security;
revoke all on public.intake_forms from anon, authenticated;
grant select on public.intake_forms to authenticated;
grant insert (workspace_id, name, practice_area, general, draft) on public.intake_forms to authenticated;
grant update (name, draft) on public.intake_forms to authenticated;
grant all on public.intake_forms to service_role;
create policy intake_forms_select on public.intake_forms for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy intake_forms_insert on public.intake_forms for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy intake_forms_update on public.intake_forms for update to authenticated
  using (deleted_at is null and (select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));

alter table public.intake_form_versions enable row level security;
revoke all on public.intake_form_versions from anon, authenticated;
grant select on public.intake_form_versions to authenticated;
grant all on public.intake_form_versions to service_role;
create policy intake_form_versions_select on public.intake_form_versions for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

create function private.intake_forms_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spector.intake_forms:' || new.workspace_id::text));
    if (select count(*) from public.intake_forms f where f.workspace_id = new.workspace_id and f.deleted_at is null) >= 40 then
      raise exception 'Your firm has 40 forms. Delete one you don''t use first.' using errcode = '23514', hint = 'form_too_many';
    end if;
    new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  if tg_op = 'INSERT' or new.draft is distinct from old.draft or new.name is distinct from old.name then
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.intake_forms_stamp() from public, anon, authenticated;
create trigger intake_forms_stamp before insert or update on public.intake_forms
  for each row execute function private.intake_forms_stamp();

-- On the firm's log. A trigger: only those write the log for a member. What's typed into a draft isn't logged.
create function private.audit_intake_form()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  did text;
begin
  if tg_op = 'INSERT' then did := 'created';
  elsif new.deleted_at is distinct from old.deleted_at then did := 'deleted';
  elsif new.live_id is distinct from old.live_id then did := case when new.live_id is null then 'turned_off' else 'published' end;
  else return null;
  end if;
  perform private.audit(new.workspace_id, 'intake_form.' || did,
    format(case did when 'created' then 'Made the intake form %s' when 'deleted' then 'Deleted the intake form %s'
      when 'turned_off' then 'Turned off the intake form %s' else 'Published the intake form %s' end, new.name),
    'intake_form', new.id::text, case when did = 'published' then jsonb_build_object('version', new.live_id) else '{}' end);
  return null;
end;
$$;
revoke all on function private.audit_intake_form() from public, anon, authenticated;
create trigger intake_forms_audit after insert or update on public.intake_forms
  for each row execute function private.audit_intake_form();

-- A form its owners and admins may change, held.
create function private.intake_form_held(p_form uuid)
returns public.intake_forms language plpgsql security definer set search_path = '' as $$
declare
  f public.intake_forms;
begin
  select * into f from public.intake_forms x where x.id = p_form and x.deleted_at is null and private.is_workspace_member(x.workspace_id) for update;
  if f.id is null then
    raise exception 'That form isn''t there any more.' using errcode = 'P0002', hint = 'form_gone';
  end if;
  if not private.is_workspace_admin(f.workspace_id) then
    raise exception 'An owner or an admin changes the firm''s forms.' using errcode = '42501', hint = 'form_not_yours';
  end if;
  return f;
end;
$$;
revoke all on function private.intake_form_held(uuid) from public, anon;
grant execute on function private.intake_form_held(uuid) to authenticated, service_role;

-- `p_seen`: when the page last saved it, so nobody publishes changes they haven't seen.
create function public.publish_intake_form(p_form uuid, p_seen timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  f public.intake_forms := private.intake_form_held(p_form);
  made uuid := gen_random_uuid();
begin
  if f.updated_at is distinct from p_seen then
    raise exception 'Someone else changed this form. Reload it to see what''s there now.' using errcode = '40001', hint = 'form_changed';
  end if;
  if not private.intake_form_ok(f.draft, true) then
    raise exception 'This form isn''t finished.' using errcode = '23514', hint = 'form_unfinished';
  end if;
  insert into public.intake_form_versions (id, form_id, workspace_id, name, content, published_by) values (made, f.id, f.workspace_id, f.name, f.draft, auth.uid());
  update public.intake_forms x set live_id = made where x.id = f.id;
  return made;
end;
$$;

-- Turned off, it's a draft again: nobody new gets it.
create function public.unpublish_intake_form(p_form uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f public.intake_forms := private.intake_form_held(p_form);
begin
  if f.live_id is null then return; end if;
  update public.intake_forms x set live_id = null where x.id = f.id;
end;
$$;

-- What people answered on it stays on their records.
create function public.delete_intake_form(p_form uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f public.intake_forms := private.intake_form_held(p_form);
begin
  update public.intake_forms x set live_id = null, deleted_at = now() where x.id = f.id;
end;
$$;
revoke all on function public.publish_intake_form(uuid, timestamptz), public.unpublish_intake_form(uuid), public.delete_intake_form(uuid) from public, anon;
grant execute on function public.publish_intake_form(uuid, timestamptz), public.unpublish_intake_form(uuid), public.delete_intake_form(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. what they answered ─────────────────────────────
alter table public.intake_inquiries
  add column form_version_id uuid,
  add column form_name text check (form_name is null or length(form_name) between 1 and 60),
  -- [{id, type, question, answer: [text]}], in the order they were asked.
  add column answers jsonb not null default '[]' check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) <= 20 and length(answers::text) <= 80000),
  -- Who each of other_parties is to them, by name, where they said.
  add column party_roles jsonb not null default '{}' check (jsonb_typeof(party_roles) = 'object' and length(party_roles::text) <= 8000),
  add constraint intake_inquiries_form_version foreign key (form_version_id, workspace_id)
    references public.intake_form_versions (id, workspace_id) on delete set null (form_version_id);
create index intake_inquiries_form_version_idx on public.intake_inquiries (form_version_id, workspace_id);

-- Called by the server right after submit_intake or answer_intake_link, in the same transaction: the answers it checked
-- against that version, and who each person is. An inquiry takes them once, as it's made. A version still counts after
-- the firm publishes another, turns the form off or deletes it: whoever had it open sends what they were asked.
-- A lead it made is for that form's kind of law; a client the firm already had keeps what the firm put.
create function public.keep_intake_answers(p_inquiry uuid, p_version uuid, p_answers jsonb, p_roles jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.intake_form_versions;
begin
  perform private.agreement_server_only();
  if p_version is not null then
    select x.* into v from public.intake_form_versions x join public.intake_inquiries i on i.workspace_id = x.workspace_id
    where x.id = p_version and i.id = p_inquiry;
    if v.id is null then
      raise exception 'that form isn''t this firm''s' using errcode = '22023', hint = 'intake_invalid';
    end if;
  end if;
  update public.intake_inquiries i
  set form_version_id = v.id, form_name = v.name, answers = case when v.id is null then '[]' else coalesce(p_answers, '[]') end, party_roles = coalesce(p_roles, '{}')
  where i.id = p_inquiry and i.created_at = now();
  if not found then
    raise exception 'answers are kept as an inquiry is made' using errcode = '22023', hint = 'intake_invalid';
  end if;
  update public.clients c set practice_area = f.practice_area
  from public.intake_inquiries i, public.intake_forms f
  where i.id = p_inquiry and c.id = i.client_id and f.id = v.form_id
    and c.created_at = now() and c.practice_area is null and f.practice_area is not null;
end;
$$;
revoke all on function public.keep_intake_answers(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.keep_intake_answers(uuid, uuid, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── 3. a form sent to a client ─────────────────────────────
-- Which form it opens: that one's newest version, or Spector's own when it's null, turned off or deleted.
alter table public.intake_links
  add column form_id uuid,
  add constraint intake_links_form foreign key (form_id, workspace_id) references public.intake_forms (id, workspace_id) on delete set null (form_id);
create index intake_links_form_idx on public.intake_links (form_id, workspace_id);
grant select (form_id) on public.intake_links to authenticated;

-- As 20261228000220's, with the form.
drop function public.send_intake_form(uuid);
create function public.send_intake_form(p_client uuid, p_form uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  addr text;
  token text := private.agreement_new_token();
  until timestamptz := now() + interval '14 days';
begin
  -- Held, so a merge or a delete waits.
  select * into c from public.clients x where x.id = p_client and x.deleted_at is null for key share;
  if c.id is null or not private.can_see_linked(c.workspace_id, c.id, null) then
    raise exception 'That client isn''t there any more.' using errcode = 'P0002', hint = 'intake_client_gone';
  end if;
  if not private.can_create_in_firm(c.workspace_id) then
    raise exception 'An attorney, an admin or an owner sends the intake form.' using errcode = '42501', hint = 'intake_not_yours';
  end if;
  select k.portal_address into addr from public.brand_kits k where k.workspace_id = c.workspace_id and k.stage = 'published';
  if addr is null then
    raise exception 'Publish your firm''s brand first: it gives the intake form its address.' using errcode = '23514', hint = 'intake_no_address';
  end if;
  if p_form is not null and not exists (
    select 1 from public.intake_forms f where f.id = p_form and f.workspace_id = c.workspace_id and f.live_id is not null) then
    raise exception 'That form isn''t live any more. Choose another.' using errcode = 'P0002', hint = 'intake_form_off';
  end if;
  -- The ten newest are kept, and none that has run out.
  delete from public.intake_links l where l.client_id = c.id and l.answered_at is null
    and (l.expires_at <= now() or l.id not in (
      select n.id from public.intake_links n where n.client_id = c.id and n.answered_at is null order by n.created_at desc, n.id limit 9));
  insert into public.intake_links (workspace_id, client_id, token_hash, sent_by, expires_at, form_id)
  values (c.workspace_id, c.id, private.agreement_token_hash(token), auth.uid(), until, p_form);
  return jsonb_build_object('address', addr, 'token', token, 'expires_at', until);
end;
$$;
revoke all on function public.send_intake_form(uuid, uuid) from public, anon;
grant execute on function public.send_intake_form(uuid, uuid) to authenticated, service_role;

-- As 20261228000220's, with which form it opens.
create or replace function public.intake_link(p_address text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.intake_links;
begin
  perform private.agreement_server_only();
  l := private.intake_link_at(p_address, p_token);
  if l.id is null then return null; end if;
  if l.answered_at is not null then return jsonb_build_object('answered', true); end if;
  return (select jsonb_build_object('answered', false, 'name', c.name, 'kind', c.kind, 'lead', c.status = 'lead', 'form', l.form_id) from public.clients c where c.id = l.client_id);
end;
$$;
