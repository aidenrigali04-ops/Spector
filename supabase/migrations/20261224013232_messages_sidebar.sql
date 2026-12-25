-- M3 Messages, Slice 7, the third of five (013230).

-- ───────────────────────────── the sidebar ─────────────────────────────
-- The sidebar, as in Slice 4, and with what's marked unread from a message of the reader's own.
create or replace function private.my_sidebar()
returns table (
  channel_id uuid, workspace_id uuid, kind public.channel_kind, name text, topic text, client_id uuid, matter_id uuid, is_private boolean,
  unread_count integer, mention_count integer, last_message_at timestamptz, last_read_message_id uuid, dm_members uuid[],
  muted boolean, notify text, section_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  return query
  with mine as materialized (
    select c.*, cm.last_read_message_id
    from public.workspace_members wm
    join public.channel_members cm on cm.workspace_id = wm.workspace_id and cm.user_id = wm.user_id
    join public.channels c on c.id = cm.channel_id
    where wm.user_id = me
      and c.archived_at is null
      and (c.kind not in ('dm', 'group_dm') or c.last_message_at is not null or c.created_by = me)
      and private.can_read_channel(c.id)
  )
  select
    c.id, c.workspace_id, c.kind, c.name, c.topic, c.client_id, c.matter_id, c.kind in ('private', 'dm', 'group_dm'),
    case when uf.id is not null then greatest(u.unread, 1) else u.unread end, u.mentions, c.last_message_at, c.last_read_message_id,
    case when c.kind in ('dm', 'group_dm') then
      array(select k.id from unnest(string_to_array(c.dm_key, ':')::uuid[]) k (id) where k.id <> me order by k.id)
    end,
    coalesce(cp.muted, false), cp.notify, cp.section_id
  from mine c
  left join public.channel_prefs cp on cp.channel_id = c.id and cp.user_id = me
  left join public.channel_messages mk on mk.id = c.last_read_message_id
  left join public.channel_messages uf on uf.id = cp.unread_from and uf.deleted_at is null
    and (mk.id is null or (uf.created_at, uf.id) > (mk.created_at, mk.id))
  -- In a muted conversation, @here and @channel don't count.
  cross join lateral (
    select
      count(*)::int as unread,
      count(*) filter (where exists (
        select 1 from public.message_mentions mm
        where mm.message_id = m.id and (mm.member_id = me or (mm.special in ('here', 'channel') and not coalesce(cp.muted, false)))
      ))::int as mentions
    from public.channel_messages m
    where m.channel_id = c.id
      and m.kind = 'message'
      and m.deleted_at is null
      and (m.thread_parent_id is null or m.also_in_channel)
      and m.author_id is distinct from me
      and m.created_at >= coalesce(mk.created_at, '-infinity')
      and (mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id))
  ) u;
end;
$$;
revoke all on function private.my_sidebar() from public, anon;
grant execute on function private.my_sidebar() to authenticated, service_role;

create or replace view public.channel_sidebar with (security_invoker = true) as
select s.channel_id, s.workspace_id, s.kind, s.name, s.topic, s.client_id, s.matter_id, s.is_private, s.unread_count, s.mention_count,
       s.last_message_at, s.last_read_message_id, s.dm_members, s.muted, s.notify, s.section_id
from private.my_sidebar() s;
