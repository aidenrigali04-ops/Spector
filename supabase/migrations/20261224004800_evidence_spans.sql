-- Track D, slice 6: the exact passage.
--
-- A quote's place on a page is a span of that page's text: start inclusive, end exclusive, counted as the app
-- counts (UTF-16 units), in one numbered reading of the page. When the same words stand on the page more than
-- once, the span alone can't say which place was meant. A row here is a member's answer: "this occurrence", for
-- that quote, on that reading. The newest answer for a quote decides, and an answer is never carried to a later
-- reading: a corrected page starts with none.
--
-- The quote is stored beside its offsets, and the app compares the two in code before writing (Postgres counts
-- characters differently from the app, so the comparison is not made here). The printed page, line range and
-- image region are for the slices that read them; nothing fills them yet.
--
-- Members read behind the matter's wall. The server writes, after reading the page as the member (Postgres 17
-- rule, 20261207500000: no function a member calls, only triggers).

create table public.evidence_spans (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.evidence_pages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  file_id uuid not null,
  page_no integer not null,
  revision integer not null check (revision >= 1),
  span_start integer not null check (span_start >= 0),
  span_end integer not null,
  quote text not null check (length(quote) between 1 and 4000),
  printed_page text check (printed_page is null or length(printed_page) between 1 and 40),
  line_from integer check (line_from is null or line_from >= 1),
  line_to integer check (line_to is null or line_to >= line_from),
  image_region jsonb,
  picked_by uuid not null references auth.users (id),
  picked_at timestamptz not null default now(),
  constraint evidence_spans_span check (span_end > span_start)
);
create index evidence_spans_page_idx on public.evidence_spans (page_id, revision, picked_at desc);
create index evidence_spans_workspace_idx on public.evidence_spans (workspace_id);
create index evidence_spans_picked_by_idx on public.evidence_spans (picked_by);

-- ───────────────────────────── what a row may say ─────────────────────────────
-- The page decides the firm, matter, record and page number; the reading must be the page's current one; the
-- person must be a member of that firm. A row never changes.
create or replace function private.check_evidence_span()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pg record;
begin
  if tg_op = 'UPDATE' then
    raise exception 'a chosen passage never changes' using errcode = 'check_violation';
  end if;
  select p.workspace_id, p.matter_id, p.file_id, p.page_no, p.text_revision, f.removed_at
    into pg
  from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
  where p.id = new.page_id
  for share of p;
  if pg.file_id is null or pg.removed_at is not null then
    raise exception 'page not found' using errcode = 'foreign_key_violation';
  end if;
  if new.revision is distinct from pg.text_revision then
    raise exception 'a passage is chosen on the page''s current reading' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from public.workspace_members wm where wm.workspace_id = pg.workspace_id and wm.user_id = new.picked_by
  ) then
    raise exception 'a passage is chosen by a member of the firm' using errcode = 'check_violation';
  end if;
  new.workspace_id := pg.workspace_id;
  new.matter_id := pg.matter_id;
  new.file_id := pg.file_id;
  new.page_no := pg.page_no;
  return new;
end;
$$;
revoke all on function private.check_evidence_span() from public;

create trigger evidence_spans_check before insert or update on public.evidence_spans
  for each row execute function private.check_evidence_span();

-- ───────────────────────────── audit ─────────────────────────────
-- The quote's words stay out of the audit log, as a record's text always does.
create or replace function private.audit_evidence_span()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  record_name text;
begin
  select f.name into record_name from public.evidence_files f where f.id = new.file_id;
  perform private.audit(new.workspace_id, 'evidence.passage_chosen',
    format('Chose which of the repeated passages on page %s of the record %s a quote means', new.page_no, record_name),
    'evidence_file', new.file_id::text,
    jsonb_build_object('page', new.page_no, 'revision', new.revision, 'start', new.span_start, 'end', new.span_end),
    new.picked_by, p_matter => new.matter_id);
  return null;
end;
$$;
revoke all on function private.audit_evidence_span() from public;

create trigger evidence_spans_audit after insert on public.evidence_spans
  for each row execute function private.audit_evidence_span();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.evidence_spans enable row level security;
revoke all on public.evidence_spans from anon, authenticated;
grant select on public.evidence_spans to authenticated;

create policy evidence_spans_select on public.evidence_spans for select to authenticated
  using ((select private.can_read_matter(matter_id)));
