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
}

export interface MessageBody {
  type: "doc";
  content: unknown[];
}
