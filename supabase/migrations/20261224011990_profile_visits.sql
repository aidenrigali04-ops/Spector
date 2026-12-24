-- S25: how often a person's published page is opened, and what brought people to it: their business card, their email
-- signature, the badge on their firm's website, or anything else. One number per day and kind, and nothing about who
-- opened it: no address, no browser, no account. A person reads their own numbers; only the server adds to them.

create table public.member_profile_visits (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The day where the firm is, so "today" ends when theirs does.
  day date not null,
  -- The first four are the page being opened; 'saved' is someone pressing "Save contact" on it.
  kind text not null check (kind in ('card', 'signature', 'website', 'other', 'saved')),
  times integer not null check (times > 0),
  primary key (user_id, day, kind)
);

alter table public.member_profile_visits enable row level security;
revoke all on public.member_profile_visits from anon, authenticated;
grant select on public.member_profile_visits to authenticated;
create policy member_profile_visits_select on public.member_profile_visits for select to authenticated
  using (user_id = (select auth.uid()));

-- Counts one, for the page live at an address. Quietly nothing when there's no such page, or its owner is looking.
create or replace function public.count_profile_visit(p_slug text, p_kind text, p_viewer uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server counts visits' using errcode = 'insufficient_privilege';
  end if;
  insert into public.member_profile_visits as t (user_id, day, kind, times)
    select v.user_id, (now() at time zone w.timezone)::date, p_kind, 1
    from public.member_profile_versions v join public.workspaces w on w.id = v.workspace_id
    where v.slug = p_slug and v.status = 'published' and v.user_id is distinct from p_viewer
  on conflict (user_id, day, kind) do update set times = t.times + 1;
end;
$$;
revoke all on function public.count_profile_visit(text, text, uuid) from public, anon;
grant execute on function public.count_profile_visit(text, text, uuid) to authenticated, service_role;
