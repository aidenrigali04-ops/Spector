import type { MessageRow } from "./types";

/** Whether a message is news to someone: another person's, stored, and still there. */
export const isNewsTo =
  (me: string) =>
  (m: MessageRow): boolean =>
    m.kind === "message" && !m.pending && !m.deletedAt && m.authorId !== me;
