"use client";

import type { RunView } from "@spector/core";
import { CitationChip } from "./citation-chip";
import { locateCitations } from "./results";

/**
 * The Document tab: the checked text with each citation marked by its status. Pasted text is kept in this
 * page's memory only, so after a refresh (and for a file, whose text this view doesn't get) it says so
 * plainly and lists the citations as chips, so every source stays one step away.
 */
export function DocumentView({
  text,
  pasted,
  view,
  settled,
  live = false,
}: {
  text: string | null;
  pasted: boolean;
  view: RunView;
  settled: boolean;
  /** Checking over an open stream: pending chips may animate. Still while reconnecting. */
  live?: boolean;
}) {
  if (text === null) {
    return (
      <div className="flex flex-col gap-4">
        <p className="max-w-prose text-sm text-muted">
          {pasted
            ? "The pasted text isn't kept after a refresh, so it can't be shown here. Its citations are below."
            : "A file's text isn't shown here. Its citations are below."}
        </p>
        <CitationList view={view} settled={settled} live={live} />
      </div>
    );
  }

  const { segments, unplaced } = locateCitations(text, view.citations);
  return (
    <div className="flex flex-col gap-6">
      <div
        data-testid="document-text"
        className="max-w-[75ch] text-base leading-7 break-words whitespace-pre-wrap"
      >
        {segments.map((s, i) =>
          "citation" in s ? (
            <CitationChip
              key={i}
              citation={s.citation}
              settled={settled}
              live={live}
              label={s.text}
            />
          ) : (
            <span key={i}>{s.text}</span>
          ),
        )}
      </div>
      {unplaced.length > 0 ? (
        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-sm font-medium text-muted">Also found</h3>
          <CitationList view={{ ...view, citations: unplaced }} settled={settled} live={live} />
        </section>
      ) : null}
      {view.citations.length === 0 && settled ? (
        <p className="text-sm text-muted">No citations found in this text.</p>
      ) : null}
    </div>
  );
}

function CitationList({ view, settled, live }: { view: RunView; settled: boolean; live: boolean }) {
  if (view.citations.length === 0) {
    return (
      <p className="text-sm text-muted">
        {settled ? "No citations found." : "No citations found yet."}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {view.citations.map((c) => (
        <li key={c.id}>
          <CitationChip citation={c} settled={settled} live={live} />
        </li>
      ))}
    </ul>
  );
}
