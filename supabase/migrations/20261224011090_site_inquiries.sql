-- "Talk to us" requests from the public site's plans (S1, owner 2026-12-21). No firm owns them: they're written only
-- through submit_site_inquiry and read only through site_inquiries_recent, both from the server (service role), never
-- as a member. RLS is on with no policies, so no signed-in person can read or write a row directly.

create table public.site_inquiries (
  id uuid primary key default gen_random_uuid(),
  plan text not null check (plan in ('Practice', 'Firm')),
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null check (length(email) between 3 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  firm text check (firm is null or length(btrim(firm)) between 1 and 200),
  team_size text check (team_size is null or team_size in ('1', '2-5', '6-20', '21-100', '100+')),
  message text check (message is null or length(message) <= 2000),
  created_at timestamptz not null default now()
);
create index site_inquiries_created_at_idx on public.site_inquiries (created_at desc);
create index site_inquiries_email_idx on public.site_inquiries (lower(email), created_at desc);

alter table public.site_inquiries enable row level security;
revoke all on table public.site_inquiries from anon, authenticated;

-- Saves one request. A sixth request from the same address within a day is dropped quietly (null); the visitor sees the
-- same thanks either way. More than 100 from everyone in ten minutes is a script: those are refused, so the visitor is
-- told to try again rather than thanked for a request nobody has.
create or replace function public.submit_site_inquiry(
  p_plan text, p_name text, p_email text, p_firm text, p_team_size text, p_message text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  -- Only the server: members may execute every function (rls.test.ts), so each refuses inside.
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server saves requests' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from public.site_inquiries where created_at > now() - interval '10 minutes') >= 100 then
    raise exception 'too many requests just now' using errcode = 'program_limit_exceeded';
  end if;
  if (select count(*) from public.site_inquiries
      where lower(email) = lower(btrim(p_email)) and created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.site_inquiries (plan, name, email, firm, team_size, message)
  values (p_plan, btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_firm), ''), nullif(p_team_size, ''), nullif(btrim(p_message), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_site_inquiry(text, text, text, text, text, text) from public, anon;
grant execute on function public.submit_site_inquiry(text, text, text, text, text, text) to authenticated, service_role;

-- The newest requests first, for Spector's staff page (/internal/inquiries).
create or replace function public.site_inquiries_recent(p_limit integer default 200)
returns setof public.site_inquiries language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server reads requests' using errcode = 'insufficient_privilege';
  end if;
  return query select * from public.site_inquiries order by created_at desc limit least(greatest(p_limit, 1), 1000);
end;
$$;
revoke all on function public.site_inquiries_recent(integer) from public, anon;
grant execute on function public.site_inquiries_recent(integer) to authenticated, service_role;
