import "server-only";

/** SQL: a person's name, from their profile `p`. */
export const NAME = "coalesce(nullif(p.display_name, ''), p.email, 'Former member')";

/** SQL: conversation `c` as the person `me` (a parameter, "$1") sees it: "#name", or the other people in it. */
export const whereOf = (me: string) => `case when c.kind in ('dm', 'group_dm') then
    coalesce((select string_agg(${NAME}, ', ' order by ${NAME}) from public.channel_members cm left join public.profiles p on p.id = cm.user_id
              where cm.channel_id = c.id and cm.user_id <> ${me}), 'You')
  else '#' || c.name end`;
