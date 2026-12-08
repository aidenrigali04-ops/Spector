"use client";

import { Button, FOCUS_RING } from "@/components/ui";
import { usePreview } from "@/components/shell/preview-state";
import { cn } from "@/lib/cn";
import {
  CHECK_KINDS,
  CHECK_LABELS,
  NOT_A_CITATOR,
  type CheckKind,
  type CheckOutcome,
  type DiffPart,
  type RunView,
} from "@spector/core";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleDashed,
  CircleHelp,
  Minus,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { ResultBadge } from "./result-badge";
import { TreatmentDetail } from "./treatment-detail";
import {
  caseName,
  comparedPassage,
  misquoteDiff,
  resultStatus,
  shortCite,
  treatmentProvenance,
} from "./results";

/** Each check's result: an icon and a word, never colour alone. */
const OUTCOME_UI: Record<CheckOutcome, { Icon: LucideIcon; tone: string; word: string }> = {
  pass: { Icon: Check, tone: "text-status-verified-fg", word: "Passed" },
  not_applicable: { Icon: Minus, tone: "text-muted", word: "Not applicable" },
  warn: { Icon: TriangleAlert, tone: "text-status-review-fg", word: "Needs a look" },
  uncertain: { Icon: CircleHelp, tone: "text-status-review-fg", word: "Uncertain" },
  fail: { Icon: X, tone: "text-status-problem-fg", word: "Failed" },
  out_of_coverage: { Icon: CircleDashed, tone: "text-status-unchecked-fg", word: "Not run" },
};

const PASSAGE_LABEL: Partial<Record<CheckKind, string>> = {
  quote_fidelity: "The opinion's words",
  proposition_support: "The passage Spector read",
  treatment: "From the later opinion",
};

/**
 * The Sources tab. With a citation picked: the case as the source names it and the citation as the
 * document gave it, the status word, each check with its result and reason, the compared passage (with the
 * word-level difference for a misquote), and when and where the treatment check looked. Without one: the
 * citations to pick from, problems first.
 */
/** `live`: checking over an open stream, so "Checking" may turn; still while reconnecting. */
export function SourceView({
  view,
  settled,
  live = false,
}: {
  view: RunView;
  settled: boolean;
  live?: boolean;
}) {
  const preview = usePreview();
  const selected = view.citations.find((c) => c.id === preview.selectedCitationId) ?? null;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cameFrom = useRef<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // The person picked a citation (a chip, a problem row): focus its heading.
  useEffect(() => {
    if (selected && preview.takeCitationFocus()) headingRef.current?.focus();
  }, [selected, preview, preview.citationRequest]);

  // Back to the list: focus the row of the citation the person was reading.
  useEffect(() => {
    if (selected || !cameFrom.current) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-citation-id="${CSS.escape(cameFrom.current)}"]`)
      ?.focus();
    cameFrom.current = null;
  }, [selected]);

  if (!selected) {
    if (view.citations.length === 0) {
      return (
        <p className="max-w-prose text-sm text-muted">
          {settled
            ? "This check found no citations."
            : "Citations appear here as Spector finds them."}
        </p>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted">Pick a citation to see the passage Spector compared.</p>
        <ul ref={listRef} className="-mx-3 flex flex-col">
          {view.citations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                data-citation-id={c.id}
                onClick={() => preview.openCitation(c.id)}
                className={cn(
                  "group flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-surface",
                  FOCUS_RING,
                  "focus-visible:outline-offset-[-2px]",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {shortCite(c.rawText)}
                </span>
                <ResultBadge status={resultStatus(c, settled)} live={live} />
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted group-hover:text-ink"
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const status = resultStatus(selected, settled);
  const name = caseName(selected.rawText);
  const rest = selected.rawText.slice(name.length).replace(/^[,\s]+/, "");
  const passage = comparedPassage(selected);
  const diff = misquoteDiff(selected);
  const ran = CHECK_KINDS.filter((k) => selected.checks[k]);
  // A case that wasn't found stops the other checks: list only what ran.
  const stopped = selected.badge !== undefined && ran.length < CHECK_KINDS.length;

  return (
    <article className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-3 self-start text-muted"
          onClick={() => {
            cameFrom.current = selected.id;
            preview.selectCitation(null);
          }}
        >
          <ArrowLeft aria-hidden />
          All citations
        </Button>
        <h3
          ref={headingRef}
          tabIndex={-1}
          data-preview-focus=""
          className={cn("rounded-md text-lg font-medium tracking-headline", FOCUS_RING)}
        >
          {name}
        </h3>
        {/* The rest of the citation, so the name isn't said twice. */}
        {rest ? <p className="text-sm text-muted">{rest}</p> : null}
        {selected.sourceLabel || selected.page !== undefined ? (
          <p className="text-xs text-muted">
            {[
              selected.sourceLabel ? `Found in ${selected.sourceLabel}` : null,
              selected.page !== undefined ? `passage on page ${selected.page}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
        <div>
          <ResultBadge status={status} withNote live={live} />
        </div>
      </div>

      {diff ? (
        <QuoteDiff parts={diff} />
      ) : passage ? (
        <figure className="flex flex-col gap-2">
          <figcaption className="text-sm font-medium text-muted">
            {PASSAGE_LABEL[passage.kind] ?? "The passage Spector compared"}
          </figcaption>
          <blockquote className="max-w-[75ch] border-l-2 border-line pl-4 text-base">
            {passage.text}
          </blockquote>
        </figure>
      ) : null}

      <section aria-label="Checks" className="flex flex-col">
        <h4 className="pb-2 text-sm font-medium text-muted">Checks</h4>
        <ul className="flex flex-col border-t border-line">
          {CHECK_KINDS.map((kind) => {
            const check = selected.checks[kind];
            if (!check && stopped) return null;
            const ui = check ? OUTCOME_UI[check.outcome] : null;
            const Icon = ui?.Icon ?? CircleDashed;
            const word = ui?.word ?? (settled ? "Not finished" : "Checking");
            const provenance = kind === "treatment" ? treatmentProvenance(selected) : null;
            return (
              <li key={kind} className="flex gap-3 border-b border-line py-3">
                <Icon
                  aria-hidden
                  className={cn("mt-0.5 size-4 shrink-0", ui?.tone ?? "text-muted")}
                  strokeWidth={2.25}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                    <span className="font-medium">
                      {kind === "treatment" ? "Overruled or questioned" : CHECK_LABELS[kind]}
                    </span>
                    <span className="text-muted">{word}</span>
                  </p>
                  {check ? <p className="text-sm text-muted">{check.reason}</p> : null}
                  {kind === "treatment" && check?.treatment ? <TreatmentDetail treatment={check.treatment} /> : null}
                  {provenance ? (
                    <p className="text-xs text-muted">
                      As of {provenance.date} · Source: {provenance.source}
                    </p>
                  ) : null}
                  {kind === "treatment" && check ? (
                    <p className="text-xs text-muted">{NOT_A_CITATOR}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {stopped ? (
          <p className="pt-3 text-sm text-muted">
            {selected.checks.existence?.outcome === "out_of_coverage"
              ? "This citation is outside what Spector can check, so the other checks didn't run."
              : "The other checks need a case that exists, so they didn't run."}
          </p>
        ) : null}
      </section>
    </article>
  );
}

/**
 * A misquote, word by word, from the opinion to the document's quote. Words the quote left out or changed
 * are struck through; words the quote added are underlined and marked "+". Each also has words for screen
 * readers, and colour only repeats what the marks say.
 */
export function QuoteDiff({ parts }: { parts: DiffPart[] }) {
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-col gap-1">
        <span className="text-sm font-medium text-muted">
          How the quote differs from the opinion
        </span>
        <span className="text-xs text-muted">
          <del className="decoration-2">Struck</del>: in the opinion, not the quote.{" "}
          <ins className="underline decoration-2 underline-offset-2">+ Underlined</ins>: in the
          quote, not the opinion.
        </span>
      </figcaption>
      <blockquote className="max-w-[75ch] border-l-2 border-line pl-4 text-base">
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 ? " " : null}
            {p.op === "same" ? (
              p.text
            ) : p.op === "removed" ? (
              <del className="rounded-[4px] bg-status-problem-bg px-1 text-status-problem-fg decoration-2">
                <span className="sr-only">the opinion says: </span>
                {p.text}
              </del>
            ) : (
              <ins className="rounded-[4px] bg-status-review-bg px-1 text-status-review-fg underline decoration-2 underline-offset-2">
                <span aria-hidden>+</span>
                <span className="sr-only">the quote says: </span>
                {p.text}
              </ins>
            )}
          </span>
        ))}
      </blockquote>
    </figure>
  );
}
