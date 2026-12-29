"use client";

import type { DocProof } from "@spector/core/docs";
import { SpellCheck, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { OFFLINE_COPY } from "../ai/asking";
import { Proofed, PROOFREAD_REST, type ProofHost } from "../docs/proofread";
import { Button } from "../ui";
import { PROOFREAD_IT, UNSAVED } from "./card-words";

/*
 * A draft's text checked by Spector before it goes out (AI in Agreements, part 3), in Spector's panel: its spelling,
 * grammar and slips, each to fix or leave. The list is Docs' own (components/docs/proofread.tsx). A fix is the lawyer's
 * edit, made in the open editor and saved as any other.
 */

type Check = { status: "asking" } | { status: "failed"; message: string; from: number } | { status: "done"; proof: DocProof; run: number };
export interface TextCheck {
  /** Null until it's first asked for. */
  check: Check | null;
  run: (from?: number) => void;
  /** Stops it, or takes away what it found. */
  clear: () => void;
}

/** The check itself, kept while the panel is put away. `asks` counts the times it was asked for elsewhere on the page. */
export function useTextCheck(agreementId: string, asks: number, settle: () => Promise<boolean>): TextCheck {
  const [check, setCheck] = useState<Check | null>(null);
  const running = useRef<AbortController | null>(null);
  const runs = useRef(0);

  const run = useCallback(
    async (from = 0) => {
      if (running.current) return;
      const asked = (running.current = new AbortController());
      setCheck({ status: "asking" });
      const end = (next: Check | null) => {
        if (running.current !== asked) return;
        running.current = null;
        setCheck(next);
      };
      const failed = (message: string) => end({ status: "failed", message, from });
      try {
        // It reads the last save.
        if (!(await settle())) return failed(UNSAVED);
        if (asked.signal.aborted) return;
        const response = await fetch(`/api/agreements/${agreementId}/proofread`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from }), signal: asked.signal });
        const body = (await response.json().catch(() => null)) as { proof?: DocProof; error?: string } | null;
        if (response.ok && body?.proof) end({ status: "done", proof: body.proof, run: ++runs.current });
        else failed(body?.error ?? OFFLINE_COPY);
      } catch {
        failed(OFFLINE_COPY);
      }
    },
    [agreementId, settle],
  );
  const clear = useCallback(() => {
    running.current?.abort();
    running.current = null;
    setCheck(null);
  }, []);

  const taken = useRef(0);
  useEffect(() => {
    if (taken.current === asks) return;
    // Not in the effect itself: the page has drawn what was pressed first.
    const timer = setTimeout(() => {
      taken.current = asks;
      void run();
    });
    return () => clearTimeout(timer);
  }, [asks, run]);
  useEffect(() => () => running.current?.abort(), []);

  return { check, run: (from) => void run(from), clear };
}

const SAYS: Record<Exclude<DocProof["status"], "checked">, string> = {
  empty: "There's no text in it to proofread yet.",
  refused: "Spector couldn't proofread this agreement.",
};

/** Asks for the check, and shows what it found. */
export function CheckText({ checking: { check, run, clear }, host }: { checking: TextCheck; host: ProofHost }) {
  const asking = check?.status === "asking";
  const found = check?.status === "done" && check.proof.status === "checked" ? check.proof : null;
  const root = useRef<HTMLElement>(null);
  // What it found is what's looked at next. Not when the panel only opens again.
  const seen = useRef(check);
  useEffect(() => {
    if (seen.current === check) return;
    seen.current = check;
    if (check) scrollWithin(root.current, { block: "nearest" });
  }, [check]);
  return (
    <section ref={root} aria-label="Check the text" aria-busy={asking || undefined} className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button size="sm" onClick={asking ? clear : () => run()}>
          {asking ? <Square aria-hidden className="fill-current" /> : <SpellCheck aria-hidden />}
          {asking ? "Stop" : check ? "Proofread it again" : PROOFREAD_IT}
        </Button>
        {check ? null : <p className="min-w-0 flex-1 basis-40 text-xs text-muted">Spelling, grammar and slips, each to fix or leave.</p>}
      </div>
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {asking ? <p className="text-ink-2">Reading it for slips…</p> : null}
        {check?.status === "failed" ? (
          <>
            <p className="text-ink-2">{check.message}</p>
            {check.from ? (
              <Button size="sm" className="self-start" onClick={() => run(check.from)}>
                {PROOFREAD_REST}
              </Button>
            ) : null}
          </>
        ) : null}
        {check?.status === "done" && check.proof.status !== "checked" ? <p className="text-ink-2">{SAYS[check.proof.status]}</p> : null}
        {/* One list for each reading: another doesn't take on what was left or fixed in this one. */}
        {found && check?.status === "done" ? <Proofed key={check.run} proof={found} host={host} onRest={run} /> : null}
      </div>
    </section>
  );
}
