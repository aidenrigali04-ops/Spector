import "server-only";
import type { MessageRow } from "@spector/core/messages";
import { asViewer, rows } from "@/server/sql";
import { authorsOf, type Author } from "./history";
import { whereOf } from "./names";
import { messageColumns, threadsReady } from "./rows";

export type LaterState = "in_progress" | "archived" | "completed";

export interface LaterItem {
  message: MessageRow;
  where: string;
  state: LaterState;
  remindAt: string | null;
}

export interface Later {
  items: LaterItem[];
  authors: Author[];
}

const EACH = 100;

/** What the signed-in person saved: reminders whose time has come first, then the latest saved. */
export async function savedForLater(): Promise<Later> {
  return asViewer(async (q, viewer) => {
    if (!(await threadsReady(q))) return { items: [], authors: [] };
    const found = await rows<MessageRow & Omit<LaterItem, "message">>(
      q,
      `select ${await messageColumns(q)}, ${whereOf("$1")} as where, s.state, s.remind_at as "remindAt"
       from (select x.*, row_number() over (partition by x.state order by coalesce(x.remind_at <= now(), false) desc, x.saved_at desc) as n
             from public.saved_messages x where x.user_id = $1 and x.workspace_id = $2) s
       join public.channel_messages m on m.id = s.message_id
       join public.channels c on c.id = m.channel_id
       where s.n <= ${EACH} order by s.n`,
      [viewer.id, viewer.firm.id],
    );
    const items = found.map(({ where, state, remindAt, ...message }) => ({ where, state, remindAt, message: message as MessageRow }));
    return { items, authors: await authorsOf(q, found) };
  });
}
