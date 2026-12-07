"use client";

import { STATUS_UI } from "@/components/ui-classic/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui-classic/hover-card";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { usePreview } from "@/components/shell/preview-state";
import { cn } from "@/lib/cn";
import { NOT_A_CITATOR, type CitationView } from "@spector/core";
import { CircleDashed, Clock3, LoaderCircle } from "lucide-react";
import { ResultBadge } from "./result-badge";
import { citationReason, comparedPassage, resultStatus, speaksToTreatment } from "./results";

const RUN_STATE_TONE = "bg-muted text-muted-foreground";

/**
 * A citation in the document, marked with its status (icon and tint; the word is in its name and its
 * hover card). Hover or focus shows the status word, the deciding reason and the compared passage. Click
 * or Enter opens the Sources tab at this citation.
 */
/** `live`: the run is checking over an open stream (a pending chip may show the loader); still otherwise. */
export function CitationChip({ citation, settled, live = false, label }: { citation: CitationView; settled: boolean; live?: boolean; label?: string }) {
  const preview = usePreview();
  const status = resultStatus(citation, settled);
  const reason = citationReason(citation, settled);
  const passage = comparedPassage(citation);
  const ui = status.kind === "pending" || status.kind === "unfinished" ? null : STATUS_UI[status.kind];
  const Icon = ui?.Icon ?? (status.kind === "pending" ? (live ? LoaderCircle : Clock3) : CircleDashed);
  const text = label ?? citation.rawText;

  return (
    <HoverCard>
      <HoverCardTrigger asChild>
        {/* A span, not a <button>: a button can't wrap with the line it sits in. Enter and Space activate it. */}
        <span
          role="button"
          tabIndex={0}
          data-citation-chip=""
          aria-label={`${citation.rawText}: ${status.word}${status.note ? `, ${status.note.toLowerCase()}` : ""}. Open its source.`}
          onClick={() => preview.openCitation(citation.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              preview.openCitation(citation.id);
            }
          }}
          className={cn(
            // Inline in running text: the tint wraps with the line (box-decoration-clone).
            "inline cursor-pointer rounded-[4px] px-1 box-decoration-clone transition-[filter] hover:brightness-95",
            "underline decoration-current/40 decoration-1 underline-offset-4",
            FOCUS_RING,
            ui?.tone ?? RUN_STATE_TONE,
          )}
        >
          <Icon aria-hidden className="mr-1 inline size-3.5 -translate-y-px align-middle" strokeWidth={2.25} />
          {text}
        </span>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="start">
        <span className="self-start">
          <ResultBadge status={status} withNote live={live} />
        </span>
        {reason ? <p className="text-small">{reason}</p> : null}
        {passage ? (
          <blockquote className="line-clamp-4 border-l-2 border-border pl-3 text-small text-muted-foreground">
            {passage.text}
          </blockquote>
        ) : null}
        {speaksToTreatment(citation, settled) ? <p className="text-caption text-muted-foreground">{NOT_A_CITATOR}</p> : null}
        <p className="text-caption text-muted-foreground">Select to open its source.</p>
      </HoverCardContent>
    </HoverCard>
  );
}
