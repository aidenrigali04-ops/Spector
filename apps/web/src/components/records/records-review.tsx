"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  continueMatterReview,
  latestMatterReview,
  retryMatterReview,
  startMatterReview,
  type ReviewResult,
  type ReviewView,
} from "@/app/(paper)/(app)/matters/[id]/records/review-actions";
import { cn } from "@/lib/cn";
import { Badge, Button, Callout, FOCUS_RING, Table, TBody, TD, TH, THead, type BadgeTone } from "../ui";

type Outcome = ReviewView["pages"][number]["outcome"];
type Page = ReviewView["pages"][number];

export const OUTCOME_LABEL: Record<Outcome, { label: string; tone: BadgeTone }> = {
  // "Read", not "Analyzed": until the AI phases a review accounts for each page and draws no conclusion from it.
  analyzed: { label: "Read", tone: "ok" },
  excluded: { label: "Excluded", tone: "neutral" },
  pending: { label: "Pending", tone: "blue" },
  failed: { label: "Failed", tone: "danger" },
};

const EXCLUDED: Record<NonNullable<Page["excludedReason"]>, string> = {
  blank: "Blank page",
  unreadable: "Unreadable",
  duplicate: "Repeats another page",
};

export const REVIEW_INTRO =
  "Search answers from the few pages that match a question best. A full review reads every page of every record and accounts for each one. It doesn't draw conclusions from the pages yet.";

const pages = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

/** What a page's outcome row says beside its badge. */
export function outcomeNote(p: Page): string {
  if (p.outcome === "excluded" && p.excludedReason) {
    if (p.excludedReason === "duplicate")
      return p.canonical ? `Repeats ${p.canonical.fileName}, page ${p.canonical.pageNo}` : EXCLUDED.duplicate;
    return EXCLUDED[p.excludedReason];
  }
  if (p.outcome === "failed") return p.failure ?? "";
  return p.typed ? "Typed by a person" : "";
}

/**
 * "Review all records" on a matter's Records tab (phase D, slice 5): one outcome per page, with the counts. A run
 * reads a batch at a time, so Stop takes effect after the current batch and Resume picks up at the next page.
 */
export function RecordsReview({ matterId, readOnly, timeZone }: { matterId: string; readOnly: boolean; timeZone: string }) {
  const [view, setView] = useState<ReviewView | null | "error" | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const stop = useRef(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    void latestMatterReview(matterId).then((v) => {
      if (live.current) setView(v);
    });
    return () => {
      live.current = false;
      stop.current = true;
    };
  }, [matterId]);

  const take = useCallback((r: ReviewResult): ReviewView | null => {
    if (!live.current) return null;
    if (!r.ok) {
      setMessage(r.message);
      return null;
    }
    setMessage(null);
    setView(r.view);
    return r.view;
  }, []);

  const run = useCallback(
    async (from: ReviewView) => {
      stop.current = false;
      setRunning(true);
      let v: ReviewView | null = from;
      try {
        while (v && v.review.counts.pending > 0 && !stop.current) {
          v = take(await continueMatterReview(v.review.id));
        }
      } finally {
        if (live.current) setRunning(false);
      }
    },
    [take],
  );

  // One start at a time: a second click while the first is on its way would start a second review.
  const starting = useRef(false);
  async function begin(refreshFrom?: string) {
    if (starting.current) return;
    starting.current = true;
    setRunning(true);
    setMessage(null);
    try {
      const v = take(await startMatterReview(matterId, refreshFrom));
      if (v) await run(v);
    } finally {
      starting.current = false;
      if (live.current) setRunning(false);
    }
  }

  async function retry(id: string) {
    if (starting.current) return;
    starting.current = true;
    setRunning(true);
    try {
      const v = take(await retryMatterReview(id));
      if (v) await run(v);
    } finally {
      starting.current = false;
      if (live.current) setRunning(false);
    }
  }

  if (view === undefined) return null;
  if (view === "error") return <Callout tone="danger" title="The last review of these records couldn't be loaded." />;

  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone });
  const r = view?.review;
  const c = r?.counts;
  const accounted = c ? c.analyzed + c.excluded : 0;

  return (
    <section aria-labelledby="records-review-heading" className="flex flex-col gap-3 rounded-md border border-line px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-prose flex-col gap-1">
          <h3 id="records-review-heading" className="text-sm font-semibold text-ink">
            Review all records
          </h3>
          <p className="text-sm text-ink-2">{REVIEW_INTRO}</p>
        </div>
        {readOnly ? null : running ? (
          <Button size="sm" onClick={() => (stop.current = true)}>
            Stop
          </Button>
        ) : !r ? (
          <Button size="sm" variant="primary" onClick={() => void begin()}>
            Review all records
          </Button>
        ) : c && c.pending > 0 ? (
          <Button size="sm" variant="primary" onClick={() => void run(view!)}>
            Resume
          </Button>
        ) : r.newRecords > 0 || r.removedRecords > 0 || r.changedPages > 0 ? (
          // Before "Try failed pages again": a removed record's pages stay failed, and only a refresh gets past them.
          <Button size="sm" variant="primary" onClick={() => void begin(r.id)}>
            Refresh
          </Button>
        ) : c && c.failed > 0 ? (
          <Button size="sm" onClick={() => void retry(r.id)}>
            Try failed pages again
          </Button>
        ) : (
          <Button size="sm" onClick={() => void begin()}>
            Review again
          </Button>
        )}
      </div>

      <p role="status" aria-live="polite" className="text-sm text-ink-2" data-testid="review-status">
        {message ??
          (!r || !c
            ? ""
            : r.status === "finished"
              ? `Every page accounted for: ${pages(c.analyzed)} read, ${pages(c.excluded)} excluded. Finished ${date.format(new Date(r.finishedAt!))}.`
              : `${accounted} of ${pages(r.pagesTotal)} accounted for${running ? ", reading…" : c.pending > 0 ? ". Stopped; resume to finish." : "."}`)}
      </p>

      {r && c ? (
        <dl aria-label="Review counts" className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {(["analyzed", "excluded", "pending", "failed"] as const).map((k) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dt className="text-muted">{OUTCOME_LABEL[k].label}</dt>
              <dd className="font-medium tabular-nums text-ink" data-testid={`review-count-${k}`}>
                {c[k]}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {r && r.newRecords > 0 ? (
        <Callout tone="warn" title={`${r.newRecords === 1 ? "A record was" : `${r.newRecords} records were`} added since this review.`}>
          Its pages aren&apos;t covered. Refresh to include them; what was already read is kept.
        </Callout>
      ) : null}
      {r && r.removedRecords > 0 ? (
        <Callout tone="warn" title={`${r.removedRecords === 1 ? "A record was" : `${r.removedRecords} records were`} removed since this review.`}>
          Refresh to review the records as they are now.
        </Callout>
      ) : null}
      {r && r.changedPages > 0 ? (
        <Callout tone="warn" title={`The text of ${r.changedPages === 1 ? "a page" : `${r.changedPages} pages`} has changed since this review.`}>
          Refresh to read {r.changedPages === 1 ? "it" : "them"} as {r.changedPages === 1 ? "it is" : "they are"} now; what was already read is kept.
        </Callout>
      ) : null}
      {r && r.recordsNotReady > 0 ? (
        <p className="text-xs text-muted">
          {r.recordsNotReady === 1 ? "1 record wasn't" : `${r.recordsNotReady} records weren't`} ready when this review started, so
          {r.recordsNotReady === 1 ? " it isn't" : " they aren't"} included.
        </p>
      ) : null}

      {view && view.pages.length > 0 ? (
        <details>
          <summary className={cn("cursor-pointer text-sm text-ink-2", FOCUS_RING)}>Every page ({view.pages.length})</summary>
          <Table label="Pages in this review" className="mt-2">
            <THead>
              <tr>
                <TH>Record</TH>
                <TH align="right">Page</TH>
                <TH>Outcome</TH>
                <TH>Note</TH>
              </tr>
            </THead>
            <TBody>
              {view.pages.map((p) => (
                <tr key={p.pageId} data-testid="review-page">
                  <TD>{p.fileName}</TD>
                  <TD numeric align="right">
                    {/* Straight to the page, so an outcome can be checked against what it was decided on. */}
                    <Link href={`/matters/${matterId}/records/${p.fileId}?p=${p.pageNo}`} className={cn("font-medium text-cta-ink hover:underline", FOCUS_RING)} aria-label={`${p.fileName}, page ${p.pageNo}`}>
                      {p.pageNo}
                    </Link>
                  </TD>
                  <TD>
                    <Badge tone={OUTCOME_LABEL[p.outcome].tone}>{OUTCOME_LABEL[p.outcome].label}</Badge>
                  </TD>
                  <TD>
                    <span className="text-ink-2">{outcomeNote(p)}</span>
                  </TD>
                </tr>
              ))}
            </TBody>
          </Table>
        </details>
      ) : null}
    </section>
  );
}
