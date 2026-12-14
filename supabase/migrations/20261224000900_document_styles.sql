-- M4 Docs (Google Docs), Slice 3, Task 15 (docs/phases/m4-docs.md): paragraph styles with the firm's defaults.
--
-- 1. A document carries its own paragraph styles in its content (content.attrs.styles: the font, size, bold, italic
--    and colour of Normal text, Title, Subtitle and Heading 1 to 3), so they save, undo and go through the stale
--    check with it. The editor reads them field by field (@spector/core/docs styles.ts: parseStyles); nothing here
--    reads a document's styles.
-- 2. A firm may keep default styles: one row per firm, in the shape parseStyles gives. Its members read it; owners
--    and admins save or clear it through the functions below, and nobody writes the table directly. Anyone else is
--    refused with insufficient_privilege, as main's role checks are. Following main's Postgres 17 rule, members and
--    anonymous callers may call both functions, and each refuses inside on its first statement.
-- 3. A new document starts with a copy of the firm's defaults (document_create, replaced below), unless its
--    template has its own styles. Changing the defaults never changes a document that exists: each has its copy.
--    With no defaults the document carries none, and the editor draws Spector's.
-- 4. These are documents' styles, not the brand kit (20261224000700_brand_kit.sql: the portal's and emails' one
--    font and colour). Neither reads the other.

-- The styles' shape: exactly the six styles, each exactly font, size, bold, italic and colour. A font from the
-- toolbar's list or null (the page's own); a size from 6 to 96 points; a colour as lower-case #rrggbb or null (the
-- page's ink). At most 4 KB.
create or replace function private.doc_styles_ok(s jsonb)
returns boolean language plpgsql immutable parallel safe set search_path = '' as $$
declare
  id text;
  st jsonb;
begin
  if s is null or jsonb_typeof(s) is distinct from 'object' or octet_length(s::text) > 4096 then
    return false;
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(s) k)
     is distinct from array['heading1', 'heading2', 'heading3', 'normal', 'subtitle', 'title'] then
    return false;
  end if;
  foreach id in array array['normal', 'title', 'subtitle', 'heading1', 'heading2', 'heading3'] loop
    st := s -> id;
    if jsonb_typeof(st) is distinct from 'object' then
      return false;
    end if;
    if (select array_agg(k order by k) from jsonb_object_keys(st) k)
       is distinct from array['bold', 'color', 'font', 'italic', 'size'] then
      return false;
    end if;
    if jsonb_typeof(st -> 'bold') <> 'boolean' or jsonb_typeof(st -> 'italic') <> 'boolean'
       or jsonb_typeof(st -> 'size') <> 'number' or (st ->> 'size')::numeric not between 6 and 96 then
      return false;
    end if;
    -- The fonts of @spector/core/docs' FONTS, by their stored value.
    if jsonb_typeof(st -> 'font') <> 'null' and not (
      jsonb_typeof(st -> 'font') = 'string'
      and st ->> 'font' in ('Arial', 'Courier New', 'Georgia', 'var(--font-sans)', 'Times New Roman', 'Verdana')
    ) then
      return false;
    end if;
    if jsonb_typeof(st -> 'color') <> 'null' and not (
      jsonb_typeof(st -> 'color') = 'string' and st ->> 'color' ~ '^#[0-9a-f]{6}$'
    ) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.doc_styles_ok(jsonb) from public;
grant execute on function private.doc_styles_ok(jsonb) to anon, authenticated, service_role;

-- ───────────────────────────── the firm's defaults ─────────────────────────────
create table public.document_style_defaults (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  styles jsonb not null check (private.doc_styles_ok(styles)),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index document_style_defaults_updated_by_idx on public.document_style_defaults (updated_by);

-- Read by the firm's members; written only by the functions below.
alter table public.document_style_defaults enable row level security;
revoke all on public.document_style_defaults from anon, authenticated;
grant select on public.document_style_defaults to authenticated;
grant all on public.document_style_defaults to service_role;
create policy document_style_defaults_select on public.document_style_defaults for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- ───────────────────────────── functions ─────────────────────────────
-- Saves the firm's default styles, for its owners and admins. Returns what's stored.
create or replace function public.document_style_defaults_save(ws uuid, styles jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stored jsonb;
begin
  if not private.is_workspace_admin(ws) then
    raise exception 'only owners and admins set the firm''s default styles' using errcode = 'insufficient_privilege';
  end if;
  insert into public.document_style_defaults as d (workspace_id, styles, updated_by, updated_at)
  values (ws, document_style_defaults_save.styles, (select auth.uid()), now())
  on conflict (workspace_id) do update
    set styles = excluded.styles, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning d.styles into stored;
  return stored;
end;
$$;

-- Clears them, for its owners and admins: new documents start with Spector's again. Whether there were any.
create or replace function public.document_style_defaults_clear(ws uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_workspace_admin(ws) then
    raise exception 'only owners and admins set the firm''s default styles' using errcode = 'insufficient_privilege';
  end if;
  delete from public.document_style_defaults d where d.workspace_id = ws;
  return found;
end;
$$;

revoke all on function public.document_style_defaults_save(uuid, jsonb) from public, anon;
revoke all on function public.document_style_defaults_clear(uuid) from public, anon;
grant execute on function public.document_style_defaults_save(uuid, jsonb) to anon, authenticated, service_role;
grant execute on function public.document_style_defaults_clear(uuid) to anon, authenticated, service_role;

-- A new document: as 20261222000000_documents.sql made it, and now with a copy of the firm's default styles in
-- content.attrs.styles, read under the caller's RLS, unless the template's content has styles of its own. Same
-- signature, still security invoker; replacing it keeps its grants.
create or replace function public.document_create(ws uuid, client uuid, matter uuid, title text, template uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  tpl public.document_templates;
  body jsonb;
  defaults jsonb;
  created uuid;
begin
  if template is not null then
    select * into tpl from public.document_templates t
    where t.id = template and (t.workspace_id is null or t.workspace_id = ws);
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  body := coalesce(tpl.content, '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb);
  if jsonb_typeof(body #> '{attrs,styles}') is distinct from 'object' then
    select d.styles into defaults from public.document_style_defaults d where d.workspace_id = ws;
    if defaults is not null then
      if jsonb_typeof(body -> 'attrs') is distinct from 'object' then
        body := jsonb_set(body, '{attrs}', '{}'::jsonb);
      end if;
      body := jsonb_set(body, '{attrs,styles}', defaults);
    end if;
  end if;
  insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, template_id)
  values (ws, client, matter, coalesce(title, tpl.name), body, coalesce(tpl.body_text, ''), template)
  returning id into created;
  return created;
end;
$$;
