-- M2 Calendar, slice 5c: each member's calendar preferences. The week starts on Sunday or Monday, times read on a
-- 12 or 24 hour clock, the grid draws in the member's own time zone (the firm's until they pick one), and a second
-- zone can run down the gutter beside it. A member reads and writes only their own row, and only while in the firm.

create table public.calendar_preferences (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  week_start smallint not null default 0 check (week_start in (0, 1)),
  clock text not null default '12' check (clock in ('12', '24')),
  -- The same shape the firm's own zone must have (workspaces.timezone).
  time_zone text check (time_zone ~ '^[A-Za-z]+(/[A-Za-z0-9_+\-]+){0,2}$'),
  second_time_zone text check (second_time_zone ~ '^[A-Za-z]+(/[A-Za-z0-9_+\-]+){0,2}$'),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

alter table public.calendar_preferences enable row level security;
revoke all on public.calendar_preferences from anon, authenticated;
grant select, delete on public.calendar_preferences to authenticated;
grant insert (workspace_id, week_start, clock, time_zone, second_time_zone) on public.calendar_preferences to authenticated;
grant update (week_start, clock, time_zone, second_time_zone, updated_at) on public.calendar_preferences to authenticated;
grant all on public.calendar_preferences to service_role;

create policy calendar_preferences_own on public.calendar_preferences for all to authenticated
  using (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id))
  with check (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id));

create trigger calendar_preferences_set_updated_at
  before update on public.calendar_preferences
  for each row execute function private.set_updated_at();
