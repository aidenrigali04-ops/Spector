"use client";

import type { AgreedTerm, TermsAnswer, TermsCheck } from "@spector/core";
import { Sparkles } from "lucide-react";
import { useId, useRef } from "react";
import { useAsking } from "../ai/asking";
import { SpectorMark } from "../brand/logos";
import { Button } from "../ui";
import { LineLinks, OpenAgreement } from "./prebill-findings";

const SAYS: Record<Exclude<TermsCheck["status"], "compared">, string> = {
  none: "Spector found no terms in it on rates, limits or what may be billed.",
  unbacked: "Spector couldn't show where its answer comes from in the agreement, so there's nothing to compare. Read it yourself.",
  empty: "The signed agreement has no text Spector can read.",
  too_long: "The agreement is too long to read at once. Read it yourself.",
  refused: "Spector couldn't read this agreement.",
};
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const LIST = new Intl.ListFormat("en-US");
/** A clause, with its number where it has one. */
const quoted = ({ words, from }: AgreedTerm) => `${from.label ? `${from.label} ` : ""}“${words}”`;

/**
 * The draft beside the signed agreement's written terms, in the review (M5, Slice 6b). Nothing is read until the person
 * asks. What differs comes first, then what they have to compare themselves, each with the clause it's from; what
 * agrees is folded away. It changes nothing, and it never says that a draft follows its agreement.
 */
export function AgreementTerms({ me, invoiceId, version, lines, onLine }: { me: string; invoiceId: string; /** The draft as it was saved: an answer is that draft's. */ version: number; lines: readonly { description: string }[]; onLine: (n: number) => void }) {
  const heading = useId();
  const place = `${me}:${invoiceId}:terms`;
  const { asked, now, send, stop } = useAsking<object, { answer: TermsAnswer }>(`${place}:${version}`, (got) => (typeof got.check === "object" && got.check ? { answer: got as unknown as TermsAnswer } : null), place);
  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  const answer = reply?.status === "read" ? reply.answer : null;
  const said = asking
    ? "Reading the agreement."
    : reply?.status === "stopped"
      ? "Stopped."
      : reply?.status === "failed"
        ? reply.message
        : answer
          ? answer.check.status === "compared"
            ? summary(answer.check)
            : SAYS[answer.check.status]
          : "";
  const section = useRef<HTMLElement>(null);
  const check = async () => {
    await send({}, `/api/billing/invoices/${invoiceId}/terms`, {});
    if (now()?.reply.status !== "read") return;
    // The button that was pressed is gone: the keyboard goes on from the answer, unless it's somewhere else by now.
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!at || at === document.body || at.getAttribute("role") === "dialog") section.current?.focus();
    });
  };
  const titles = new Map((answer?.read ?? []).map((a) => [a.id, a.title]));
  return (
    <section ref={section} tabIndex={-1} aria-labelledby={heading} className="flex flex-col gap-2.5 rounded-md border border-line p-3 focus:outline-none">
      <h3 id={heading} className="flex items-center gap-2 text-sm font-medium text-ink">
        <SpectorMark size={16} />
        The agreement&apos;s terms
      </h3>
      {asked ? null : <p className="text-sm text-muted">Spector can read what the client signed and compare its rates, limits and exceptions with this draft.</p>}
      <p role="status" className="text-sm text-ink-2 empty:hidden">
        {said}
      </p>
      {answer?.check.status === "compared" ? (
        <>
          <Terms title="Not what was agreed" terms={answer.check.differ} titles={titles} lines={lines} onLine={onLine} />
          <Terms title="To compare yourself" terms={answer.check.read} titles={titles} lines={lines} onLine={onLine} />
          {answer.check.agree.length ? (
            <details className="text-sm">
              <summary className="min-h-6 cursor-pointer text-ink-2">{answer.check.agree.length === 1 ? "1 term agrees" : `${answer.check.agree.length} terms agree`}</summary>
              <ul className="mt-1 flex flex-col gap-1.5 text-muted">
                {answer.check.agree.map((t, i) => (
                  <li key={i}>
                    {t.text} {quoted(t)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
      {answer ? (
        <p className="text-xs text-muted">
          {answer.read.length ? (
            <>
              Read:{" "}
              {answer.read.map((a, i) => (
                <span key={a.id}>
                  {i ? ", " : ""}
                  <OpenAgreement id={a.id} label={a.title} />
                </span>
              ))}
              . A term can be missed, so this doesn&apos;t stand in for reading {answer.read.length === 1 ? "it" : "them"}.
            </>
          ) : null}{" "}
          {answer.left.length ? `Not read: ${LIST.format(answer.left.map((a) => `“${a.title}”`))}.` : null}
        </p>
      ) : null}
      {answer || (reply?.status === "failed" && reply.final) ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" loading={asking} onClick={() => void check()}>
            <Sparkles aria-hidden className="size-3.5" />
            {reply?.status === "failed" ? "Try again" : "Check against the agreement"}
          </Button>
          {asking ? (
            <Button size="sm" variant="ghost" onClick={stop}>
              Stop
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function summary({ differ, read, agree }: Extract<TermsCheck, { status: "compared" }>): string {
  const found = [...(differ.length ? [`${count(differ.length, "thing")} that ${differ.length === 1 ? "isn't" : "aren't"} what was agreed`] : []), ...(read.length ? [`${read.length} to compare yourself`] : [])];
  if (found.length) return `Spector found ${LIST.format(found)}.`;
  return agree.length ? "Spector found nothing that differs from the terms it compared." : "Spector found terms, and none that bear on this draft.";
}

function Terms({ title, terms, titles, lines, onLine }: { title: string; terms: readonly AgreedTerm[]; titles: ReadonlyMap<string, string>; lines: readonly { description: string }[]; onLine: (n: number) => void }) {
  const heading = useId();
  if (!terms.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <h4 id={heading} className="text-xs font-semibold text-ink-2">
        {title}
      </h4>
      <ul aria-labelledby={heading} className="flex flex-col gap-3 text-sm">
        {terms.map((t, i) => (
          <li key={i} className="flex flex-col gap-1">
            <p>{t.text}</p>
            <p className="border-l-2 border-line-strong pl-2 text-ink-2">
              {quoted(t)}
              {/* With one agreement, the line below says which. */}
              {titles.size > 1 ? (
                <>
                  {" "}
                  <OpenAgreement id={t.agreementId} label={titles.get(t.agreementId) ?? "Open the agreement"} />
                </>
              ) : null}
            </p>
            <LineLinks at={t.lines} lines={lines} onLine={onLine} />
          </li>
        ))}
      </ul>
    </div>
  );
}
