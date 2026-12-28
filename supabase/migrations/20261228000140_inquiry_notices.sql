-- Phase 3: the firm hears when someone sends its intake form (docs/phases/phase-3-client-portal.md).
--
-- Sending the form made a lead and told nobody. Now its owners and admins, and whoever takes its consultations, get a
-- notice that opens the lead. When the inquirer books a time, the attorney it's with gets it again, at the top and
-- unread, in place of the first. Once someone reviews the lead, nobody is asked to look at it any more. The notice
-- keeps only which inquiry it's about: the name, the words and the time booked are read from it, under the lead's walls.
-- Off with "requests", as a consultation asked for through a lawyer's page is.

alter table public.notifications add column inquiry_id uuid references public.intake_inquiries (id) on delete cascade;
create index notifications_inquiry_idx on public.notifications (inquiry_id) where inquiry_id is not null;

-- The kinds there are by now, and this one.
do $$
declare
  def text;
begin
  select pg_catalog.pg_get_constraintdef(oid) into strict def from pg_catalog.pg_constraint
  where conrelid = 'public.notifications'::regclass and conname = 'notifications_kind_check';
  if def not like '%ARRAY[%' then
    raise exception 'notifications_kind_check has no list of kinds';
  end if;
  alter table public.notifications drop constraint notifications_kind_check;
  execute format('alter table public.notifications add constraint notifications_kind_check %s', replace(def, 'ARRAY[', 'ARRAY[''inquiry''::text, '));
end $$;
alter table public.notifications
  add constraint notifications_inquiry_pair check ((kind = 'inquiry') = (inquiry_id is not null));

create function private.notify_inquiry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  taker uuid;
begin
  -- A request through a lawyer's page is added to Clients by the lawyer it was for: they know.
  if new.source <> 'form' then return null; end if;
  if tg_op = 'INSERT' then
    select a.attorney into taker from private.intake_attorney(new.workspace_id) a;
  else
    if new.review is distinct from old.review then
      update public.notifications n set read_at = now() where n.inquiry_id = new.id and n.read_at is null;
    end if;
    if new.event_id is null or new.event_id is not distinct from old.event_id then return null; end if;
    select e.organizer_id into taker from public.events e where e.id = new.event_id;
    delete from public.notifications n where n.inquiry_id = new.id and n.user_id = taker;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, inquiry_id)
  select new.workspace_id, m.user_id, 'inquiry', 'client', new.client_id, new.id
  from public.workspace_members m
  where m.workspace_id = new.workspace_id
    and (m.user_id = taker or (tg_op = 'INSERT' and m.role in ('owner', 'admin')))
    and not exists (
      select 1 from public.notification_preferences p
      where p.workspace_id = new.workspace_id and p.user_id = m.user_id and not p.requests);
  return null;
end;
$$;
revoke all on function private.notify_inquiry() from public, anon, authenticated;
create trigger intake_inquiries_notify after insert or update of review, event_id on public.intake_inquiries
  for each row execute function private.notify_inquiry();
