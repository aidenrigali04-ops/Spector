-- M3 Messages, Slice 7: a message is found by the records its chips name, the firm's log says who deleted one, and
-- Messages stays quick in a firm with thousands of conversations (docs/phases/m3-messages.md).
--
-- In five files, this one to 000534, each changing a table or two: people are using them, and one that held several while
-- it waited for more would fail on a deadlock, or have someone's request fail on one.

-- ───────────────────────────── the records a message names ─────────────────────────────
-- A chip holds a record's kind and id, and never its name (server/messages/chips.ts). These rows say which messages
-- name which records, so that a search can find them. Only the database reads them: a row by itself would tell someone
-- that a conversation closed to them is about a client.
create table public.message_records (
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('client', 'matter', 'document', 'event')),
  record_id uuid not null,
  primary key (message_id, kind, record_id)
);
create index message_records_record_idx on public.message_records (workspace_id, kind, record_id);
alter table public.message_records enable row level security;
revoke all on public.message_records from anon, authenticated;
grant all on public.message_records to service_role;

create or replace function private.record_chips()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    delete from public.message_records r where r.message_id = new.id;
  end if;
  insert into public.message_records (message_id, workspace_id, kind, record_id)
  select distinct new.id, new.workspace_id, n #>> '{attrs,kind}', (n #>> '{attrs,id}')::uuid
  from jsonb_path_query(new.body, 'lax $.** ? (@.type == "record")') n
  where n #>> '{attrs,kind}' in ('client', 'matter', 'document', 'event')
    and n #>> '{attrs,id}' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$';
  return null;
end;
$$;
revoke all on function private.record_chips() from public, anon, authenticated;
create trigger channel_messages_chips after insert on public.channel_messages
  for each row when (new.body @? 'lax $.** ? (@.type == "record")') execute function private.record_chips();
create trigger channel_messages_chips_changed after update of body on public.channel_messages
  for each row when (new.body is distinct from old.body) execute function private.record_chips();

-- Those written since the release that brought them, a few minutes before this.
insert into public.message_records (message_id, workspace_id, kind, record_id)
select distinct m.id, m.workspace_id, n #>> '{attrs,kind}', (n #>> '{attrs,id}')::uuid
from public.channel_messages m cross join lateral jsonb_path_query(m.body, 'lax $.** ? (@.type == "record")') n
where m.created_at > now() - interval '7 days' and m.body @? 'lax $.** ? (@.type == "record")'
  and n #>> '{attrs,kind}' in ('client', 'matter', 'document', 'event')
  and n #>> '{attrs,id}' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$';

-- Whether the caller may open a record: what row-level security says of its table.
create or replace function private.can_open_record(kind text, record uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(case can_open_record.kind
    when 'client' then private.can_read_client(record)
    when 'matter' then private.can_read_matter(record)
    when 'document' then (select private.can_see_linked(d.workspace_id, d.client_id, d.matter_id) from public.documents d where d.id = record)
    when 'event' then (
      select private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
      from public.events e where e.id = record)
  end, false)
$$;
revoke all on function private.can_open_record(text, uuid) from public, anon;
grant execute on function private.can_open_record(text, uuid) to authenticated, service_role;
