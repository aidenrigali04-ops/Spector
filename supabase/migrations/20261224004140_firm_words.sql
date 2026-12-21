-- M4 Docs (Google Docs), Slice 3, Task 18 (docs/phases/m4-docs.md): spelling with the firm's own words.
--
-- 1. Spelling is checked in the browser, with a US English dictionary, Spector's legal dictionary
--    (@spector/core/docs spelling.ts) and the words the firm has added: the names, places and terms of its
--    practice that no dictionary has. This table holds those, one row per word per firm.
-- 2. A word is one word: 1 to 64 characters with no space, and unique per firm whatever its case, as
--    spelling compares them. It's kept as it was first added ("Okafor"), so a suggestion can use that case.
-- 3. The firm's members read its words. Any member adds one from a misspelling's menu (firm_word_add); only
--    owners and admins remove one (firm_word_remove), in Tools > Spelling > Firm dictionary. Nobody writes the
--    table directly. Following main's Postgres 17 rule, members and anonymous callers may call both functions,
--    and each refuses inside on its first statement.

create table public.firm_words (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  word text not null check (char_length(word) between 1 and 64 and word !~ '\s'),
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now()
);
create unique index firm_words_word_key on public.firm_words (workspace_id, lower(word));
create index firm_words_added_by_idx on public.firm_words (added_by);

-- Read by the firm's members; written only by the functions below.
alter table public.firm_words enable row level security;
revoke all on public.firm_words from anon, authenticated;
grant select on public.firm_words to authenticated;
grant all on public.firm_words to service_role;
create policy firm_words_select on public.firm_words for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- ───────────────────────────── functions ─────────────────────────────
-- Adds a word to the firm's dictionary, for any member. Returns the word as stored: the one there already when
-- it's there in another case.
create or replace function public.firm_word_add(ws uuid, word text)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  w text := btrim(firm_word_add.word);
  stored text;
begin
  if not private.is_workspace_member(ws) then
    raise exception 'only the firm''s members add to its dictionary' using errcode = 'insufficient_privilege';
  end if;
  if w is null or char_length(w) not between 1 and 64 or w ~ '\s' then
    raise exception 'a word is 1 to 64 characters with no space' using errcode = 'check_violation';
  end if;
  insert into public.firm_words (workspace_id, word, added_by)
  values (ws, w, (select auth.uid()))
  on conflict (workspace_id, lower(word)) do nothing;
  select f.word into stored from public.firm_words f where f.workspace_id = ws and lower(f.word) = lower(w);
  return stored;
end;
$$;

-- Removes a word from the firm's dictionary, whatever its case, for owners and admins. Whether it was there.
create or replace function public.firm_word_remove(ws uuid, word text)
returns boolean language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.is_workspace_admin(ws) then
    raise exception 'only owners and admins remove words from the firm''s dictionary'
      using errcode = 'insufficient_privilege';
  end if;
  delete from public.firm_words f where f.workspace_id = ws and lower(f.word) = lower(btrim(firm_word_remove.word));
  return found;
end;
$$;

revoke all on function public.firm_word_add(uuid, text) from public, anon;
revoke all on function public.firm_word_remove(uuid, text) from public, anon;
grant execute on function public.firm_word_add(uuid, text) to anon, authenticated, service_role;
grant execute on function public.firm_word_remove(uuid, text) to anon, authenticated, service_role;
