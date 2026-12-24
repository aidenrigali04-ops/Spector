import type { Field, Run, Values } from "./format";

/** A court paper's caption is set from its blanks, wherever its line stands: who is against whom, or for a petition with nobody on the other side, the matter. */
export function captionFacts(fields: Field[], values: Values): Record<string, Run[]> {
  return Object.fromEntries(
    ["court", "plaintiff", "defendant", "matter", "case_no"].flatMap((id) => {
      const f = fields.find((x) => x.id === id);
      if (!f) return [];
      const v = values[id]?.trim();
      return [[id, [v ? { text: v, from: id } : { text: f.label, from: id, empty: true as const }]]];
    }),
  );
}
