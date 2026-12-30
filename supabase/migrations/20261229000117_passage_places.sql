-- A passage can be linked on a page with an emoji, or another character past U+FFFF. A link's place (`s=120-188`), and
-- `source_start` and `source_end`, are counted as the browser counts: such a character is two. Postgres counts it as
-- one, so nothing after it on the page could be linked. Both functions below turn one count into the other, and every
-- function that cuts or compares a passage uses them. What's stored stays in the browser's count, as the viewer reads it.

-- A place as the browser counts it, as Postgres counts it. Inside such a character, it's the character's start.
create function private.text_place(page_text text, shown integer)
returns integer language sql immutable parallel safe set search_path = '' as $$
  select case
    when page_text !~ '[\U00010000-\U0010FFFF]' then shown
    -- With a character put in after each, the text is as long as the browser says: count those before the place.
    else shown - length(regexp_replace(
      left(regexp_replace(page_text, '([\U00010000-\U0010FFFF])', '\1' || chr(1), 'g'), greatest(shown, 0)),
      '[^\U00010000-\U0010FFFF]', '', 'g'))
  end;
$$;
revoke all on function private.text_place(text, integer) from public;

-- And back: a place as Postgres counts it, as the browser counts it.
create function private.shown_place(page_text text, place integer)
returns integer language sql immutable parallel safe set search_path = '' as $$
  select place + length(regexp_replace(left(page_text, greatest(place, 0)), '[^\U00010000-\U0010FFFF]', '', 'g'));
$$;
revoke all on function private.shown_place(text, integer) from public;

-- ───────────────────────────── a cell's source ─────────────────────────────
-- As in 20261224004980, with the passage's place counted as Postgres does.
create or replace function private.check_review_cell()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_table uuid;
  row_file uuid;
  col_table uuid;
  col_type text;
  col_choices text[];
  a text;
  p_file uuid;
  p_no integer;
  p_text text;
  f_removed timestamptz;
  first_char integer;
  last_char integer;
begin
  if tg_op = 'UPDATE' and (new.row_id is distinct from old.row_id or new.column_id is distinct from old.column_id) then
    raise exception 'a cell never moves' using errcode = 'check_violation';
  end if;
  select r.table_id, r.file_id into row_table, row_file from public.review_rows r where r.id = new.row_id;
  select c.table_id, c.answer_type, c.choices into col_table, col_type, col_choices
  from public.review_columns c where c.id = new.column_id;
  if row_table is null or col_table is null or row_table <> col_table then
    raise exception 'cell not found' using errcode = 'foreign_key_violation';
  end if;
  select t.workspace_id, t.matter_id into new.workspace_id, new.matter_id
  from public.review_tables t where t.id = row_table;
  new.table_id := row_table;
  perform private.refuse_unreadable_matter(new.matter_id);
  if coalesce((
    select d.decision = 'excluded' from public.review_decisions d
    where d.row_id = new.row_id and d.column_id is null
    order by d.decided_at desc, d.id desc limit 1
  ), false) then
    raise exception 'this document is excluded from review' using errcode = 'check_violation';
  end if;

  -- The answer fits its question.
  a := btrim(new.answer);
  if col_type = 'text' then
    if length(a) = 0 then
      raise exception 'an answer can''t be empty' using errcode = 'check_violation';
    end if;
  elsif col_type = 'yes_no' then
    a := lower(a);
    if a not in ('yes', 'no') then
      raise exception 'the answer is yes or no' using errcode = 'check_violation';
    end if;
  elsif col_type = 'date' then
    if a !~ '^\d{4}-\d{2}-\d{2}$' or to_char(to_date(a, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> a then
      raise exception 'the answer is a date (YYYY-MM-DD)' using errcode = 'check_violation';
    end if;
  elsif col_type = 'number' then
    if a !~ '^-?\d{1,15}(\.\d{1,6})?$' then
      raise exception 'the answer is a number' using errcode = 'check_violation';
    end if;
  elsif col_type = 'choice' then
    if not (a = any (col_choices)) then
      raise exception 'the answer is one of the question''s choices' using errcode = 'check_violation';
    end if;
  end if;
  new.answer := a;

  -- Who answered and when: on a new answer only.
  if tg_op = 'INSERT' or new.answer is distinct from old.answer then
    new.answered_at := now();
    if private.is_member_session() then
      new.answered_by := (select auth.uid());
    end if;
  else
    new.answered_at := old.answered_at;
    new.answered_by := old.answered_by;
  end if;

  -- The source: a page of the row's own record, a span inside its text, copied as it is now.
  if new.source_page_id is null and new.source_start is null then
    -- Unlinked, or never linked.
    new.source_changed_at := case
      when tg_op = 'UPDATE' and old.source_start is not null then now()
      when tg_op = 'UPDATE' then old.source_changed_at
    end;
    new.source_page_no := null;
    new.source_end := null;
    new.source_quote := null;
    new.source_linked_by := null;
    new.source_linked_at := null;
  elsif tg_op = 'UPDATE' and old.source_start is not null
    and (new.source_page_id is not distinct from old.source_page_id or new.source_page_id is null)
    and new.source_start is not distinct from old.source_start and new.source_end is not distinct from old.source_end
  then
    -- The same source, or its page went away (on delete set null): its number, copy and who linked it stay.
    new.source_page_no := old.source_page_no;
    new.source_quote := old.source_quote;
    new.source_linked_by := old.source_linked_by;
    new.source_linked_at := old.source_linked_at;
    new.source_changed_at := old.source_changed_at;
  else
    select p.file_id, p.page_no, p.text, f.removed_at into p_file, p_no, p_text, f_removed
    from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
    where p.id = new.source_page_id;
    -- A removed record's page is not there to link, as its viewer says.
    if p_file is null or p_file <> row_file or f_removed is not null then
      raise exception 'page not found on this document' using errcode = 'foreign_key_violation';
    end if;
    first_char := private.text_place(p_text, new.source_start);
    last_char := private.text_place(p_text, new.source_end);
    if new.source_start is null or new.source_end is null or new.source_start < 0
      or new.source_end <= new.source_start or last_char > length(p_text) or new.source_end - new.source_start > 5000
    then
      raise exception 'the passage is a span of the page''s text, up to 5000 characters' using errcode = 'check_violation';
    end if;
    new.source_page_no := p_no;
    new.source_quote := substr(p_text, first_char + 1, last_char - first_char);
    if length(btrim(new.source_quote)) = 0 then
      raise exception 'the passage has words in it' using errcode = 'check_violation';
    end if;
    new.source_linked_at := now();
    new.source_changed_at := now();
    new.source_linked_by := coalesce((select auth.uid()), new.source_linked_by);
  end if;
  return new;
exception
  when invalid_datetime_format or datetime_field_overflow then
    raise exception 'the answer is a date (YYYY-MM-DD)' using errcode = 'check_violation';
end;
$$;
revoke all on function private.check_review_cell() from public;

-- ───────────────────────────── a suggestion ─────────────────────────────
-- As in 20261228001588, with the same change.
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
      select p.id, p.page_no, p.text, p.text_revision, p.quality into page, page_number, page_text, page_revision, page_quality
      from public.evidence_pages p where p.id = (a ->> 'page')::uuid and p.file_id = s.file_id;
      first_char := private.text_place(page_text, (a ->> 'start')::integer);
      last_char := private.text_place(page_text, (a ->> 'end')::integer);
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
      source_start = case when page is not null then (a ->> 'start')::integer end,
      source_end = case when page is not null then (a ->> 'end')::integer end,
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

-- As in 20261228001588. A passage a correction moved behind such a character is linked where it is now.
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
  -- The passage where it was read, or where the page has it now if a correction moved it.
  first_char := private.text_place(pg.text, s.source_start);
  if substr(pg.text, first_char + 1, length(s.source_quote)) is distinct from s.source_quote then
    first_char := strpos(pg.text, s.source_quote) - 1;
    if first_char is null or first_char < 0 then
      return 'stale';
    end if;
  end if;
  insert into public.review_cells (table_id, row_id, column_id, workspace_id, matter_id, answer, answered_by, source_page_id, source_start, source_end)
  values (s.table_id, s.row_id, s.column_id, s.workspace_id, s.matter_id, coalesce(p_answer, s.answer), me, pg.id,
    private.shown_place(pg.text, first_char), private.shown_place(pg.text, first_char + length(s.source_quote)))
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

-- ───────────────────────────── a fact's source ─────────────────────────────
-- As in 20261229000111, with the same change.
create or replace function public.fact_set_source(
  p_fact uuid,
  p_expected_version uuid,
  p_page uuid,
  p_start integer,
  p_end integer,
  p_quote text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts := private.lock_fact(p_fact);
  page record;
  new_kind text;
  new_ref text;
  new_title text;
  new_quote text;
  stands text;
  next_seq integer;
  made uuid := gen_random_uuid();
  first_char integer;
begin
  if f.id is null then
    return 'not_found';
  end if;
  if f.retired_at is not null then
    return 'invalid';
  end if;
  if p_expected_version is distinct from f.current_version_id then
    return 'conflict';
  end if;
  if f.source_kind is distinct from 'record' and (f.source_kind is not null or f.source_quote is not null) then
    return 'has_source';
  end if;

  if p_page is not null then
    if p_start is null or p_end is null or p_start < 0 or p_end <= p_start
      or p_quote is null or length(p_quote) not between 1 and 1000 or p_quote !~ '\S'
    then
      return 'invalid';
    end if;
    -- A removed record's page isn't there to link, nor one with no text of its own (blank, unreadable, a repeat).
    select p.page_no, p.text, p.text_revision, e.id as file_id, e.name into page
    from public.evidence_pages p
    join public.evidence_files e on e.id = p.file_id
    where p.id = p_page and e.matter_id = f.matter_id and e.workspace_id = f.workspace_id and e.removed_at is null
      and p.quality in ('ok', 'low_confidence', 'typed');
    if page.file_id is null then
      return 'no_page';
    end if;
    first_char := private.text_place(page.text, p_start);
    if substr(page.text, first_char + 1, length(p_quote)) is distinct from p_quote
      or private.shown_place(page.text, first_char + length(p_quote)) is distinct from p_end
    then
      return 'moved';
    end if;
    new_kind := 'record';
    new_title := page.name;
    new_quote := p_quote;
    new_ref := format('/matters/%s/records/%s?p=%s&s=%s-%s&r=%s#passage',
      f.matter_id, page.file_id, page.page_no, p_start, p_end, page.text_revision);
  end if;
  if new_ref is not distinct from f.source_ref then
    return 'invalid';
  end if;

  stands := case when f.classification = 'verified' then 'unresolved' else f.classification end;
  select coalesce(max(v.seq), 0) + 1 into next_seq from public.fact_versions v where v.fact_id = f.id;
  insert into public.fact_versions
    (id, fact_id, workspace_id, matter_id, seq, prior_version_id, kind, label, value, classification,
     source_quote, source_kind, source_ref, source_title, cause, retired, actor_id)
  values
    (made, f.id, f.workspace_id, f.matter_id, next_seq, f.current_version_id, f.kind, f.label, f.value, stands,
     new_quote, new_kind, new_ref, new_title, case when p_page is null then 'unsourced' else 'sourced' end, false, (select auth.uid()));
  update public.matter_facts
  set source_quote = new_quote, source_kind = new_kind, source_ref = new_ref, source_title = new_title,
      classification = stands, current_version_id = made
  where id = f.id;
  return 'saved';
end;
$$;
revoke all on function public.fact_set_source(uuid, uuid, uuid, integer, integer, text) from public, anon;
grant execute on function public.fact_set_source(uuid, uuid, uuid, integer, integer, text) to authenticated, service_role;
