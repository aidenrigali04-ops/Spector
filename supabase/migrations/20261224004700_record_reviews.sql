-- Phase D, slice 5 (docs/phases/d-defensible-core.md): every page accounted for.
--
-- Search answers a question from the pages that match it best; it never claims to have read everything. "Review all
-- records" does: it freezes a manifest of the matter's records as they are now (each record's id and SHA-256, and
-- every page id), and keeps one outcome per page:
--
--   analyzed   the page was read by the review
--   excluded   blank, unreadable or a repeat (a repeat points at the page it repeats)
--   pending    not reached yet
--   failed     the page couldn't be read by the review, or its record was removed mid-run (with the reason)
--
-- What the database keeps true, whatever a request says:
--
-- 1. Walls. A review follows its matter's wall (private.can_read_matter), and so do its pages: a walled colleague
--    sees zero rows, as for a review that doesn't exist.
-- 2. The manifest is frozen. Its rows are written once, when the review starts, and what they point at never changes.
--    A record filed later isn't added: the review reads as stale, and a refresh is a new review.
-- 3. An outcome is decided once. Only a pending page takes an outcome, so a resumed run never counts a page twice.
--    The one exception: a failed page may go back to pending, to be tried again. A review finishes only when every
--    page is analyzed or excluded, so a review with a failed page stays open.
-- 4. Only the server writes reviews and outcomes, after it has checked, as the member, that they can still read the
--    matter. Members read through RLS.
--
-- Postgres 17 rule (20261207500000): no function a member calls, only triggers.

create table public.record_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  question text check (question is null or length(btrim(question)) between 1 and 500),
  status text not null default 'running' check (status in ('running', 'finished')),
  pages_total integer not null default 0 check (pages_total between 0 and 300000),
  -- Records on the matter that weren't ready (still being read, or failed) when the manifest was frozen.
  records_not_ready integer not null default 0 check (records_not_ready >= 0),
  refreshed_from uuid references public.record_reviews (id) on delete set null,
  started_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint record_reviews_finished check ((status = 'finished') = (finished_at is not null))
);
create index record_reviews_matter_idx on public.record_reviews (matter_id, created_at desc);
create index record_reviews_workspace_idx on public.record_reviews (workspace_id);
create index record_reviews_started_by_idx on public.record_reviews (started_by);
create index record_reviews_refreshed_from_idx on public.record_reviews (refreshed_from);

create table public.record_review_pages (
  review_id uuid not null references public.record_reviews (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  page_id uuid not null references public.evidence_pages (id) on delete cascade,
  file_id uuid not null references public.evidence_files (id) on delete cascade,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  page_no integer not null check (page_no between 1 and 3000),
  -- The reading of the page's text the manifest froze (evidence_pages.text_revision): a refresh keeps an outcome
  -- only for the same reading.
  text_revision integer not null default 1 check (text_revision >= 1),
  -- The order pages are read in, and the key a resumed run picks up by.
  seq integer not null check (seq >= 1),
  page_key text not null,
  outcome text not null default 'pending' check (outcome in ('pending', 'analyzed', 'excluded', 'failed')),
  excluded_reason text check (excluded_reason in ('blank', 'unreadable', 'duplicate')),
  canonical_page_id uuid references public.evidence_pages (id) on delete set null,
  -- Analyzed with a question: whether the page holds the question's words.
  matched boolean,
  failure text check (failure is null or length(failure) between 1 and 300),
  decided_at timestamptz,
  primary key (review_id, page_id),
  unique (review_id, page_key),
  unique (review_id, seq),
  constraint record_review_pages_key check (page_key = file_id::text || ':' || page_no::text),
  constraint record_review_pages_excluded check ((outcome = 'excluded') = (excluded_reason is not null)),
  constraint record_review_pages_failed check ((outcome = 'failed') = (failure is not null)),
  constraint record_review_pages_decided check ((outcome = 'pending') = (decided_at is null)),
  constraint record_review_pages_matched check (matched is null or outcome = 'analyzed'),
  constraint record_review_pages_canonical check (canonical_page_id is null or excluded_reason = 'duplicate')
);
create index record_review_pages_pending_idx on public.record_review_pages (review_id, seq) where outcome = 'pending';
create index record_review_pages_workspace_idx on public.record_review_pages (workspace_id);
create index record_review_pages_matter_idx on public.record_review_pages (matter_id);
create index record_review_pages_page_idx on public.record_review_pages (page_id);
create index record_review_pages_file_idx on public.record_review_pages (file_id);
create index record_review_pages_canonical_idx on public.record_review_pages (canonical_page_id);

-- ───────────────────────────── integrity ─────────────────────────────
create or replace function private.check_record_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_ws uuid;
begin
  if tg_op = 'INSERT' then
    select m.workspace_id into matter_ws from public.matters m where m.id = new.matter_id and m.deleted_at is null;
    if matter_ws is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    new.workspace_id := matter_ws;
    new.created_at := now();
    if new.refreshed_from is not null and not exists (
      select 1 from public.record_reviews r where r.id = new.refreshed_from and r.matter_id = new.matter_id
    ) then
      raise exception 'a refresh follows a review of the same matter' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.matter_id is distinct from old.matter_id or new.workspace_id is distinct from old.workspace_id
    or new.question is distinct from old.question or new.started_by is distinct from old.started_by
    or new.created_at is distinct from old.created_at or new.refreshed_from is distinct from old.refreshed_from
    or new.records_not_ready is distinct from old.records_not_ready
  then
    raise exception 'a review''s manifest never changes' using errcode = 'check_violation';
  end if;
  if old.status = 'finished' and new.status <> 'finished' then
    raise exception 'a finished review stays finished' using errcode = 'check_violation';
  end if;
  if old.status = 'running' and new.status = 'finished' and exists (
    select 1 from public.record_review_pages x where x.review_id = new.id and x.outcome in ('pending', 'failed')
  ) then
    raise exception 'a review with a page still pending or failed is not finished' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_record_review() from public;

create trigger record_reviews_check
  before insert or update on public.record_reviews
  for each row execute function private.check_record_review();

create or replace function private.check_record_review_page()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rv_ws uuid;
  rv_matter uuid;
  rv_status text;
begin
  if tg_op = 'INSERT' then
    select r.workspace_id, r.matter_id, r.status into rv_ws, rv_matter, rv_status
    from public.record_reviews r where r.id = new.review_id;
    if rv_ws is null then
      raise exception 'review not found' using errcode = 'foreign_key_violation';
    end if;
    if rv_status <> 'running' then
      raise exception 'a finished review takes no new pages' using errcode = 'check_violation';
    end if;
    -- The page must be the named record's, on the review's matter.
    if not exists (
      select 1 from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
      where p.id = new.page_id and p.file_id = new.file_id and p.page_no = new.page_no
        and f.sha256 = new.file_sha256 and f.matter_id = rv_matter
    ) then
      raise exception 'a review page is a page of the matter''s records' using errcode = 'check_violation';
    end if;
    new.workspace_id := rv_ws;
    new.matter_id := rv_matter;
    return new;
  end if;
  -- What a manifest row points at never changes.
  if new.review_id is distinct from old.review_id or new.page_id is distinct from old.page_id
    or new.file_id is distinct from old.file_id or new.file_sha256 is distinct from old.file_sha256
    or new.page_no is distinct from old.page_no or new.seq is distinct from old.seq
    or new.page_key is distinct from old.page_key or new.workspace_id is distinct from old.workspace_id
    or new.matter_id is distinct from old.matter_id
  then
    raise exception 'a review''s manifest never changes' using errcode = 'check_violation';
  end if;
  -- An outcome is decided once; a failed page may be tried again. (A repeat's canonical page may only go away,
  -- when that page is deleted with its record.)
  if old.outcome <> 'pending' and not (old.outcome = 'failed' and new.outcome = 'pending') then
    if new.outcome is distinct from old.outcome or new.excluded_reason is distinct from old.excluded_reason
      or new.matched is distinct from old.matched or new.failure is distinct from old.failure
      or new.decided_at is distinct from old.decided_at
      or (new.canonical_page_id is distinct from old.canonical_page_id and new.canonical_page_id is not null)
    then
      raise exception 'a page''s outcome is decided once' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_record_review_page() from public;

create trigger record_review_pages_check
  before insert or update on public.record_review_pages
  for each row execute function private.check_record_review_page();

-- ───────────────────────────── audit ─────────────────────────────
create or replace function private.audit_record_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.workspace_id, 'records.review_started', 'Started a review of all records',
      'record_review', new.id::text, jsonb_build_object('refreshed_from', new.refreshed_from), new.started_by,
      p_matter => new.matter_id);
  elsif old.status = 'running' and new.status = 'finished' then
    perform private.audit(new.workspace_id, 'records.review_finished', 'Finished a review of all records',
      'record_review', new.id::text, jsonb_build_object('pages', new.pages_total), new.started_by,
      p_matter => new.matter_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_record_review() from public;

create trigger record_reviews_audit
  after insert or update on public.record_reviews
  for each row execute function private.audit_record_review();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.record_reviews enable row level security;
alter table public.record_review_pages enable row level security;
revoke all on public.record_reviews from anon, authenticated;
revoke all on public.record_review_pages from anon, authenticated;
grant select on public.record_reviews to authenticated;
grant select on public.record_review_pages to authenticated;

create policy record_reviews_select on public.record_reviews for select to authenticated
  using ((select private.can_read_matter(matter_id)));

create policy record_review_pages_select on public.record_review_pages for select to authenticated
  using ((select private.can_read_matter(matter_id)));
