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
  /** Only on the sender's own row before the database has it: still sending, or failed. */
  pending?: "sending" | "failed";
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
