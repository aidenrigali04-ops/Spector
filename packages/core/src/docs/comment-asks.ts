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

/**
 * What a thread asks to be changed, as a request in words: who wrote what, oldest first. When it's too long for one, the
 * first comment and the newest replies stay, since they say what is wanted now.
 */
export function changeAskedIn([first, ...replies]: readonly SaidInThread[], max = WRITE_REQUEST_MAX): string {
  if (!first) return "";
  const line = ({ who, body }: SaidInThread, verb: string) => `${who} ${verb}: ${body.replace(/\s+/g, " ").trim()}`;
  const head = "Make the change this comment asks for, as it was settled in the replies.";
  const opening = line(first, "wrote").slice(0, Math.floor(max * 0.6));
  let left = max - head.length - opening.length - 2;
  const kept: string[] = [];
  for (const reply of replies.toReversed()) {
    const said = line(reply, "replied");
    if ((left -= said.length + 1) < 0) break;
    kept.unshift(said);
  }
  return [replies.length ? head : "Make the change this comment asks for.", opening, ...kept].join("\n");
}
