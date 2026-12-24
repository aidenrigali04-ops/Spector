-- Letters from the public site's Contact page (S15, owner 2026-12-23). They join the plans' "Talk to us" requests, so
-- Spector's staff read one list. A letter says what it's about where a request names a plan. As before, only the server
-- writes or reads them, through functions. 'access' isn't a choice on the letter: it's someone who came to sign up
-- before sign-up opened, and asked to hear when it does.

alter table public.site_inquiries alter column plan drop not null;
alter table public.site_inquiries add column topic text
  check (topic is null or topic in ('price', 'move', 'how', 'problem', 'profile', 'privacy', 'lawyer', 'other', 'access'));
alter table public.site_inquiries add constraint site_inquiries_plan_or_topic check (num_nonnulls(plan, topic) = 1);

-- Saves one letter. A sixth from the same address within a day is dropped quietly (null), counted together with that
-- address's requests. More than 100 from everyone in ten minutes is a script: those are refused, so the visitor is told
-- to try again rather than thanked for a letter nobody has.
create or replace function public.submit_site_letter(
  p_topic text, p_name text, p_email text, p_firm text, p_team_size text, p_message text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server saves letters' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from public.site_inquiries where created_at > now() - interval '10 minutes') >= 100 then
    raise exception 'too many letters just now' using errcode = 'program_limit_exceeded';
  end if;
  if (select count(*) from public.site_inquiries
      where lower(email) = lower(btrim(p_email)) and created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.site_inquiries (topic, name, email, firm, team_size, message)
  values (p_topic, btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_firm), ''), nullif(p_team_size, ''), nullif(btrim(p_message), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_site_letter(text, text, text, text, text, text) from public, anon;
grant execute on function public.submit_site_letter(text, text, text, text, text, text) to authenticated, service_role;
