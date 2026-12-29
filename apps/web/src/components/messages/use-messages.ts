"use client";

import { isDirect, type ChannelKind, type MessageRow, type Typed } from "@spector/core/messages";
import { createContext, useContext } from "react";
import type { RecordPreview } from "@/server/messages/actions";
import type { Author } from "@/server/messages/history";

/*
 * What a message, and a list of them, can ask of the screen it's on: the rows it holds, people's names, and what can
 * be done to a message. MessagesProvider answers.
 */

/** A conversation as its messages need to know it. */
export interface Place {
  id: string;
  kind: ChannelKind;
  title: string;
  canPost: boolean;
  /** Its matter or client is yours to look at only: nothing in it can be changed, and no work comes from it. */
  onlyView?: "matter" | "client" | null;
  /** Its matter is on legal hold: nothing in it can be deleted. */
  onHold?: boolean;
  /** The matter it's the channel of. */
  matterId?: string | null;
}

export const isDirectPlace = (p: Pick<Place, "kind"> | undefined): boolean => Boolean(p && isDirect(p.kind));

/** Why there's nothing to do here for whoever can only look at what the channel is for. */
export const lookOnly = (record: "matter" | "client", cant: string): string => `You can view this ${record}, so you can read its channel but not ${cant}.`;

export const offline = (what: string) => (): { ok: false; error: string } => ({ ok: false, error: `You're offline. ${what}` });

export interface ProposedTask {
  /** Null when its words name a record that not everyone may open: then it starts from the message, as any does. */
  title: string | null;
  ownerId: string | null;
  /** "2026-12-31". */
  day: string | null;
}

/** Something to ask about a message in a dialog, and where the keyboard goes when it's answered. */
export interface Asking {
  about: "delete" | "remind" | "task" | "versions";
  message: MessageRow;
  /** Back to the message. */
  back: () => void;
  /** On to what's typed next, once the message is gone. */
  onward: () => void;
  /** What a task starts as, when Spector found it (action-items.tsx), and what to do once there is one. */
  proposed?: ProposedTask;
  onMade?: (task: string) => void;
}

export interface MessagesApi {
  me: { id: string; name: string };
  /** Owners and admins may delete anyone's message. */
  canModerate: boolean;
  timeZone: string;
  now: Date;
  rows: MessageRow[];
  /** People's names, by id. */
  names: ReadonlyMap<string, string>;
  /** What went wrong with a message, by its id. */
  errors: Readonly<Record<string, string>>;
  /** Nothing goes out for now: there's no connection. */
  waiting: boolean;
  /** Replies that failed to send, counted by their thread. */
  unsentReplies: ReadonlyMap<string, number>;
  place: (channelId: string) => Place | undefined;
  /** The channels a #name links to. */
  channels: ReadonlyMap<string, string>;
  previews: ReadonlyMap<string, RecordPreview>;
  /** Three reactions a click away. */
  quick: string[];
  /** Says on a message what went wrong with it, or takes that back. */
  say: (id: string, error: string | null) => void;
  /** Takes in messages that arrived, and the names of the people in them. */
  learn: (messages: readonly MessageRow[], people: readonly Author[]) => void;
  /** Sends a row, new or one that failed, and keeps it on screen and in this browser until the server has it. */
  deliver: (row: MessageRow) => Promise<MessageRow | null>;
  toggleReaction: (m: MessageRow, emoji: string) => void;
  togglePin: (m: MessageRow) => void;
  toggleSaved: (m: MessageRow) => void;
  remind: (m: MessageRow, at: string | null) => void;
  finishTask: (m: MessageRow, taskId: string, done: boolean) => void;
  /** Resolves to whether it was saved. */
  edit: (m: MessageRow, typed: Typed) => Promise<boolean>;
  remove: (m: MessageRow) => Promise<void>;
  /** Opens a message's thread beside the conversation. */
  openThread: (rootId: string) => void;
  /** Asks about a message in a dialog. */
  ask: (what: Asking) => void;
}

export const MessagesContext = createContext<MessagesApi | null>(null);

export function useMessages(): MessagesApi {
  const api = useContext(MessagesContext);
  if (!api) throw new Error("useMessages must be used inside <MessagesProvider>");
  return api;
}
