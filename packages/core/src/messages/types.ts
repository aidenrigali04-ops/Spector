export interface MentionPick {
  id: string;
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
  kind: "message" | "joined" | "left" | "topic" | "renamed" | "archived" | "unarchived";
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
}
