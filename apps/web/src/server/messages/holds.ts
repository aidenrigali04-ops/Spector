import "server-only";
import type { Queryable } from "@spector/db";
import { administers } from "@/server/viewer";
import { asViewer, row, rows } from "@/server/sql";
import { NAME } from "./names";
import { recordsReady } from "./rows";

/* Legal holds, read as the signed-in member: only those of matters they can open. */

export interface Hold {
  reason: string;
  placedAt: string;
  placedBy: string | null;
}

export interface HeldMatter extends Hold {
  matterId: string;
  matter: string;
  number: string | null;
}

/** SQL: the hold `h`, with whoever placed it as profile `p`. */
const HOLD = `h.reason, h.placed_at as "placedAt", case when h.placed_by is not null then ${NAME} end as "placedBy"`;

/** The matters on hold, the latest first. */
export async function activeHolds(): Promise<HeldMatter[]> {
  return asViewer(async (q, viewer) =>
    (await recordsReady(q))
      ? rows<HeldMatter>(
          q,
          `select ${HOLD}, m.id as "matterId", m.name as matter, m.number from public.matter_holds h join public.matters m on m.id = h.matter_id
           left join public.profiles p on p.id = h.placed_by where h.workspace_id = $1 and h.released_at is null order by h.placed_at desc`,
          [viewer.firm.id],
        )
      : [],
  );
}

export const holdOn = (q: Queryable, matterId: string) =>
  row<Hold>(q, `select ${HOLD} from public.matter_holds h left join public.profiles p on p.id = h.placed_by where h.matter_id = $1 and h.released_at is null`, [matterId]);

export interface MatterRecords {
  name: string;
  hold: Hold | null;
  /** What its channel has, deleted messages and their files too. */
  channel: { id: string; name: string; messages: number; files: number } | null;
}

/** What the legal hold and export dialogs say of a matter, for an owner or admin who can open it. */
export async function matterRecords(matterId: string): Promise<MatterRecords | null> {
  return asViewer(async (q, viewer) => {
    if (!administers(viewer.role) || !(await recordsReady(q))) return null;
    const m = await row<{ name: string }>(q, "select m.name from public.matters m where m.id = $1 and m.workspace_id = $2", [matterId, viewer.firm.id]);
    if (!m) return null;
    const channel = await row<NonNullable<MatterRecords["channel"]>>(
      q,
      `select c.id, c.name, (select count(*)::int from public.channel_messages x where x.channel_id = c.id and x.kind = 'message') as messages,
              (select count(*)::int from public.message_export_files($1)) as files
       from public.channels c where c.matter_id = $1`,
      [matterId],
    );
    return { name: m.name, hold: await holdOn(q, matterId), channel };
  });
}
