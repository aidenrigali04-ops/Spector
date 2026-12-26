import "server-only";

/** SQL: a person's name, from their profile `p`. */
export const NAME = "coalesce(nullif(p.display_name, ''), p.email, 'Former member')";

/** SQL: the people direct conversation `c` was opened with, as `k`. They stay its people once one has left the firm. */
export const DM_PEOPLE = "unnest(string_to_array(c.dm_key, ':')::uuid[]) k (id)";

/** SQL: conversation `c` as the person `me` (a parameter, "$1") sees it: "#name", or the other people in it. */
export const whereOf = (me: string) => `case when c.kind in ('dm', 'group_dm') then
    coalesce((select string_agg(${NAME}, ', ' order by ${NAME}) from ${DM_PEOPLE} left join public.profiles p on p.id = k.id where k.id <> ${me}), 'You')
  else '#' || c.name end`;
