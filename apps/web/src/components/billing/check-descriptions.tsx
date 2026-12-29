"use client";

import type { NarrativeFinding, NarrativesAnswer } from "@spector/core";
import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAsking } from "../ai/asking";
import { Button, Sheet } from "../ui";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const LINK = "min-h-6 text-left font-medium text-cta-ink hover:underline";

/** A line of the editor gets the keyboard at its description. */
export const focusLine = (n: number) => document.querySelector<HTMLElement>(`[aria-label="Line ${n} description"]`)?.focus();

interface Read {
  findings: NarrativeFinding[];
  read: number;
  after: number | null;
  left: number;
  refused: boolean;
}
const NOTHING: Read = { findings: [], read: 0, after: 0, left: 0, refused: false };

/**
 * "Check descriptions" on a draft (M5, Slice 6d): the time lines whose words could be better, as they are and as they
 * would be, and what's left to the person. Pressing it saves the draft and asks. A line changes only when its new words
 * are used, and only its words; the draft then saves as it does for typing.
 */
export function CheckDescriptions({
  me,
  invoiceId,
  lines,
  disabled,
  save,
  onWords,
}: {
  me: string;
  invoiceId: string;
  /** The draft's lines, as they are now. */
  lines: readonly { kind: string; description: string }[];
  disabled: boolean;
  /** Saves the draft: what's read is what was saved. */
  save: () => Promise<boolean>;
  onWords: (n: number, words: string) => void;
}) {
  const { asked, now, send, stop, dismiss } = useAsking<object, { answer: NarrativesAnswer }>(`${me}:${invoiceId}:descriptions`, (got) => (Array.isArray(got.findings) ? { answer: got as unknown as NarrativesAnswer } : null));
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [got, setGot] = useState<Read>(NOTHING);
  const goTo = useRef<number | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const reply = asked?.reply;
  const asking = reply?.status === "asking";

  // An answer is about the draft as it was: it goes with the editor.
  const gone = useRef(dismiss);
  useEffect(() => {
    gone.current = dismiss;
  });
  useEffect(() => () => gone.current(), []);

  const ask = async (after: number) => {
    await send({}, `/api/billing/invoices/${invoiceId}/descriptions`, { after });
    const its = now()?.reply;
    if (its?.status !== "read") return;
    const { answer } = its;
    setGot((was) => ({ findings: [...was.findings, ...answer.findings], read: was.read + answer.read, after: answer.after, left: answer.left, refused: answer.status === "refused" }));
    // The button that was pressed may be gone: the keyboard goes on from what was said, unless it's somewhere else by now.
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body || at.getAttribute("role") === "dialog") top.current?.focus();
    });
  };
  const start = async () => {
    if (starting) return;
    setStarting(true);
    const saved = await save();
    setStarting(false);
    if (!saved) return;
    setGot(NOTHING);
    setOpen(true);
    await ask(0);
  };
  const close = () => {
    setOpen(false);
    dismiss();
  };

  const isNow = (n: number, words: string) => lines[n - 1]?.description.trim() === words.trim();
  const better = got.findings.filter((f): f is NarrativeFinding & { words: string } => f.words !== null);
  // What takes words out of a line is looked at one by one.
  const whole = better.filter((f) => !f.strategy);
  const offered = whole.filter((f) => isNow(f.n, f.was));
  const used = whole.filter((f) => isNow(f.n, f.words));
  const failed = reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : null;
  const said = asking ? "Reading the descriptions." : (failed ?? (got.refused ? "Spector couldn't read these descriptions." : got.read ? summary(got) : ""));

  return (
    <>
      <Button size="sm" variant="ghost" loading={starting} disabled={disabled} onClick={() => void start()}>
        <Sparkles aria-hidden />
        Check descriptions
      </Button>
      <Sheet
        width={520}
        open={open}
        onOpenChange={(to) => {
          if (!to) close();
        }}
        onCloseAutoFocus={(e) => {
          const n = goTo.current;
          goTo.current = null;
          if (n === null) return;
          e.preventDefault();
          focusLine(n);
        }}
        title="Check descriptions"
        description="Clearer words for the same work, to use or leave. Only a line's words change, and only on this invoice."
        footer={
          <Button variant="secondary" onClick={close}>
            Done
          </Button>
        }
      >
        <div ref={top} tabIndex={-1} className="flex flex-col gap-4 focus:outline-none">
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="min-w-0 flex-1 text-sm text-ink-2">
              {said}
            </p>
            {asking ? (
              <Button size="sm" variant="ghost" onClick={stop}>
                Stop
              </Button>
            ) : offered.length > 1 || used.length > 1 ? (
              <Button size="sm" variant="secondary" onClick={() => (offered.length > 1 ? offered.forEach((f) => onWords(f.n, f.words)) : used.forEach((f) => onWords(f.n, f.was)))}>
                {offered.length > 1 ? `Use all ${offered.length}` : "Undo all"}
              </Button>
            ) : null}
          </div>
          {got.findings.length ? (
            <ul aria-label="Descriptions to look at" className="flex flex-col divide-y divide-line">
              {got.findings.map((f) => (
                <Finding
                  key={f.n}
                  finding={f}
                  state={f.words !== null && isNow(f.n, f.words) ? "used" : isNow(f.n, f.was) ? "as read" : "changed"}
                  onWords={(words) => onWords(f.n, words)}
                  onLine={() => {
                    goTo.current = f.n;
                    close();
                  }}
                />
              ))}
            </ul>
          ) : null}
          {!asking && (failed || got.left > 0) && !(reply?.status === "failed" && reply.final) ? (
            <div>
              <Button size="sm" variant="secondary" onClick={() => void ask(got.after ?? 0)}>
                {failed ? "Try again" : got.left === 1 ? "Check the last one" : `Check the next ${got.left}`}
              </Button>
            </div>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}

function summary({ findings, read, left }: Read): string {
  const of = left ? `Read ${read} of ${read + left} descriptions` : `Read ${count(read, "description")}`;
  return `${of}. ${findings.length ? `${findings.length} to look at.` : read === 1 ? "It reads well." : "They read well."}`;
}

/** What's left to the person, in words. */
function notesOn(f: NarrativeFinding): string[] {
  return [
    f.strategy ? `“${f.strategy.replace(/^[\s,;.–—-]+/, "")}” says what the firm thinks, and a bill can be read by others.${f.words !== null ? " The new words leave it out." : ""}` : null,
    f.block ? "More than one piece of work under one time. A client may ask for the time of each." : null,
    f.vague ? "It doesn't show a client what the work was." : null,
    f.dropped ? "Spector's new words didn't say the same work, so they aren't shown." : null,
  ].filter((x) => x !== null);
}

function Finding({ finding: f, state, onWords, onLine }: { finding: NarrativeFinding; state: "as read" | "used" | "changed"; onWords: (words: string) => void; onLine: () => void }) {
  const notes = [...notesOn(f), ...(state === "changed" ? ["This line has changed since it was read."] : [])];
  return (
    <li className="flex flex-col gap-1.5 py-3 text-sm first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onLine} className={LINK}>
          Line {f.n}
          <span className="sr-only">: go to it</span>
        </button>
        {f.words !== null && state !== "changed" ? (
          <Button size="sm" variant={state === "used" ? "ghost" : "secondary"} aria-label={state === "used" ? `Undo on line ${f.n}` : `Use on line ${f.n}`} onClick={() => onWords(state === "used" ? f.was : f.words!)}>
            {state === "used" ? "Undo" : "Use"}
          </Button>
        ) : null}
      </div>
      <p className="break-words text-muted">
        <span className="sr-only">{state === "used" ? "Before: " : "Now: "}</span>
        {f.was}
      </p>
      {f.words !== null ? (
        <p className="border-l-2 border-cta pl-2 break-words text-ink">
          <span className="sr-only">New words: </span>
          {f.words}
        </p>
      ) : null}
      {notes.map((note) => (
        <p key={note} className="text-ink-2">
          {note}
        </p>
      ))}
    </li>
  );
}

/**
 * The same check on one time entry, in its form (M5, Slice 6d, second part): the narrative as it's typed, before it's
 * saved. What was said goes as soon as the narrative says something else.
 */
export function CheckNarrative({ me, entryId, matterId, words, onWords, onNoMatter }: { me: string; entryId: string | null; matterId: string; words: string; onWords: (words: string) => void; onNoMatter: () => void }) {
  const { asked, send, stop, dismiss } = useAsking<{ was: string }, { answer: NarrativesAnswer }>(`${me}:${entryId ?? "new"}:narrative`, (got) => (Array.isArray(got.findings) ? { answer: got as unknown as NarrativesAnswer } : null));
  const gone = useRef(dismiss);
  useEffect(() => {
    gone.current = dismiss;
  });
  useEffect(() => () => gone.current(), []);

  const now = words.trim();
  const reply = asked?.reply;
  const answer = reply?.status === "read" ? reply.answer : null;
  const finding = answer?.findings[0] ?? null;
  const used = finding !== null && finding.words !== null && now === finding.words;
  const its = asked !== null && (now === asked.was || used);
  const asking = its && reply?.status === "asking";
  const said = !its ? "" : asking ? "Reading it." : reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : answer?.status === "refused" ? "Spector couldn't read this." : finding ? (finding.words ? "It could say the same more clearly." : "") : "It reads well.";
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" loading={asking} disabled={!now} onClick={() => (matterId ? void send({ was: now }, "/api/billing/time/check", { matterId, words: now }) : onNoMatter())}>
          <Sparkles aria-hidden />
          Check narrative
        </Button>
        {asking ? (
          <Button size="sm" variant="ghost" onClick={stop}>
            Stop
          </Button>
        ) : null}
        <p role="status" className="min-w-0 text-ink-2">
          {said}
        </p>
      </div>
      {its && finding ? (
        <div className="flex flex-col gap-1.5">
          {finding.words !== null ? (
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 border-l-2 border-cta pl-2 break-words text-ink">
                <span className="sr-only">{used ? "Before: " : "New words: "}</span>
                {used ? finding.was : finding.words}
              </p>
              <Button size="sm" variant={used ? "ghost" : "secondary"} onClick={() => onWords(used ? finding.was : finding.words!)}>
                {used ? "Undo" : "Use"}
              </Button>
            </div>
          ) : null}
          {notesOn(finding).map((note) => (
            <p key={note} className="text-ink-2">
              {note}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
