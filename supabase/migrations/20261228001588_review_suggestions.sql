-- Review tables: Spector suggests an answer, a person decides (docs/phases/phase-5-review-tables.md).
--
-- A suggestion is not an answer. It has a table of its own, so nothing that reads answers (the table's counts, its
-- export, a review decision) meets one: `review_cells` holds only what a person answered, as before.
--
-- What the database keeps true, whatever a request says:
--
-- 1. One suggestion per document and question version. It's claimed before the model is asked, so two people pressing
--    at once ask once. A claim nobody finished lapses after ten minutes. A question somebody answered isn't asked.
-- 2. A suggested answer has a passage, copied here from the page as it was read, with the page's text revision. With
--    no passage it is "not found", and says which pages were read: never that the document doesn't say.
-- 3. Accepting writes the cell as typing does, through the same checks, as the person's own answer, with its source.
--    It's refused if the passage is no longer on the page, and it never replaces an answer. The cell stays linked to
--    its suggestion, so its history says how it started and whether the person changed it. It starts as not reviewed.
-- 4. Dismissed stays dismissed: asking about a whole column leaves it alone, and asking for that one cell doesn't.
-- 5. Walls. A suggestion is seen by whoever can read both its matter and its document. Members only read the table.
--    They claim, accept and dismiss by the functions below, which act as them, so somebody who may only view the
--    matter is refused as they are for a cell. What the model answered is written by the server alone.
-- 6. It goes with its table, its document's row or its question.
--
-- Postgres 17 rule (20261207500000): everybody may reach the new functions, and each refuses in its first statement.

-- ───────────────────────────── the table ─────────────────────────────
create table public.review_suggestions (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.review_tables (id) on delete cascade,
  row_id uuid not null references public.review_rows (id) on delete cascade,
  column_id uuid not null references public.review_columns (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  file_id uuid not null references public.evidence_files (id) on delete cascade,

  -- 'asked' has no result yet: its claim says whether it is being read now.
  status text not null default 'asked' check (status in ('asked', 'suggested', 'not_found', 'accepted', 'dismissed')),
  answer text check (length(answer) between 1 and 5000),

  -- The passage, as the page was when it was read. A page that's gone leaves its number and the copy.
  source_page_id uuid references public.evidence_pages (id) on delete set null,
  source_page_no integer check (source_page_no between 1 and 3000),
  source_revision integer check (source_revision >= 1),
  source_quality text,
  source_start integer check (source_start >= 0),
  source_end integer,
  source_quote text check (length(source_quote) between 1 and 5000),
  -- Pages that give another answer to the same question, its own among them when it gives two. Which is right is for a
  -- person to say.
  other_pages integer[] not null default '{}',

  -- What was read: the pages sent, those of them that weren't read well, and how many the document has.
  pages_read integer[] not null default '{}',
  pages_poor integer[] not null default '{}',
  pages_total integer not null default 0 check (pages_total >= 0),
  -- The document's pages and their revisions when it was asked about, to tell when a "not found" is out of date.
  read_stamp text,
  prompt_version text check (length(prompt_version) between 1 and 100),

  asked_by uuid not null default auth.uid() references auth.users (id),
  asked_at timestamptz not null default now(),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  -- The answer it became. Clearing that answer unlinks it.
  cell_id uuid references public.review_cells (id) on delete set null,

  -- Somebody's press that is being read now. An earlier result stays until a new one is written.
  claim uuid,
  claimed_by uuid references auth.users (id),
  claimed_at timestamptz,
  claim_stamp text,

  unique (row_id, column_id),
  constraint review_suggestions_source check (
    (answer is null) = (source_page_no is null)
    and (answer is null) = (source_revision is null)
    and (answer is null) = (source_quality is null)
    and (answer is null) = (source_start is null)
    and (answer is null) = (source_end is null)
    and (answer is null) = (source_quote is null)
    and (answer is not null or (source_page_id is null and other_pages = '{}'))
    and (source_end is null or source_end > source_start)
  ),
  constraint review_suggestions_result check (
    case status
      when 'asked' then answer is null and claim is not null
      when 'suggested' then answer is not null
      when 'not_found' then answer is null
      when 'accepted' then answer is not null
      else true
    end
    and (status = 'asked') = (prompt_version is null)
    and (status in ('accepted', 'dismissed')) = (decided_at is not null)
    and (decided_at is null) = (decided_by is null)
    and (cell_id is null or status = 'accepted')
  ),
  constraint review_suggestions_claim check (
    (claim is null) = (claimed_by is null) and (claim is null) = (claimed_at is null) and (claim is null) = (claim_stamp is null)
  )
);
create index review_suggestions_table_idx on public.review_suggestions (table_id);
create index review_suggestions_column_idx on public.review_suggestions (column_id);
create index review_suggestions_workspace_idx on public.review_suggestions (workspace_id);
create index review_suggestions_matter_idx on public.review_suggestions (matter_id);
create index review_suggestions_file_idx on public.review_suggestions (file_id);
create index review_suggestions_source_page_idx on public.review_suggestions (source_page_id);
create index review_suggestions_asked_by_idx on public.review_suggestions (asked_by);
create index review_suggestions_decided_by_idx on public.review_suggestions (decided_by);
create index review_suggestions_cell_idx on public.review_suggestions (cell_id);
create index review_suggestions_claimed_by_idx on public.review_suggestions (claimed_by);
create index review_suggestions_claim_idx on public.review_suggestions (claim) where claim is not null;

create trigger a_view_only before insert or update or delete on public.review_suggestions
  for each row execute function private.refuse_viewer('parent', 'review_rows', 'row_id');

alter table public.review_suggestions enable row level security;
revoke all on public.review_suggestions from anon;
revoke insert, update, delete, truncate on public.review_suggestions from authenticated;
-- The document is asked for as the person asking, so its own policy answers.
create policy review_suggestions_select on public.review_suggestions for select to authenticated
  using (
    (select private.can_read_matter(matter_id))
    and exists (select 1 from public.evidence_files f where f.id = file_id)
  );

-- ───────────────────────────── a member asks ─────────────────────────────
-- Claims the questions to ask about one document, and returns those this press may ask: the open ones among
-- `p_columns`. With `p_again` (one cell, on purpose) a dismissed or current suggestion is asked again too.
-- The stamp is the document's pages and their revisions: another page, or another reading of one, gives another.
-- Nothing is returned for a document that's excluded or removed.
create or replace function public.claim_review_questions(p_row uuid, p_columns uuid[], p_claim uuid, p_again boolean default false)
returns setof uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r record;
  stamp text;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  if p_claim is null or coalesce(cardinality(p_columns), 0) not between 1 and (case when p_again then 1 else 50 end) then
    raise exception 'choose 1 to 50 questions, or one to ask again' using errcode = 'check_violation';
  end if;
  select w.id, w.table_id, w.workspace_id, w.matter_id, w.file_id, f.removed_at, coalesce((
      select d.decision = 'excluded' from public.review_decisions d
      where d.row_id = w.id and d.column_id is null
      order by d.decided_at desc, d.id desc limit 1
    ), false) as excluded
  into r
  from public.review_rows w join public.evidence_files f on f.id = w.file_id
  where w.id = p_row and private.can_read_matter(w.matter_id);
  if r.id is null then
    raise exception 'review row not found' using errcode = 'foreign_key_violation';
  end if;
  if r.removed_at is not null or r.excluded then
    return;
  end if;
  select md5(coalesce(string_agg(p.page_no || ':' || p.text_revision, ',' order by p.page_no), '')) into stamp
  from public.evidence_pages p where p.file_id = r.file_id;
  return query
    insert into public.review_suggestions as s
      (table_id, row_id, column_id, workspace_id, matter_id, file_id, asked_by, claim, claimed_by, claimed_at, claim_stamp)
    select r.table_id, r.id, c.id, r.workspace_id, r.matter_id, r.file_id, me, p_claim, me, now(), stamp
    from public.review_columns c
    where c.id = any (p_columns) and c.table_id = r.table_id
      and not exists (select 1 from public.review_columns n where n.replaces = c.id)
      and not exists (select 1 from public.review_cells x where x.row_id = r.id and x.column_id = c.id)
    -- Always in one order, so two presses on the same document wait for each other and never deadlock.
    order by c.id
    on conflict (row_id, column_id) do update
      set claim = excluded.claim, claimed_by = excluded.claimed_by, claimed_at = excluded.claimed_at, claim_stamp = excluded.claim_stamp
      where (s.claim is null or s.claimed_at < now() - interval '10 minutes')
        and (
          p_again
          or s.status = 'asked'
          -- Out of date: the page it rests on was corrected, read again or is gone, or for "not found", any page was.
          or (s.status = 'suggested' and not exists (
            select 1 from public.evidence_pages p where p.id = s.source_page_id and p.text_revision = s.source_revision))
          or (s.status = 'not_found' and s.read_stamp is distinct from excluded.claim_stamp)
        )
    returning s.column_id;
end;
$$;
revoke all on function public.claim_review_questions(uuid, uuid[], uuid, boolean) from public;
grant execute on function public.claim_review_questions(uuid, uuid[], uuid, boolean) to anon, authenticated, service_role;

-- ───────────────────────────── the server writes what was found ─────────────────────────────
-- Gives up what is left of a claim: a call that failed, or a question whose answer couldn't be kept. A question that
-- had no result goes, and an earlier result stays as it was.
create or replace function private.release_review_questions(p_claim uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server gives up a claim' using errcode = 'insufficient_privilege';
  end if;
  delete from public.review_suggestions s where s.claim = p_claim and s.status = 'asked';
  update public.review_suggestions s set claim = null, claimed_by = null, claimed_at = null, claim_stamp = null
  where s.claim = p_claim;
end;
$$;
revoke all on function private.release_review_questions(uuid) from public;
grant execute on function private.release_review_questions(uuid) to anon, authenticated, service_role;

-- Writes one document's results and closes the claim. `p_answers` is a list with an object per question:
-- {"column", "answer", "page", "revision", "start", "end", "quote", "others"}, or only {"column"} for "not found".
-- `quote` is the passage as the server has it: the server and the database count some characters differently, and a
-- span that doesn't give those words is never kept. Returns the questions that were kept. One is not kept when somebody
-- answered it meanwhile, the question or the document was taken out, or the page's text is no longer what was read. A
-- claim that lapsed and was taken by another press keeps nothing.
create or replace function private.save_review_suggestions(
  p_claim uuid,
  p_prompt text,
  p_pages_read integer[],
  p_pages_poor integer[],
  p_pages_total integer,
  p_answers jsonb
)
returns setof uuid language plpgsql security definer set search_path = '' as $$
declare
  s record;
  a jsonb;
  page uuid;
  page_number integer;
  page_text text;
  page_revision integer;
  page_quality text;
  first_char integer;
  last_char integer;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server writes a suggestion' using errcode = 'insufficient_privilege';
  end if;
  for s in
    select x.id, x.row_id, x.column_id, x.file_id, x.claimed_by, x.claim_stamp, f.removed_at, coalesce((
        select d.decision = 'excluded' from public.review_decisions d
        where d.row_id = x.row_id and d.column_id is null
        order by d.decided_at desc, d.id desc limit 1
      ), false) as excluded
    from public.review_suggestions x join public.evidence_files f on f.id = x.file_id
    where x.claim = p_claim
    order by x.column_id
    for update of x
  loop
    select e into a from jsonb_array_elements(p_answers) e where (e ->> 'column')::uuid = s.column_id limit 1;
    continue when a is null or s.removed_at is not null or s.excluded
      or exists (select 1 from public.review_cells c where c.row_id = s.row_id and c.column_id = s.column_id)
      or exists (select 1 from public.review_columns n where n.replaces = s.column_id);
    page := null;
    page_number := null;
    page_text := null;
    page_revision := null;
    page_quality := null;
    first_char := null;
    last_char := null;
    if a ->> 'answer' is not null then
      first_char := (a ->> 'start')::integer;
      last_char := (a ->> 'end')::integer;
      select p.id, p.page_no, p.text, p.text_revision, p.quality into page, page_number, page_text, page_revision, page_quality
      from public.evidence_pages p where p.id = (a ->> 'page')::uuid and p.file_id = s.file_id;
      continue when page is null or page_revision is distinct from (a ->> 'revision')::integer
        or first_char is null or last_char is null or first_char < 0 or last_char <= first_char
        or last_char > length(page_text) or last_char - first_char > 5000
        or btrim(substr(page_text, first_char + 1, last_char - first_char)) = ''
        or substr(page_text, first_char + 1, last_char - first_char) is distinct from a ->> 'quote';
    end if;
    update public.review_suggestions x set
      -- A new reading is a new suggestion: accepting the one still on somebody's screen finds it gone.
      id = gen_random_uuid(),
      status = case when page is null then 'not_found' else 'suggested' end,
      answer = btrim(a ->> 'answer'),
      source_page_id = page,
      source_page_no = page_number,
      source_revision = page_revision,
      source_quality = page_quality,
      source_start = first_char,
      source_end = last_char,
      source_quote = substr(page_text, first_char + 1, last_char - first_char),
      other_pages = case when page is null then '{}' else coalesce((
        select array_agg(distinct o::integer order by o::integer) from jsonb_array_elements_text(a -> 'others') o
      ), '{}') end,
      pages_read = coalesce(p_pages_read, '{}'),
      pages_poor = coalesce(p_pages_poor, '{}'),
      pages_total = coalesce(p_pages_total, 0),
      read_stamp = s.claim_stamp,
      prompt_version = p_prompt,
      asked_by = s.claimed_by,
      asked_at = now(),
      decided_by = null,
      decided_at = null,
      cell_id = null,
      claim = null,
      claimed_by = null,
      claimed_at = null,
      claim_stamp = null
    where x.id = s.id;
    return next s.column_id;
  end loop;
  perform private.release_review_questions(p_claim);
end;
$$;
revoke all on function private.save_review_suggestions(uuid, text, integer[], integer[], integer, jsonb) from public;
grant execute on function private.save_review_suggestions(uuid, text, integer[], integer[], integer, jsonb) to anon, authenticated, service_role;

-- ───────────────────────────── a member decides ─────────────────────────────
-- Accepts a suggestion as the person's own answer, or `p_answer` where they changed it. Returns 'accepted', or why
-- not: 'answered' (somebody answered this cell meanwhile), 'stale' (the passage is no longer on the page) or 'gone'
-- (asked again, dismissed or accepted since, or not theirs to see). What a cell refuses (an answer that doesn't fit its
-- question, an excluded document, a question with a newer version) is refused by the cell's own checks.
create or replace function public.accept_review_suggestion(p_id uuid, p_answer text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s public.review_suggestions;
  pg record;
  first_char integer;
  cell uuid;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  select x.* into s from public.review_suggestions x where x.id = p_id and private.can_read_matter(x.matter_id) for update;
  if s.id is null then
    return 'gone';
  end if;
  if exists (select 1 from public.review_cells c where c.row_id = s.row_id and c.column_id = s.column_id) then
    return 'answered';
  end if;
  if s.status <> 'suggested' then
    return 'gone';
  end if;
  select p.id, p.text into pg from public.evidence_pages p
  join public.evidence_files f on f.id = p.file_id
  where p.id = s.source_page_id and p.file_id = s.file_id and f.removed_at is null;
  -- The passage where it was read, or where the page has it now if a correction moved it. A character the browser
  -- counts as two before the new place would put the link beside the passage, so that one is stale too.
  first_char := s.source_start;
  if substr(pg.text, first_char + 1, length(s.source_quote)) is distinct from s.source_quote then
    first_char := strpos(pg.text, s.source_quote) - 1;
    if first_char is null or first_char < 0 or left(pg.text, first_char) ~ '[\U00010000-\U0010FFFF]' then
      return 'stale';
    end if;
  end if;
  insert into public.review_cells (table_id, row_id, column_id, workspace_id, matter_id, answer, answered_by, source_page_id, source_start, source_end)
  values (s.table_id, s.row_id, s.column_id, s.workspace_id, s.matter_id, coalesce(p_answer, s.answer), me, pg.id, first_char, first_char + length(s.source_quote))
  on conflict (row_id, column_id) do nothing
  returning id into cell;
  if cell is null then
    return 'answered';
  end if;
  update public.review_suggestions x set status = 'accepted', cell_id = cell, decided_by = me, decided_at = now() where x.id = s.id;
  return 'accepted';
end;
$$;
revoke all on function public.accept_review_suggestion(uuid, text) from public;
grant execute on function public.accept_review_suggestion(uuid, text) to anon, authenticated, service_role;

-- Dismisses a suggestion or a "not found", or with `p_back` undoes that. False when it changed meanwhile.
create or replace function public.dismiss_review_suggestion(p_id uuid, p_back boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s public.review_suggestions;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  select x.* into s from public.review_suggestions x where x.id = p_id and private.can_read_matter(x.matter_id) for update;
  if s.id is null then
    return false;
  end if;
  if p_back then
    if s.status <> 'dismissed' then
      return false;
    end if;
    update public.review_suggestions x
    set status = case when s.answer is null then 'not_found' else 'suggested' end, decided_by = null, decided_at = null
    where x.id = s.id;
  else
    if s.status not in ('suggested', 'not_found') then
      return false;
    end if;
    update public.review_suggestions x set status = 'dismissed', decided_by = me, decided_at = now() where x.id = s.id;
  end if;
  return true;
end;
$$;
revoke all on function public.dismiss_review_suggestion(uuid, boolean) from public;
grant execute on function public.dismiss_review_suggestion(uuid, boolean) to anon, authenticated, service_role;
