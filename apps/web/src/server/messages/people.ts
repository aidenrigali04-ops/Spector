import "server-only";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import { ROLE_LABELS, type FirmRole } from "@/server/viewer";
import { chipsIn, withNames, type Chips } from "./chips";
import { NAME } from "./names";
import type { Person } from "./panels";
import { OWN_MESSAGES } from "./rows";
import { isId } from "./write";

/* The firm's people, a colleague's card, and the direct messages list, read as the signed-in member. */

/** Everyone in the firm, for whom to write to: yourself last, where you keep notes. Read once for a page. */
export const firmPeople = cache(async (): Promise<Person[]> => {
  return asViewer((q, viewer) =>
    rows<Person>(
      q,
      `select wm.user_id as id, ${NAME} as label, case when count(*) over (partition by ${NAME}) > 1 then p.email end as hint
       from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 order by wm.user_id = $2, 2, 3`,
      [viewer.firm.id, viewer.id],
    ),
  );
});

export interface Colleague {
  id: string;
  name: string;
  email: string | null;
  /** As the screen says it: Owner, Attorney. */
  role: string;
}

/** Everyone in the firm, by name. */
export async function directory(): Promise<Colleague[]> {
  return asViewer(async (q, viewer) => {
    const all = await rows<Colleague>(
      q,
      `select wm.user_id as id, ${NAME} as name, p.email, wm.role::text as role
       from public.workspace_members wm left join public.profiles p on p.id = wm.user_id where wm.workspace_id = $1 order by 2, 3`,
      [viewer.firm.id],
    );
    return all.map((p) => ({ ...p, role: ROLE_LABELS[p.role as FirmRole] ?? p.role }));
  });
}

export interface PersonCard {
  id: string;
  name: string;
  email: string | null;
  /** As the screen says it: Owner, Attorney. */
  role: string;
  /** Matters they lead or work on that aren't closed, among those the viewer may open. */
  matters: { id: string; name: string; number: string | null }[];
}

const MATTERS = 20;

export async function personCard(id: string): Promise<PersonCard | null> {
  if (!isId(id)) return null;
  return asViewer(async (q, viewer) => {
    const person = await row<Omit<PersonCard, "matters">>(
      q,
      `select wm.user_id as id, ${NAME} as name, p.email, wm.role::text as role
       from public.workspace_members wm left join public.profiles p on p.id = wm.user_id where wm.workspace_id = $1 and wm.user_id = $2`,
      [viewer.firm.id, id],
    );
    if (!person) return null;
    const matters = await rows<PersonCard["matters"][number]>(
      q,
      `select m.id, m.name, m.number from public.matters m
       where m.workspace_id = $1 and m.deleted_at is null and m.status <> 'closed'
         and (m.lead_id = $2 or exists (select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = $2))
       order by m.name limit ${MATTERS}`,
      [viewer.firm.id, id],
    );
    return { ...person, role: ROLE_LABELS[person.role as FirmRole] ?? person.role, matters };
  });
}

export interface DirectRow {
  id: string;
  /** The other people's names, or yours when it's a note to yourself. */
  label: string;
  peerId: string | null;
  unread: number;
  at: string | null;
  /** The latest message's text, and whose it is; nothing said yet, or deleted, is null. */
  last: { text: string; authorId: string | null; files: number } | null;
}

/** Direct and group messages, the latest first, each with its latest message. */
export async function directMessages(): Promise<DirectRow[]> {
  return asViewer(async (q, viewer) => {
    const found = await rows<Omit<DirectRow, "last"> & { last: (NonNullable<DirectRow["last"]> & { chips: Chips }) | null }>(
      q,
      `select s.channel_id as id, s.unread_count as unread, s.last_message_at as at, case when s.kind = 'dm' then s.dm_members[1] end as "peerId",
              coalesce((select string_agg(${NAME}, ', ' order by ${NAME}) from unnest(s.dm_members) u (id) left join public.profiles p on p.id = u.id), $2 || ' (you)') as label,
              (select json_build_object('text', left(m.body_text, 200), 'chips', ${chipsIn("m.body")}, 'authorId', m.author_id,
                 'files', (select count(*) from public.message_files f where f.message_id = m.id))
               from public.channel_messages m where m.channel_id = s.channel_id and m.kind = 'message' and m.deleted_at is null and ${OWN_MESSAGES}
               order by m.created_at desc, m.id desc limit 1) as last
       from public.channel_sidebar s where s.workspace_id = $1 and s.kind in ('dm', 'group_dm')
       order by s.last_message_at desc nulls first, 5`,
      [viewer.firm.id, viewer.name],
    );
    return found.map((d) => ({ ...d, last: d.last && withNames(d.last) }));
  });
}
