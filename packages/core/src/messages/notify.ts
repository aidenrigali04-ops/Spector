import { isDirect, type ChannelKind } from "./sidebar";

/** When someone is notified of a conversation's messages. "mentions" for all of them takes in direct messages. */
export type NotifyLevel = "all" | "mentions" | "nothing";

/** A new message, by what decides whether it notifies someone. */
export interface Noticed {
  kind: ChannelKind;
  /** What they chose for this conversation. Null goes by what they chose for all. */
  level: NotifyLevel | null;
  muted: boolean;
  /** It names them, or everyone in a channel they're in. */
  mentioned: boolean;
  /** A reply that stayed in its thread. */
  reply: boolean;
  /** They follow the thread it's in. */
  follows: boolean;
}

/** Whether someone is notified of a message, by what they chose. That it's new to them, and theirs to read, is asked first. */
export function notifies({ kind, level, muted, mentioned, reply, follows }: Noticed, mine: { notify: NotifyLevel; threads: boolean }): boolean {
  const chosen = level ?? mine.notify;
  if (muted || chosen === "nothing") return false;
  if (mentioned || (reply && follows && mine.threads)) return true;
  if (reply) return false;
  return chosen === "all" || (isDirect(kind) && level === null) || (follows && mine.threads);
}

export interface Said {
  who: string;
  /** The conversation as they see it: "#bellhaven", or the other people in it. */
  where: string;
  kind: ChannelKind;
  text: string;
  /** The names of the files on it. */
  files: readonly string[];
  mentioned: boolean;
  reply: boolean;
}

const LONGEST = 200;

const placeOf = ({ where, kind }: Pick<Said, "where" | "kind">) => (kind === "group_dm" ? " in a group message" : kind === "dm" ? "" : ` in ${where}`);

function said({ text, files }: Pick<Said, "text" | "files">): string {
  const words = [...text.trim().replace(/\s+/g, " ")];
  if (!words.length) return files.length === 1 ? `Sent a file: ${files[0]}` : `Sent ${files.length} files`;
  return words.length > LONGEST ? `${words.slice(0, LONGEST).join("")}…` : words.join("");
}

/** What a notification says: who wrote and where, then what. */
export function noticeText(m: Said): { title: string; body: string } {
  const did = m.mentioned ? " mentioned you" : m.reply ? " replied in a thread" : "";
  return { title: `${m.who}${did}${m.reply && !m.mentioned && m.kind === "group_dm" ? "" : placeOf(m)}`, body: said(m) };
}

/** What a reminder of a message says. One of a note to yourself has nobody to name. */
export function reminderText(m: Omit<Said, "mentioned" | "reply"> & { note: boolean }): { title: string; body: string } {
  return { title: m.note ? "Reminder" : `Reminder: ${m.who}${placeOf(m)}`, body: said(m) };
}
