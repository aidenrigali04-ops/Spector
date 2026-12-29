import type { NoteOf } from "@spector/core/meetings";

/* What the three sets of Meetings cases are written with: a note's lines, as the notepad keeps them. No network. */

/** A line of a note: typed, or a heading, a box that's ticked, or words crossed out. */
export type Typed = string | { heading: string } | { ticked: string } | { crossed: string };
export interface CaseNote {
  id: string;
  of: NoteOf;
  by: string;
  blocks: object[];
}

const words = (text: string, marks?: object[]) => [{ type: "text", text, ...(marks ? { marks } : {}) }];
const blockOf = (line: Typed): object => {
  if (typeof line === "string") return { type: "paragraph", content: words(line) };
  if ("heading" in line) return { type: "heading", attrs: { level: 2 }, content: words(line.heading) };
  if ("ticked" in line) return { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: words(line.ticked) }] }] };
  return { type: "paragraph", content: words(line.crossed, [{ type: "strike" }]) };
};
export const textOf = (line: Typed): string => (typeof line === "string" ? line : Object.values(line)[0]!);

/** Who typed what. `reader` is who asks: theirs are "mine". */
export interface Notes {
  by: string;
  lines: Typed[];
}
export const notesFor = (reader: string, notes: readonly Notes[]): CaseNote[] => notes.map((n, i) => ({ id: `n${i + 1}`, of: n.by === reader ? "mine" : "team", by: n.by, blocks: n.lines.map(blockOf) }));

/** As the server words them (apps/web/src/server/meetings/for-spector.ts). */
export const DETAILS =
  "Wednesday, December 2, 2026, 2:00 – 2:45 PM EST, Phone. Run by Nora Field. Filed to the matter Tidewell lease renewal, for the client Tidewell Marine Supply, Inc. People: Nora Field (firm, attended); Owen Park (firm, attended); Lena Marsh (client, attended); Theo Grant (opposing counsel, did not attend).";
/** Without what the firm says of the meeting: what a recap is given. */
export const PLAIN_DETAILS = "Wednesday, December 2, 2026, 2:00 – 2:45 PM EST, Phone. People: Nora Field (firm); Owen Park (firm); Lena Marsh (client); Theo Grant (opposing counsel).";

export const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");
/** The one line that has these words. */
export function lineWith(notes: readonly Notes[], has: string, bad: (why: string) => never): string {
  const found = notes.flatMap((n) => n.lines.map(textOf)).filter((l) => flat(l).includes(flat(has)));
  return found.length === 1 ? found[0]! : bad(`"${has}" is not in exactly one line`);
}
