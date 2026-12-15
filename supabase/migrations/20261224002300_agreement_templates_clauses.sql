-- Agreements, slice 5: the firm's own templates and a clause library, as PandaDoc's templates and content library.
-- A firm template is the editor's document (with its variables and fields) and the parties who sign it; a clause is
-- a passage to drop into any draft. Spector's starters stay markup that every member reads; the firm's own are
-- documents only its members see. Any member makes and edits them; a lawyer, or whoever made one, removes it.

-- ───────────────────────────── roles a template names ─────────────────────────────
-- [{"key": "client", "label": "Client", "kind": "signer"}, …]: 1 to 10 parties, each key unique and field-safe.
create or replace function private.agreement_roles_valid(r jsonb)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select jsonb_typeof(r) = 'array' and jsonb_array_length(r) between 1 and 10
    and not exists (
      select 1 from jsonb_array_elements(r) e
      where jsonb_typeof(e) <> 'object'
         or coalesce(e ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,39}$'
         or length(coalesce(e ->> 'label', '')) not between 1 and 60
         or coalesce(e ->> 'kind', 'signer') not in ('signer', 'approver'))
    and (select count(distinct e ->> 'key') = count(*) from jsonb_array_elements(r) e);
$$;
revoke all on function private.agreement_roles_valid(jsonb) from public, anon;
grant execute on function private.agreement_roles_valid(jsonb) to authenticated, service_role;

-- ───────────────────────────── the firm's templates ─────────────────────────────
alter table public.agreement_templates
  add column content jsonb check (content is null or (jsonb_typeof(content) = 'object' and content ->> 'type' = 'doc')),
  add column created_by uuid default auth.uid() references auth.users (id),
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid default auth.uid() references auth.users (id);
-- A starter's body is its markup; a firm template's is its plain text, for search, and may be empty.
alter table public.agreement_templates drop constraint agreement_templates_body_check;
alter table public.agreement_templates
  add constraint agreement_templates_body_check check (length(body) <= 200000),
  add constraint agreement_templates_starter_body_check check (source = 'firm' or length(body) >= 1),
  add constraint agreement_templates_firm_content_check check ((source = 'spector') = (content is null)),
  add constraint agreement_templates_roles_valid_check check (private.agreement_roles_valid(roles));
create unique index agreement_templates_firm_name_idx on public.agreement_templates (workspace_id, lower(name)) where workspace_id is not null;
create index agreement_templates_created_by_idx on public.agreement_templates (created_by) where created_by is not null;
create index agreement_templates_updated_by_idx on public.agreement_templates (updated_by) where updated_by is not null;

grant insert (workspace_id, name, category, description, roles, body, content, source) on public.agreement_templates to authenticated;
grant update (name, category, description, roles, body, content) on public.agreement_templates to authenticated;
grant delete on public.agreement_templates to authenticated;
create policy agreement_templates_insert on public.agreement_templates for insert to authenticated
  with check (source = 'firm' and workspace_id is not null and (select private.is_workspace_member(workspace_id)));
create policy agreement_templates_update on public.agreement_templates for update to authenticated
  using (workspace_id is not null and (select private.is_workspace_member(workspace_id)))
  with check (workspace_id is not null and (select private.is_workspace_member(workspace_id)));
create policy agreement_templates_delete on public.agreement_templates for delete to authenticated
  using (workspace_id is not null and (created_by = (select auth.uid()) or (select private.agreement_can_send(workspace_id))));

-- ───────────────────────────── the clause library ─────────────────────────────
create table public.agreement_clauses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  category text not null default 'general'
    check (category in ('scope', 'fees', 'confidentiality', 'conflicts', 'liability', 'termination', 'disputes', 'general')),
  -- A starter's markup, or a firm clause's plain text (for search) beside its document.
  body text not null default '' check (length(body) <= 100000),
  content jsonb check (content is null or (jsonb_typeof(content) = 'object' and content ->> 'type' = 'doc')),
  source text not null check (source in ('firm', 'spector')),
  search_text text generated always as (private.fold(title) || ' ' || private.fold(body)) stored,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id),
  check ((source = 'spector') = (workspace_id is null)),
  check ((source = 'spector') = (content is null)),
  check (source = 'firm' or length(body) >= 1)
);
create index agreement_clauses_workspace_idx on public.agreement_clauses (workspace_id, category);
create unique index agreement_clauses_starter_title_idx on public.agreement_clauses (title) where workspace_id is null;
create unique index agreement_clauses_firm_title_idx on public.agreement_clauses (workspace_id, lower(title)) where workspace_id is not null;
create index agreement_clauses_created_by_idx on public.agreement_clauses (created_by) where created_by is not null;
create index agreement_clauses_updated_by_idx on public.agreement_clauses (updated_by) where updated_by is not null;

alter table public.agreement_clauses enable row level security;
revoke all on public.agreement_clauses from anon, authenticated;
grant select on public.agreement_clauses to authenticated;
grant insert (workspace_id, title, category, body, content, source) on public.agreement_clauses to authenticated;
grant update (title, category, body, content) on public.agreement_clauses to authenticated;
grant delete on public.agreement_clauses to authenticated;
create policy agreement_clauses_select on public.agreement_clauses for select to authenticated
  using (workspace_id is null or (select private.is_workspace_member(workspace_id)));
create policy agreement_clauses_insert on public.agreement_clauses for insert to authenticated
  with check (source = 'firm' and workspace_id is not null and (select private.is_workspace_member(workspace_id)));
create policy agreement_clauses_update on public.agreement_clauses for update to authenticated
  using (workspace_id is not null and (select private.is_workspace_member(workspace_id)))
  with check (workspace_id is not null and (select private.is_workspace_member(workspace_id)));
create policy agreement_clauses_delete on public.agreement_clauses for delete to authenticated
  using (workspace_id is not null and (created_by = (select auth.uid()) or (select private.agreement_can_send(workspace_id))));

-- ───────────────────────────── who changed it, and the audit log ─────────────────────────────
-- An edit names its editor; a firm template or clause made or removed reaches the firm's audit log.
create or replace function private.agreement_library_touch()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
revoke all on function private.agreement_library_touch() from public, anon;
grant execute on function private.agreement_library_touch() to authenticated, service_role;
create trigger agreement_templates_touch before update on public.agreement_templates
  for each row execute function private.agreement_library_touch();
create trigger agreement_clauses_touch before update on public.agreement_clauses
  for each row execute function private.agreement_library_touch();

create or replace function private.audit_agreement_library()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  -- Either table's row, read as JSON: a template has a name, a clause a title.
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  what text := case when tg_table_name = 'agreement_templates' then 'template' else 'clause' end;
begin
  if r ->> 'workspace_id' is null then
    return null;
  end if;
  perform private.audit((r ->> 'workspace_id')::uuid,
    format('agreement_%s.%s', what, case when tg_op = 'DELETE' then 'deleted' else 'created' end),
    format('%s the agreement %s %s', case when tg_op = 'DELETE' then 'Removed' else 'Made' end, what,
           coalesce(r ->> 'name', r ->> 'title')),
    'agreement_' || what, r ->> 'id', '{}'::jsonb, (r ->> 'created_by')::uuid);
  return null;
end;
$$;
revoke all on function private.audit_agreement_library() from public, anon, authenticated;
create trigger agreement_templates_audit after insert or delete on public.agreement_templates
  for each row execute function private.audit_agreement_library();
create trigger agreement_clauses_audit after insert or delete on public.agreement_clauses
  for each row execute function private.audit_agreement_library();

-- ───────────────────────────── Spector's starter clauses ─────────────────────────────
-- Plain-language passages a lawyer adapts; variables fill from the agreement, and fields go to the party named.
insert into public.agreement_clauses (id, workspace_id, title, category, body, source, created_by, updated_by) values
('a9ec0000-0000-4000-8000-000000000001', null, 'Scope limited to this matter', 'scope',
'## Scope of our work

We represent {{Client.Name}} in {{Matter.Name}} only. Anything else, including appeals and related disputes, needs a new agreement in writing before we start on it.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000002', null, 'Hourly fees and monthly bills', 'fees',
'## Fees

We bill for our time in six-minute increments at {{Fee.HourlyRate}} an hour. We send a bill each month, due within 30 days, listing who did what and for how long.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000003', null, 'Retainer held in trust', 'fees',
'## Retainer

Before we begin, you pay a retainer of {{Fee.Retainer}}, which we hold in our trust account. We apply it to our final bill and return whatever is left.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000004', null, 'Confidential communications', 'confidentiality',
'## Confidentiality

What you tell us about this matter stays confidential, unless you agree otherwise or the law requires us to disclose it. Please don''t forward our advice to others: doing so can waive privilege.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000005', null, 'Consent to a disclosed conflict', 'conflicts',
'## Conflict of interest

{{Conflict.Description}}

We believe we can represent you competently and loyally despite this. You may ask another lawyer for advice before you agree.

[[checkbox:client:I understand the conflict described above and consent to the representation]]', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000006', null, 'No promise of a result', 'liability',
'## No guarantee

We will give this matter our best work, but we can''t promise any outcome. Anything we say about likely results is our judgement, not a guarantee.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000007', null, 'Ending the engagement', 'termination',
'## Ending our work

You may end our representation at any time by telling us in writing. We may withdraw as the rules of professional conduct allow, including if bills go unpaid. Either way, you pay for work done until then.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000008', null, 'Fee disputes go to arbitration', 'disputes',
'## Fee disputes

If we disagree about our fees and can''t settle it between us, either of us may take the dispute to the local bar''s fee arbitration program, whose decision binds us both.', 'spector', null, null),
('a9ec0000-0000-4000-8000-000000000009', null, 'Keeping your file', 'general',
'## Your file

When the matter ends we return your original documents on request and keep our file for seven years. After that we may destroy it without further notice.', 'spector', null, null),
('a9ec0000-0000-4000-8000-00000000000a', null, 'Signing electronically', 'general',
'## Electronic signatures

We each agree to sign this agreement electronically, and that an electronic signature binds us as a handwritten one would.', 'spector', null, null);
