import type { AiRecord } from "@spector/core";
import type { DocPassage, DocPoint, DocReading } from "@spector/core/docs";
import { z } from "zod";
import { scrubIdentityLeaks } from "../identity";
import { notInPassages } from "./docs/checks";
import { firstRecord, recordLink, recordPassages } from "./records";

/**
 * An answer about a record, in points that say where they're from: what the model is told of how to write one, the
 * shape it comes back in, and what is kept of it. Shared by every feature that reads (docs/phases/ai-slices.md): a
 * document's passages, a conversation's messages, a meeting's notes.
 */

/** The most passages one point links to. */
const MAX_FROM = 6;

/** The rules every answer is written by. `read` is what was read ("document"); `refer` is how a part of it is named to a person. */
export const howToAnswer = (read: string, refer: string) => `- Each point is one or two plain sentences that say one thing. No markdown, no bullet symbols, no headings.
- passages lists the n of every passage the point rests on, the most important first. A point that rests on no passage is thrown away, so do not write one.
- Say only what the ${read} says. Add no law, no fact from elsewhere, no opinion on whether a term is good, usual or enforceable, and no advice.
- Give figures, dates, names and defined terms exactly as the ${read} has them. Use quotation marks only around words copied exactly.
- When two passages disagree, say so in one point and list both.
- ${refer}
- Do not name or describe any AI system.`;

/** `max` is the most points the feature shows; three times that is let through, so a long answer is cut and not lost. */
export const rawReading = (max: number) =>
  z.object({
    found: z.boolean(),
    points: z.array(z.object({ text: z.string(), passages: z.array(z.number()) })).max(max * 3),
  });
export type RawReading = z.infer<ReturnType<typeof rawReading>>;

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * What holds up of what came back: points that name passages, or records, that were given, with what isn't in them
 * marked. "not_in_document" is what was read not saying, whatever it was: each product has its own words for it.
 */
export function reading(raw: RawReading, passages: readonly DocPassage[], max: number, records: readonly AiRecord[] = []): DocReading {
  if (!raw.found) return { status: "not_in_document" };
  const first = firstRecord(passages);
  const all = records.length ? [...passages, ...recordPassages(records, first)] : passages;
  const byIndex = new Map(all.map((p) => [p.index, p]));
  const points: DocPoint[] = [];
  let dropped = 0;
  for (const point of raw.points) {
    const said = scrubIdentityLeaks(flat(point.text), "auto");
    if (!said) continue;
    // Only the passages it will link to: it's checked against what the reader can open.
    const from = [...new Set(point.passages)].flatMap((n) => byIndex.get(n) ?? []).slice(0, MAX_FROM);
    if (!from.length) {
      dropped += 1;
      continue;
    }
    if (points.length === max) break;
    const kept = from.flatMap((p) => (p.index >= first ? [recordLink(records[p.index - first]!)] : []));
    points.push({
      text: said,
      from: from.filter((p) => p.index < first).map(({ index, label, text: words }) => ({ index, label, text: words })),
      ...(kept.length ? { records: kept } : {}),
      // A section's number or a heading is the open document's own: a record's is only what the record says.
      unsure: notInPassages(said, from, from.some((p) => p.index < first) ? passages : from),
    });
  }
  return points.length ? { status: "answered", points, dropped } : { status: "unbacked" };
}

/** Whether a list came back at the most that's listed at once, so there may be more than it says. */
export const isFull = (lists: readonly (readonly unknown[])[], max: number): { full?: true } => (lists.some((l) => l.length >= max) ? { full: true } : {});
