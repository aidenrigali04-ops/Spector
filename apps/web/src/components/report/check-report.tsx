import { ResultBadge } from "@/components/results/result-badge";
import { resultStatus } from "@/components/results/results";
import { TreatmentDetail } from "@/components/results/treatment-detail";
import { Button } from "@/components/ui";
import {
  REPORT_FIXTURE_COPY,
  REPORT_NOT_READY_COPY,
  REPORT_UNREADABLE_COPY,
  reportBottomLine,
  reportChecks,
  reportMetaLine,
  reportView,
  type ReportMeta,
} from "@/lib/report";
import { NOT_A_CITATOR, decidingReason, type RunView } from "@spector/core";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PrintButton } from "./print-button";

/**
 * The printable report, standalone (no sidebar): the document's name and what was run, the bottom line,
 * every citation in document order with its checks, and the citator statement twice (top and end).
 * The links to go back and to print are left out of print.
 */
export function CheckReport({
  view,
  meta,
  checkId,
  fixtureMode,
}: {
  view: RunView | null;
  meta: ReportMeta;
  checkId: string;
  fixtureMode: boolean;
}) {
  const running = meta.state === "running";
  // No events to read (the run's log is gone): say so instead of an empty report.
  const unreadable = !running && view === null;
  const shown = view ? reportView(view, meta.state) : null;
  const bottomLine = view ? reportBottomLine(view, meta) : "";

  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12 print:max-w-none print:px-0 print:py-0">
      <nav
        aria-label="Report actions"
        className="-mx-3 flex flex-wrap items-center gap-2 print:hidden"
      >
        <Button asChild variant="ghost" size="sm">
          <Link href={`/checks/${encodeURIComponent(checkId)}`}>
            <ArrowLeft aria-hidden />
            Back to the check
          </Link>
        </Button>
        {running || unreadable ? null : <PrintButton />}
      </nav>

      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-medium tracking-headline break-words">{meta.documentName}</h1>
        <p className="text-sm text-muted">{reportMetaLine(meta)}</p>
      </header>

      {fixtureMode ? <p className="text-sm text-muted">{REPORT_FIXTURE_COPY}</p> : null}

      {running ? (
        <p className="text-base">{REPORT_NOT_READY_COPY}</p>
      ) : unreadable || !shown ? (
        <p className="text-base">{REPORT_UNREADABLE_COPY}</p>
      ) : (
        <>
          <section aria-label="Bottom line" className="flex flex-col gap-2">
            {bottomLine ? (
              <p className="text-lg font-medium tracking-headline">{bottomLine}</p>
            ) : null}
            <p className="text-xs text-muted">{NOT_A_CITATOR}</p>
          </section>

          {shown.citations.length > 0 ? (
            <ol aria-label="Citations" className="flex flex-col divide-y divide-line">
              {shown.citations.map((c, i) => {
                const status = resultStatus(c, true);
                const reason = decidingReason(c);
                const checks = reportChecks(c);
                return (
                  <li key={c.id} className="flex flex-col gap-3 break-inside-avoid py-4 first:pt-0">
                    <div className="flex flex-col gap-2">
                      <p className="text-base font-medium break-words">
                        <span className="text-muted">{i + 1}. </span>
                        {c.rawText}
                      </p>
                      <div>
                        <ResultBadge status={status} withNote />
                      </div>
                      {reason ? <p className="text-sm text-muted">{reason}</p> : null}
                    </div>
                    {checks.length > 0 ? (
                      <ul className="flex flex-col gap-1">
                        {checks.map((check) => {
                          const treatment = check.kind === "treatment" ? c.checks.treatment?.treatment : undefined;
                          return (
                            <li key={check.kind} className="text-sm">
                              <span className="font-medium">{check.label}</span>
                              <span className="text-muted">
                                {": "}
                                {check.word}. {check.reason}
                              </span>
                              {treatment ? (
                                <div className="pt-1">
                                  <TreatmentDetail treatment={treatment} />
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          ) : null}

          <p className="text-xs text-muted">{NOT_A_CITATOR}</p>
        </>
      )}
    </main>
  );
}
