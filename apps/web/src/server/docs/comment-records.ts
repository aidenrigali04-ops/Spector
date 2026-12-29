import "server-only";
import type { AiRecord } from "@spector/core";
import { asksAboutComments, saidIn } from "@spector/core/docs";
import { listComments, type ThreadView } from "./comments";
import type { EditorDoc } from "./queries";

/*
 * A document's comments as Spector is given them (Slice 8, Task 45): read as the person asking, a record for each thread,
 * and only for a question that's about them. A point that rests on one links to the thread.
 */

/** The most threads, and the most of them in characters, one question reads. */
const THREADS = 40;
const ALL = 14_000;
/** The most of one thread: its first comment, then its newest replies. */
const ONE = 2_400;
const QUOTE = 300;

const short = (s: string, max: number) => {
  const line = s.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

function textOf(t: ThreadView, when: (at: string) => string): string {
  const said = (c: { authorName: string; createdAt: string; body: string }) => `${c.authorName}, ${when(c.createdAt)}: ${short(c.body, ONE / 2)}`;
  const head = [
    `${t.resolvedAt ? `Resolved by ${t.resolvedByName}, ${when(t.resolvedAt)}.` : "Open."}${t.assigneeName ? ` Assigned to ${t.assigneeName}.` : ""}`,
    `On the words: “${short(t.anchor.quote, QUOTE)}”`,
    said(t),
  ];
  let left = ONE - head.join("\n").length;
  const kept: string[] = [];
  for (const reply of t.replies.toReversed()) {
    // The newest is what the thread came to: cut short before it's left out.
    const line = kept.length ? said(reply) : short(said(reply), left - 1);
    if ((left -= line.length + 1) < 0) break;
    kept.unshift(line);
  }
  const missing = t.replies.length - kept.length;
  return [...head, ...(missing ? [`(${missing} earlier ${missing === 1 ? "reply isn't" : "replies aren't"} given here.)`] : []), ...kept].join("\n");
}

const lastSaid = (t: ThreadView) => t.replies.at(-1)?.createdAt ?? t.createdAt;

/** The threads as records: open ones first, the latest said first. `left`: how many didn't fit. */
export function threadRecords(threads: readonly ThreadView[], doc: { id: string; title: string }, timeZone: string): { records: AiRecord[]; left: number } {
  const when = (at: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone }).format(new Date(at));
  const order = threads.toSorted((a, b) => Number(Boolean(a.resolvedAt)) - Number(Boolean(b.resolvedAt)) || lastSaid(b).localeCompare(lastSaid(a)));
  const records: AiRecord[] = [];
  let left = ALL;
  for (const t of order.slice(0, THREADS)) {
    const text = textOf(t, when);
    if ((left -= text.length) < 0) break;
    records.push({ kind: "comment", title: `${t.authorName}'s comment on “${short(t.anchor.quote, 60)}”`, of: doc.title, href: `/docs/${doc.id}?comment=${t.id}`, text, at: lastSaid(t) });
  }
  return { records, left: threads.length - records.length };
}

/** What a question about the comments is answered from. Null when it's about something else, or there are none. One that couldn't read them says so. */
export async function commentsFor(doc: Pick<EditorDoc, "id" | "title">, member: { userId: string }, said: readonly string[], timeZone: string): Promise<{ records: AiRecord[]; notRead: string[] } | null> {
  const found = await listComments(doc.id, member);
  if (!("threads" in found)) return asksAboutComments(said) ? { records: [], notRead: ["The document's comments couldn't be read right now."] } : null;
  if (!found.threads.length) return null;
  const authors = [...new Set(found.threads.flatMap((t) => saidIn(t).map((c) => c.who)))];
  if (!asksAboutComments(said, authors)) return null;
  const { records, left } = threadRecords(found.threads, doc, timeZone);
  return { records, notRead: left ? [`This document has more comments than Spector reads at once, so ${left === 1 ? "one thread was" : `${left} threads were`} left out, resolved and older ones first.`] : [] };
}
