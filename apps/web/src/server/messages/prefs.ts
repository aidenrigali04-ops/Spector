import "server-only";
import type { NotifyLevel, Quiet, SidebarSort } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { channelsReady } from "./rows";

/* What someone chose for Messages, and when they're not to be notified. Only they can read the first. */

/** Where a conversation opens: at its newest message, which reads it; where they left off; or at its newest, leaving what's unread. */
export type Reading = "newest" | "left_off" | "newest_unread";

export interface MessagePrefs {
  /** When they're notified, unless they chose otherwise for a conversation. */
  notify: NotifyLevel;
  /** About replies in the threads they follow too. */
  threads: boolean;
  /** Whether a notification says who wrote, and what. */
  previews: boolean;
  sort: SidebarSort;
  unreadsOnly: boolean;
  /** The sidebar sections they closed. */
  shut: string[];
  reading: Reading;
  /** Whether a screen reader says new messages as they come. */
  announce: boolean;
}

const DEFAULTS: MessagePrefs = { notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true };

export const prefsOf = async (q: Queryable, viewer: Viewer): Promise<MessagePrefs> =>
  (await row<MessagePrefs>(
    q,
    `select p.notify, p.threads, p.previews, p.sort, p.unreads_only as "unreadsOnly", p.shut, p.reading, p.announce
     from public.message_prefs p where p.workspace_id = $1 and p.user_id = $2`,
    [viewer.firm.id, viewer.id],
  )) ?? DEFAULTS;

/** Read once for a page. */
export const messagePrefs = cache(async (): Promise<MessagePrefs> => asViewer(async (q, viewer) => ((await channelsReady(q)) ? prefsOf(q, viewer) : DEFAULTS)));

/** SQL: when a person isn't to be notified, from their status `st`. */
export const QUIET = `json_build_object('until', st.paused_until, 'awake', st.awake_until, 'hours', case when st.hours_days is not null then
    json_build_object('days', st.hours_days, 'from', to_char(st.hours_from, 'HH24:MI'), 'to', to_char(st.hours_to, 'HH24:MI')) end)`;

const NEVER: Quiet = { until: null, awake: null, hours: null };

export const quietOf = async (q: Queryable, viewer: Viewer): Promise<Quiet> =>
  (await row<{ quiet: Quiet }>(q, `select ${QUIET} as quiet from public.member_status st where st.workspace_id = $1 and st.user_id = $2`, [viewer.firm.id, viewer.id]))?.quiet ?? NEVER;

export async function myQuiet(): Promise<Quiet> {
  return asViewer(async (q, viewer) => ((await channelsReady(q)) ? quietOf(q, viewer) : NEVER));
}
