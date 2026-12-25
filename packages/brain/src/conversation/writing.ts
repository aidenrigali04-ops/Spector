import { HISTORY_TURNS, type ConversationContext } from "./contracts";
import { changesTheText, namesTheText } from "./route-guards";

/*
 * A text the member asked for (a message, a letter, their notes written up) is written from the documents they name or
 * attach (owner, 2026-12-24). That loosens the ruling of 2026-12-07 for writing only: a question sent with a document is
 * still answered from it in the fixed order, and any other general answer still sees no document and nothing written
 * from one. What a text was written from is on its label and is stored with it.
 */

type Turn = ConversationContext["history"]["turns"][number];

const fromDocuments = (t: Turn): boolean => (t.writtenFrom?.length ?? 0) > 0;

/** Whether the message changes a text already in the chat: the one just above, or one it names ("add that to the email"). */
function changesOne(question: string, ctx: ConversationContext): boolean {
  const { turns } = ctx.history;
  if (!turns.some((t) => t.writtenFrom) || !changesTheText(question)) return false;
  return turns.at(-1)!.writtenFrom !== undefined || namesTheText(question);
}

/** Whether this turn writes a text: the member asked for one, or changes one that was written here. */
export function writesText(question: string, ctx: ConversationContext): boolean {
  return ctx.writes === true || changesOne(question, ctx);
}

export interface Writing {
  /** The documents it is written from, by name, each once: the turn's own, and those of the earlier texts sent with it. */
  from: string[];
  /** Earlier texts written from documents, sent with it because it changes one. Any other turn is sent none. */
  drafts: Turn[];
}

/** What the turn's text is written from; null for a turn that writes none. */
export function writingOf(question: string, ctx: ConversationContext): Writing | null {
  if (!writesText(question, ctx)) return null;
  const drafts = changesOne(question, ctx) ? ctx.history.turns.slice(-HISTORY_TURNS).filter(fromDocuments) : [];
  return { from: [...new Set([...ctx.documents.map((d) => d.name), ...drafts.flatMap((t) => t.writtenFrom!)])], drafts };
}
