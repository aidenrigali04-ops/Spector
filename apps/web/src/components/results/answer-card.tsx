"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FOCUS_RING } from "@/components/ui/scope";
import { usePreview } from "@/components/shell/preview-state";
import { cn } from "@/lib/cn";
import type { RunPhase } from "@/lib/run-ui";
import { NOT_A_CITATOR, type CitationView, type RunView } from "@spector/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { ResultBadge } from "./result-badge";
import { ATTENTION_SHOWN, attentionCitations, bottomLine, citationReason, resultStatus, shortCite } from "./results";

/**
 * The answer to a check, in the chat column, in the plan's order:
 * 1. the bottom line (the card's most prominent element);
 * 2. what needs attention: up to three problems, most serious first, each opening its citation in the
 *    Sources tab, the rest under "More";
 * 3. one primary action, "Open the report" (the Document tab, with Sources and Steps beside it);
 * 4. the citator statement, muted.
 * While the run is going it shows its progress instead, and the Steps tab is the live view.
 */
export function AnswerCard({
  view,
  phase,
  statusText,
  problem,
}: {
  view: RunView;
  phase: RunPhase;
  /** The live status while the run goes, e.g. "Checking · 6 of 14 checked" (`runStatusText`). */
  statusText: string;
  /** What went wrong and the way to retry, when the run stopped (the workspace builds it). */
  problem?: ReactNode;
}) {
  const preview = usePreview();
  const over = phase === "done" || phase === "incomplete";
  const problems = over ? attentionCitations(view) : [];

  return (
    <Card aria-label="Check results" role="region" className="gap-6 p-5">
      <div className="flex flex-col gap-2">
        <p data-testid="bottom-line" className="text-title font-medium tracking-headline">
          {over ? bottomLine(view, true) : statusText}
        </p>
        {!over ? (
          <div>
            <Button variant="link" size="sm" className="px-0" onClick={() => preview.show("steps", { user: true })}>
              See the steps
            </Button>
          </div>
        ) : null}
      </div>

      {problem}

      {problems.length > 0 ? <Attention problems={problems} onOpen={preview.openCitation} /> : null}

      {over ? (
        <div className="flex flex-col items-start gap-3">
          {view.citations.length > 0 ? <Button onClick={() => preview.show("document", { user: true })}>Open the report</Button> : null}
          <p className="max-w-prose text-caption text-muted-foreground">{NOT_A_CITATOR}</p>
        </div>
      ) : null}
    </Card>
  );
}

function Attention({ problems, onOpen }: { problems: CitationView[]; onOpen: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const listId = useId();
  const shown = expanded ? problems : problems.slice(0, ATTENTION_SHOWN);
  const hidden = problems.length - ATTENTION_SHOWN;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-small font-medium text-muted-foreground">
        What needs attention
      </h3>
      {/* Rows bleed 12px into the card's padding so their text lines up with the bottom line. */}
      <ul id={listId} data-testid="attention" className="-mx-3 flex flex-col">
        {shown.map((c) => (
          <li key={c.id}>
            <ProblemRow citation={c} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 text-muted-foreground"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((e) => !e)}
          >
            {expanded ? "Fewer" : `More (${hidden})`}
            <ChevronDown aria-hidden className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ProblemRow({ citation, onOpen }: { citation: CitationView; onOpen: (id: string) => void }) {
  const status = resultStatus(citation, true);
  return (
    <button
      type="button"
      onClick={() => onOpen(citation.id)}
      className={cn(
        "group flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-control px-3 py-3 text-left transition-colors hover:bg-accent",
        FOCUS_RING,
        "focus-visible:outline-offset-[-2px]",
      )}
    >
      {/* Badge beside the text from 640px; above it on a phone, so the reason keeps its width. */}
      <span className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:gap-3">
        <span className="shrink-0 sm:w-28">
          <ResultBadge status={status} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-small font-medium">{shortCite(citation.rawText)}</span>
          <span className="line-clamp-2 text-small text-muted-foreground">{citationReason(citation, true)}</span>
        </span>
      </span>
      <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
    </button>
  );
}
