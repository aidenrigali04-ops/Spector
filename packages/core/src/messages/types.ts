import type { RecordKind } from "./links";

/** Someone picked with @, or a record. */
export interface MentionPick {
  id: string;
  /** What a record is; left out for a person. */
  kind?: RecordKind;
  /** What was typed after the @. */
  label: string;
  /** The name they have now, when the server knows it: the mention shows this one. */
  name?: string;
}

/** What someone typed: the text with its markup, and whom they picked with @. A message, or a draft, is made of this. */
export interface Typed {
  text: string;
  mentions: MentionPick[];
}

/** A message as the browser holds it. Times are ISO strings. */
export interface MessageRow {
  id: string;
  channelId: string;
  authorId: string | null;
  authorKind: "member" | "spector" | "system";
  /** Anything but a message is a line the channel says about itself. */
  kind: "message" | "joined" | "left" | "topic" | "described" | "renamed" | "made_private" | "archived" | "unarchived" | "merged";
  body: MessageBody;
  bodyText: string;
  clientMsgId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  /** When anything about it last changed, a reaction or a pin too. */
  changedAt?: string;
  /** Only on the sender's own row before the database has it: still sending, or failed. */
  pending?: "sending" | "failed";
  /** With `pending`: what was typed, to send it again. */
  typed?: Typed;
  /** Reactions in the order they were first added, each with who reacted (oldest first). */
  reactions?: Reaction[];
  pinned?: boolean;
  files?: MessageFile[];
  /** On a reply: the first message of its thread. */
  threadParentId?: string | null;
  /** A reply shown in the conversation too, with the start of the message it answers. */
  alsoInChannel?: boolean;
  parentText?: string | null;
  /** That message, when it has chips, with the records the viewer may open: its text by their names. */
  parentChips?: { body: MessageBody; records: MessageRecord[] | null } | null;
  /** On a thread's first message: its replies, when the last one came, and who wrote the latest (three at most, the latest first). */
  replyCount?: number;
  lastReplyAt?: string | null;
  replyAuthors?: string[];
  /** In the viewer's Later and still to do, with the reminder they set. */
  saved?: { remindAt: string | null } | null;
  /** The tasks made from it, or linked to it, that the viewer may open. */
  tasks?: MessageTask[];
  /** The records its chips name, those the viewer may open. */
  records?: MessageRecord[] | null;
}

export interface MessageRecord {
  kind: RecordKind;
  id: string;
  /** What it's called now. */
  title: string;
  /** The client this one has been merged into: the title is that one's, and it's the one to open. */
  mergedInto?: string;
}

export interface MessageTask {
  id: string;
  title: string;
  dueAt: string | null;
  doneAt: string | null;
  ownerId: string;
}

export interface Reaction {
  emoji: string;
  users: string[];
}

export interface MessageFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}

export interface MessageBody {
  type: "doc";
  content: unknown[];
  /** On a channel's own line about someone: who added or removed them. */
  by?: string;
}
