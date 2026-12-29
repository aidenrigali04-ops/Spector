-- M3 Messages, Slice 7, the second of five (000530).

-- ───────────────────────────── marked unread ─────────────────────────────
-- What you wrote isn't new to you, so a conversation marked unread from a message of your own (a note to yourself, say)
-- would still count as read. The message it was marked from keeps it unread, until you've read past it.
-- Messages first, as someone posting takes them. In a block, because the hosted database refuses a file's first lock on
-- its own. It waits its turn: until the next files have run, one read of a large firm's sidebar can take half a minute.
do $$ begin lock table public.channel_messages in share row exclusive mode; end; $$;
alter table public.channel_prefs add column unread_from uuid references public.channel_messages (id) on delete set null;
create index channel_prefs_unread_from_idx on public.channel_prefs (unread_from) where unread_from is not null;

create or replace function public.message_mark_unread(message_id uuid, in_thread boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into target from public.channel_messages m where m.id = message_mark_unread.message_id;
  if not found or not private.can_read_channel(target.channel_id) then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if target.thread_parent_id is not null and (in_thread or not target.also_in_channel) then
    insert into public.thread_follows as f (parent_id, user_id, workspace_id, channel_id, last_read_at)
    values (target.thread_parent_id, me, target.workspace_id, target.channel_id, target.created_at - interval '1 microsecond')
    on conflict (parent_id, user_id) do update set following = true, last_read_at = excluded.last_read_at;
    return;
  end if;
  update public.channel_members cm
  set last_read_at = now(), last_read_message_id = (
    select b.id from public.channel_messages b
    where b.channel_id = target.channel_id and (b.thread_parent_id is null or b.also_in_channel)
      and (b.created_at, b.id) < (target.created_at, target.id)
    order by b.created_at desc, b.id desc limit 1
  )
  where cm.channel_id = target.channel_id and cm.user_id = me;
  if not found then
    raise exception 'You''re not in this channel yet, so nothing in it counts as unread. Post in it to join.' using errcode = '22023';
  end if;
  perform private.my_channel_prefs(target.channel_id);
  update public.channel_prefs p set unread_from = target.id where p.channel_id = target.channel_id and p.user_id = me;
end;
$$;
