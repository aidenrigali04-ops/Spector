import type { PassageLink } from "./passages";
import { WRITE_REQUEST_MAX } from "./write";

/*
 * Spector on a document's comments (Slice 8, Task 45): what a question about them is answered from, the change a thread
 * asks for, and a reply drafted for the person to post. Everyone who can open the document reads its comments.
 */

/** A comment, as it's given to be read. */
export interface SaidInThread {
  who: string;
  body: string;
}

/** What each person wrote in a thread, oldest first. */
export const saidIn = (t: { authorName: string; body: string; replies: readonly { authorName: string; body: string }[] }): SaidInThread[] => [t, ...t.replies].map((c) => ({ who: c.authorName, body: c.body }));

/** The most of what someone typed that a reply is drafted from, in characters. */
export const REPLY_WORDS_MAX = 1_000;

/** A reply to a thread, for the box it's typed in. Nothing is posted. */
export type CommentReply =
  | {
      status: "drafted";
      reply: string;
      /** The passages of the document it rests on. None when it's the person's own words alone. */
      from: PassageLink[];
      /** Figures, days and quoted words that are in neither the document, the thread nor what they typed. */
      unsure: string[];
    }
  | { status: "declined"; why: string }
  | { status: "too_long" }
  | { status: "refused" };

const OF_COMMENTS = /\b(?:comment(?:s|ed|er|ers|ing)?|threads?|feedback|remarks?|unresolved|resolved|repl(?:y|ies|ied))\b/i;
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a question, with those before it, is about the document's comments: it says so, or it names somebody who wrote
 * one. The threads go to a model only then.
 */
export function asksAboutComments(said: readonly string[], authors: readonly string[] = []): boolean {
  const all = said.join("\n");
  if (OF_COMMENTS.test(all)) return true;
  // "What did Priya want?": a name as names are written, so that "will" and "mark" aren't people.
  return authors.some((name) => [name, name.split(/\s+/)[0]!].some((n) => n.length > 1 && new RegExp(`(?<![\\p{L}])${escaped(n)}(?![\\p{L}])`, "u").test(all)));
}

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`);
const REPLIES_LEFT_OUT = "(Some replies in between aren't given here.)";

/**
 * What a thread asks to be changed, as a request in words, oldest first. Nobody is named: a request's names are looked
 * up in the firm's records, and who wrote a comment isn't who it's about. When it's too long for one, the first comment
 * and the newest reply stay, since that is what was wanted and what was settled, each cut short with "…" if it must be.
 */
export function changeAskedIn([first, ...replies]: readonly SaidInThread[], max = WRITE_REQUEST_MAX): string {
  if (!first) return "";
  const line = ({ body }: SaidInThread, says: string) => `${says}: ${body.replace(/\s+/g, " ").trim()}`;
  const newest = replies.at(-1);
  const opening = line(first, "The comment");
  if (!newest) {
    const head = "Make the change this comment asks for.";
    return [head, cut(opening, max - head.length - 1)].join("\n");
  }
  const head = "Make the change this comment asks for, as it was settled in the replies.";
  const between = replies.slice(0, -1).map((r) => line(r, "A reply"));
  const room = max - head.length - 2 - (between.length ? REPLIES_LEFT_OUT.length + 1 : 0);
  const settled = line(newest, between.length ? "The newest reply" : "The reply");
  const last = cut(settled, Math.max(Math.ceil(room / 2), room - opening.length));
  const start = cut(opening, room - last.length);
  let left = room - start.length - last.length;
  const kept: string[] = [];
  for (const said of between.toReversed()) {
    if ((left -= said.length + 1) < 0) break;
    kept.unshift(said);
  }
  return [head, start, ...(kept.length < between.length ? [REPLIES_LEFT_OUT] : []), ...kept, last].join("\n");
}
