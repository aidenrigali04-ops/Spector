"use client";

import { readableBody, type PMDoc } from "@spector/core/agreements";
import type { DocJSON, DocProof } from "@spector/core/docs";
import { SpellCheck, Square, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import type { ReadsAs } from "../docs/proof-fixes";
import { Proofed, type ProofHost } from "../docs/proofread";
import { Button } from "../ui";
import { PROOFREAD_IT } from "./card-words";
import { useDraftCheck, type DraftCheck } from "./draft-check";
import type { Reads } from "./reword-at";

/*
 * A draft's text checked by Spector before it goes out (AI in Agreements, part 3), in Spector's panel: its spelling,
 * grammar and slips, each to fix or leave. The list is Docs' own (components/docs/proofread.tsx). A fix is the lawyer's
 * edit, made in the open editor and saved as any other.
 */

/** What the page has for a check: its editor, whether it can be changed now, and how a place in it is shown. */
export type DraftHost = Omit<ProofHost, "reads">;
/** `reads`: what the variables and fields read as when it was read, which finds its words again whatever they read as now. */
export interface ProofRead {
  proof: DocProof;
  reads: Reads;
}
export type TextCheck = DraftCheck<ProofRead>;
export const useTextCheck = (agreementId: string, asks: number, settle: () => Promise<boolean>): TextCheck => useDraftCheck<ProofRead>(`/api/agreements/${agreementId}/proofread`, "proof", asks, settle);

/** What one check is called, and says while it's on its way. */
export interface CheckWords {
  label: string;
  /** Its button, the first time and after. */
  ask: string;
  again: string;
  hint: string;
  asking: string;
}

/** Asks for one check of the draft, and holds what it found: `children` draws each reading, the last one of them last. */
export function CheckSection<T>({ checking: { readings, now, run, stop }, words, icon: Icon, children }: { checking: DraftCheck<T>; words: CheckWords; icon: LucideIcon; children: (found: T, last: boolean) => ReactNode }) {
  const asking = now?.status === "asking";
  const root = useRef<HTMLElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  // What it says next is what's looked at next: a list from its start. Not when the panel only opens again.
  const seen = useRef({ readings, now });
  useEffect(() => {
    const was = seen.current;
    seen.current = { readings, now };
    if (readings.length && readings !== was.readings) scrollWithin(readings.length > 1 ? latest.current : root.current, { block: "start" });
    else if (now && now !== was.now) scrollWithin(line.current, { block: "nearest" });
  }, [readings, now]);
  const says = (rest: boolean) => (
    <div ref={now?.rest === rest ? line : undefined} aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 empty:hidden">
      {now?.rest === rest ? <p className="text-ink-2">{now.status === "asking" ? words.asking : now.message}</p> : null}
      {asking && now.rest && rest ? (
        <Button size="sm" onClick={stop}>
          <Square aria-hidden className="fill-current" />
          Stop
        </Button>
      ) : null}
    </div>
  );
  const whole = asking && !now.rest;
  return (
    <section ref={root} aria-label={words.label} aria-busy={asking || undefined} className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button size="sm" disabled={asking && now.rest} onClick={whole ? stop : () => run()}>
          {whole ? <Square aria-hidden className="fill-current" /> : <Icon aria-hidden />}
          {whole ? "Stop" : readings.length || now ? words.again : words.ask}
        </Button>
        {readings.length || now ? null : <p className="min-w-0 flex-1 basis-40 text-xs text-muted">{words.hint}</p>}
      </div>
      {says(false)}
      <div aria-live="polite" className="flex flex-col gap-5 empty:hidden">
        {/* One list for each reading: another doesn't take on what was left or fixed in this one. */}
        {readings.map(({ found, run: n }, i) => (
          <div key={n} ref={i === readings.length - 1 ? latest : undefined}>
            {children(found, i === readings.length - 1)}
          </div>
        ))}
      </div>
      {says(true)}
    </section>
  );
}

const WORDS: CheckWords = { label: "Check the text", ask: PROOFREAD_IT, again: "Proofread it again", hint: "Spelling, grammar and slips, each to fix or leave.", asking: "Reading it for slips…" };
const SAYS: Record<Exclude<DocProof["status"], "checked">, string> = {
  empty: "There's no text in it to proofread yet.",
  refused: "Spector couldn't proofread this agreement.",
};

/** Asks for a proofread, and shows what it found. */
export function CheckText({ checking, host }: { checking: TextCheck; host: DraftHost }) {
  const onRest = checking.now?.status === "asking" ? null : checking.run;
  return (
    <CheckSection checking={checking} words={WORDS} icon={SpellCheck}>
      {(found, last) => <Slips found={found} last={last} host={host} onRest={onRest} />}
    </CheckSection>
  );
}

/** How the text reads, by what its variables and fields read as in one reading. */
export const useReadsAs = (reads: Reads): ReadsAs => useCallback((content) => readableBody(content as PMDoc, reads.values, reads.roles) as DocJSON, [reads]);

/** One reading's slips. The rest of a long draft goes on from the last. */
function Slips({ found: { proof, reads }, last, host, onRest }: { found: ProofRead; last: boolean; host: DraftHost; onRest: ((from: number) => void) | null }) {
  const readsAs = useReadsAs(reads);
  if (proof.status !== "checked") return last ? <p className="text-ink-2">{SAYS[proof.status]}</p> : null;
  return <Proofed proof={last ? proof : { ...proof, next: null }} host={{ ...host, reads: readsAs }} onRest={onRest} />;
}
