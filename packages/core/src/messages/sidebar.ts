import { fold } from "../crm/search";
import { namedBy } from "./search";

export type ChannelKind = "general" | "client" | "matter" | "open" | "private" | "dm" | "group_dm";

export const isDirect = (kind: ChannelKind): boolean => kind === "dm" || kind === "group_dm";

/** What the sidebar goes by to place a conversation, and to say how it stands. */
export interface SidebarConversation {
  id: string;
  kind: ChannelKind;
  label: string;
  unread: number;
  mentions: number;
  muted: boolean;
  /** The section of their own that the viewer put it in. */
  sectionId: string | null;
  lastMessageAt: string | null;
}

export type SidebarSort = "name" | "recent";

export interface SidebarOptions {
  /** The viewer's own sections, in their order. */
  sections: readonly { id: string; name: string }[];
  sort: SidebarSort;
  unreadsOnly: boolean;
  /** The keys of the closed sections. */
  shut: readonly string[];
  /** The conversation on screen. */
  open: string | null;
}

export interface SidebarPart<T> {
  /** The section's id, or "channels" or "direct". */
  key: string;
  name: string;
  /** One of the viewer's own: they can rename, move and delete it. */
  own: boolean;
  shut: boolean;
  rows: T[];
  /** What's drawn of them: a closed section still shows what's unread, and what's open. */
  shown: T[];
}

/** Whether a conversation has something new to show. A muted one only when it mentions you. */
export const isUnread = (r: Pick<SidebarConversation, "unread" | "mentions" | "muted">): boolean => r.mentions > 0 || (r.unread > 0 && !r.muted);

/** How much in it waits for the viewer: a direct message's new messages, a channel's mentions. */
export const waitingIn = (r: Pick<SidebarConversation, "kind" | "unread" | "mentions" | "muted">): number => (isDirect(r.kind) && !r.muted ? r.unread : r.mentions);

const byName = (a: SidebarConversation, b: SidebarConversation) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });
const byLatest = (a: SidebarConversation, b: SidebarConversation) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? "") || byName(a, b);

/**
 * The sidebar's sections: the viewer's own in their order, then Channels and Direct messages. Conversations go by name
 * or by latest message, except that direct messages outside a section always have the latest first.
 */
export function arrangeSidebar<T extends SidebarConversation>(all: readonly T[], { sections, sort, unreadsOnly, shut, open }: SidebarOptions): SidebarPart<T>[] {
  const known = new Set(sections.map((s) => s.id));
  const parts = [
    ...sections.map((s) => ({ key: s.id, name: s.name, own: true })),
    { key: "channels", name: "Channels", own: false },
    { key: "direct", name: "Direct messages", own: false },
  ];
  const placeOf = (r: T) => (r.sectionId && known.has(r.sectionId) ? r.sectionId : isDirect(r.kind) ? "direct" : "channels");
  return parts
    .map((p) => {
      const rows = all.filter((r) => placeOf(r) === p.key).toSorted(sort === "recent" || p.key === "direct" ? byLatest : byName);
      const isShut = shut.includes(p.key);
      return { ...p, shut: isShut, rows, shown: isShut || unreadsOnly ? rows.filter((r) => isUnread(r) || r.id === open) : rows };
    })
    .filter((p) => !unreadsOnly || p.shown.length > 0);
}

/** A list with one of its ids moved before another, or to the end. */
export function reorder(ids: readonly string[], id: string, before: string | null): string[] {
  if (id === before) return [...ids];
  const rest = ids.filter((x) => x !== id);
  const at = before === null ? -1 : rest.indexOf(before);
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * The conversations ⌘K offers: those the typed words name, or with none typed all but the one on screen. One whose name
 * begins with the words is before the rest, then what's unread, then the latest.
 */
export function conversationsFor<T extends SidebarConversation>(all: readonly T[], typed: string, open: string | null, most: number): T[] {
  const words = fold(typed.trim().replace(/^[@#]/, ""));
  const first = (r: T) => (words && fold(r.label).startsWith(words) ? 2 : 0) + (isUnread(r) ? 1 : 0);
  return all
    .filter((r) => (typed.trim() ? namedBy(words, r.label) : r.id !== open))
    .toSorted((a, b) => first(b) - first(a) || byLatest(a, b))
    .slice(0, most);
}
