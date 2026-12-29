import { emptyRunView, type CitationView, type RunView } from "@spector/core";
import type { Turn } from "@/lib/chat-turns";

/** Every citation the thread's answers checked, for the Sources tab, and for the panel beside an agreement. */
export function threadView(turns: readonly Turn[]): RunView {
  const citations: CitationView[] = [];
  for (const t of turns) {
    if (t.reply.kind !== "answer") continue;
    for (const s of Object.values(t.reply.sources)) if (s.citation) citations.push(s.citation);
    for (const m of t.reply.mentions) citations.push(m.citation);
  }
  return { ...emptyRunView(), status: "done", citations };
}
