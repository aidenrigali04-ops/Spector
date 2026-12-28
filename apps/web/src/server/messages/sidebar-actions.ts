"use server";

import { pausedUntil, type NotifyLevel, type Quiet, type QuietHours } from "@spector/core/messages";
import { call } from "@/server/sql";
import { messagePrefs, myQuiet, quietOf, type MessagePrefs } from "./prefs";
import { asLoaded, asResult, CLOSED, isId, type Result } from "./write";

/* What someone sets for themselves: for a conversation, their sections, their preferences, when they're not notified, and what's read. */

/** When a conversation notifies them; null goes by what they chose for all. */
export async function setNotify(channelId: string, level: NotifyLevel | null): Promise<Result<null>> {
  if (!isId(channelId)) return { ok: false, error: CLOSED };
  return asResult(async (q) => {
    await q.query("select public.channel_set_notify($1, $2)", [channelId, level]);
    return null;
  });
}

export async function setMuted(channelId: string, muted: boolean): Promise<Result<null>> {
  if (!isId(channelId)) return { ok: false, error: CLOSED };
  return asResult(async (q) => {
    await q.query("select public.channel_set_muted($1, $2)", [channelId, muted === true]);
    return null;
  });
}

const NO_SECTION = "That section isn't there anymore.";

/** Puts a conversation in one of their sections, or (null) back where it began. */
export async function placeConversation(channelId: string, sectionId: string | null): Promise<Result<null>> {
  if (!isId(channelId)) return { ok: false, error: CLOSED };
  if (sectionId !== null && !isId(sectionId)) return { ok: false, error: NO_SECTION };
  return asResult(async (q) => {
    await q.query("select public.sidebar_place($1, $2)", [channelId, sectionId]);
    return null;
  });
}

/** Names a section, making it when it's new. Gives back its id. */
export async function saveSection(sectionId: string | null, name: string): Promise<Result<string>> {
  if ((sectionId !== null && !isId(sectionId)) || typeof name !== "string") return { ok: false, error: NO_SECTION };
  return asResult((q, viewer) => call<string>(q, "public.sidebar_save_section($1, $2, $3)", [viewer.firm.id, sectionId, name]));
}

export async function deleteSection(sectionId: string): Promise<Result<null>> {
  if (!isId(sectionId)) return { ok: false, error: NO_SECTION };
  return asResult(async (q) => {
    await q.query("select public.sidebar_delete_section($1)", [sectionId]);
    return null;
  });
}

export async function orderSections(sectionIds: string[]): Promise<Result<null>> {
  if (!Array.isArray(sectionIds) || !sectionIds.every(isId)) return { ok: false, error: NO_SECTION };
  return asResult(async (q, viewer) => {
    await q.query("select public.sidebar_order_sections($1, $2::uuid[])", [viewer.firm.id, sectionIds]);
    return null;
  });
}

/** Changes these preferences, and leaves the others. */
export async function savePrefs({ unreadsOnly, ...rest }: Partial<MessagePrefs>): Promise<Result<null>> {
  return asResult(async (q, viewer) => {
    await q.query("select public.message_set_prefs($1, $2::jsonb)", [viewer.firm.id, JSON.stringify({ ...rest, ...(unreadsOnly === undefined ? {} : { unreads_only: unreadsOnly }) })]);
    return null;
  });
}

/** What the preferences show. */
export async function mySettings(): Promise<Result<{ prefs: MessagePrefs; quiet: Quiet }>> {
  return asLoaded(async () => ({ prefs: await messagePrefs(), quiet: await myQuiet() }), "Couldn't load your preferences.");
}

/** Pauses their notifications until a time. Null has them back, in quiet hours too, until those would have ended. */
export async function pauseNotifications(until: string | null): Promise<Result<null>> {
  if (until !== null && Number.isNaN(Date.parse(until))) return { ok: false, error: "Pick a time from now to a year ahead." };
  return asResult(async (q, viewer) => {
    const { hours } = await quietOf(q, viewer);
    const awake = until ? null : pausedUntil({ until: null, awake: null, hours }, new Date(), viewer.firm.timezone);
    await q.query("select public.member_pause($1, $2, $3)", [viewer.firm.id, until && new Date(until).toISOString(), awake]);
    return null;
  });
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The hours they're notified in, on the firm's clocks; null is any time. */
export async function saveHours(hours: QuietHours | null): Promise<Result<null>> {
  if (hours && !(TIME.test(hours.from) && TIME.test(hours.to))) return { ok: false, error: "Choose when your notifications start and stop." };
  return asResult(async (q, viewer) => {
    await q.query("select public.member_set_hours($1, $2, $3::time, $4::time)", [viewer.firm.id, hours?.days ?? null, hours?.from ?? null, hours?.to ?? null]);
    return null;
  });
}

/** A time the page got from the database (`asOf`), and nothing else: what's said after it stays new. */
const isTime = (asOf: unknown): asOf is string => typeof asOf === "string" && !Number.isNaN(Date.parse(asOf));

/** Marks a conversation read, to a message in it, or to the newest there was at a time. */
export async function readConversation(channelId: string, to: { message: string } | { asOf: string }): Promise<Result<null>> {
  if (!isId(channelId) || !("message" in to ? isId(to.message) : isTime(to.asOf))) return { ok: false, error: CLOSED };
  return asResult(async (q) => {
    if ("message" in to) {
      await q.query("select public.channel_mark_read($1, $2)", [channelId, to.message]);
      return null;
    }
    await q.query(
      `select public.channel_mark_read(n.channel_id, n.id) from (
         select m.channel_id, m.id from public.channel_messages m
         where m.channel_id = $1 and (m.thread_parent_id is null or m.also_in_channel) and m.created_at <= $2::timestamptz
         order by m.created_at desc, m.id desc limit 1
       ) n`,
      [channelId, to.asOf],
    );
    return null;
  });
}

/** How far they'd read in each conversation and thread that was marked read, to go back there. */
export interface Marks {
  places: { id: string; was: string | null }[];
  threads: { id: string; was: string }[];
}

/** Marks everything read that they'd been shown by then, and gives back where they were. */
export async function readEverything(asOf: string): Promise<Result<Marks>> {
  if (!isTime(asOf)) return { ok: false, error: "Nothing was marked as read." };
  return asResult((q, viewer) => call<Marks>(q, "public.message_mark_all_read($1, $2::timestamptz)", [viewer.firm.id, asOf]));
}

/** Puts them back where they were. */
export async function unreadEverything(marks: Marks): Promise<Result<null>> {
  return asResult(async (q) => {
    await q.query("select public.message_restore_read($1::jsonb)", [JSON.stringify(marks ?? {})]);
    return null;
  });
}
