"use client";

import type { DocProof } from "@spector/core/docs";
import { SpellCheck, Square, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { Proofed, PROOFREAD_REST, type ProofHost } from "../docs/proofread";
import { Button } from "../ui";
import { PROOFREAD_IT } from "./card-words";
import { useDraftCheck, type DraftCheck } from "./draft-check";

/*
 * A draft's text checked by Spector before it goes out (AI in Agreements, part 3), in Spector's panel: its spelling,
 * grammar and slips, each to fix or leave. The list is Docs' own (components/docs/proofread.tsx). A fix is the lawyer's
 * edit, made in the open editor and saved as any other.
 */

export type TextCheck = DraftCheck<DocProof>;
export const useTextCheck = (agreementId: string, asks: number, settle: () => Promise<boolean>): TextCheck => useDraftCheck<DocProof>(`/api/agreements/${agreementId}/proofread`, "proof", asks, settle);

/** What one check is called, and says while it's on its way. */
export interface CheckWords {
  label: string;
  /** Its button, the first time and after. */
  ask: string;
  again: string;
  hint: string;
  asking: string;
}

/** Asks for one check of the draft, and holds what it found. */
export function CheckSection<T>({ checking: { check, run, clear }, words, icon: Icon, rest, children }: { checking: DraftCheck<T>; words: CheckWords; icon: LucideIcon; rest?: string; children: ReactNode }) {
  const asking = check?.status === "asking";
  const root = useRef<HTMLElement>(null);
  // What it found is what's looked at next. Not when the panel only opens again.
  const seen = useRef(check);
  useEffect(() => {
    if (seen.current === check) return;
    seen.current = check;
    if (check) scrollWithin(root.current, { block: "nearest" });
  }, [check]);
  return (
    <section ref={root} aria-label={words.label} aria-busy={asking || undefined} className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button size="sm" onClick={asking ? clear : () => run()}>
          {asking ? <Square aria-hidden className="fill-current" /> : <Icon aria-hidden />}
          {asking ? "Stop" : check ? words.again : words.ask}
        </Button>
        {check ? null : <p className="min-w-0 flex-1 basis-40 text-xs text-muted">{words.hint}</p>}
      </div>
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {asking ? <p className="text-ink-2">{words.asking}</p> : null}
        {check?.status === "failed" ? (
          <>
            <p className="text-ink-2">{check.message}</p>
            {check.from && rest ? (
              <Button size="sm" className="self-start" onClick={() => run(check.from)}>
                {rest}
              </Button>
            ) : null}
          </>
        ) : null}
        {children}
      </div>
    </section>
  );
}

const WORDS: CheckWords = { label: "Check the text", ask: PROOFREAD_IT, again: "Proofread it again", hint: "Spelling, grammar and slips, each to fix or leave.", asking: "Reading it for slips…" };
const SAYS: Record<Exclude<DocProof["status"], "checked">, string> = {
  empty: "There's no text in it to proofread yet.",
  refused: "Spector couldn't proofread this agreement.",
};

/** Asks for a proofread, and shows what it found. */
export function CheckText({ checking, host }: { checking: TextCheck; host: ProofHost }) {
  const done = checking.check?.status === "done" ? checking.check : null;
  return (
    <CheckSection checking={checking} words={WORDS} icon={SpellCheck} rest={PROOFREAD_REST}>
      {/* One list for each reading: another doesn't take on what was left or fixed in this one. */}
      {done?.found.status === "checked" ? <Proofed key={done.run} proof={done.found} host={host} onRest={checking.run} /> : null}
      {done && done.found.status !== "checked" ? <p className="text-ink-2">{SAYS[done.found.status]}</p> : null}
    </CheckSection>
  );
}
