import "server-only";

/** SQL: a person's name, from their profile `p`. */
export const NAME = "coalesce(nullif(p.display_name, ''), p.email, 'Former member')";

/** SQL: the people direct conversation `c` was opened with, as `k`. They stay its people once one has left the firm. */
export const DM_PEOPLE = "unnest(string_to_array(c.dm_key, ':')::uuid[]) k (id)";

/** SQL: conversation `c` as the person `me` (a parameter, "$1") sees it: "#name", or the other people in it. */
export const whereOf = (me: string) => `case when c.kind in ('dm', 'group_dm') then
    coalesce((select string_agg(${NAME}, ', ' order by ${NAME}) from ${DM_PEOPLE} left join public.profiles p on p.id = k.id where k.id <> ${me}), 'You')
  else '#' || c.name end`;

/**
 * 'matter' or 'client' when that's what the channel is for and the viewer was given it to look at, not to work on: they
 * read it and write nothing in it (`private.refuse_viewer`). Null for everybody else, and in every other conversation.
 */
export const ONLY_VIEWED = `(case when c.matter_id is not null then case when private.views_matter_only(c.matter_id) then 'matter' end
  when c.client_id is not null and private.views_client_only(c.client_id) then 'client' end)`;
export type OnlyViewed = "matter" | "client" | null;

/** SQL: the group that group `c` went on as. Out of the row's JSON, so it's null in the minutes before its migration has run. */
export const goesOnAs = (c: string) => `(to_jsonb(${c}) ->> 'replaced_by')::uuid`;

/** Whether the viewer can post in it: not in an archived one, nor in one they only look at. */
export const CAN_POST = `(private.can_post(c.id) and ${ONLY_VIEWED} is null)`;
