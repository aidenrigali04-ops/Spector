-- S5: Home shows a lawyer or law student already on Spector one card about claiming their public page. This is when
-- they closed it, so it never comes back. Theirs alone to set, like the rest of their account's own row.
alter table public.profiles add column claim_prompt_closed_at timestamptz;
grant update (claim_prompt_closed_at) on public.profiles to authenticated;
