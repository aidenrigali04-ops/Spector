import { CopySummary } from "@/components/report/copy-summary";
import { PrintButton } from "@/components/report/print-button";
import { Button, StatusBadge } from "@/components/ui";
import type { StatusKind } from "@/components/ui/status-badge";
import { DEFENSE_TITLE, defenseReportText, reportCitationsCsv, type DefenseReport, type DefenseStatus } from "@/lib/defense-report";
import { DownloadCitations } from "./download-citations";
import { NOT_A_CITATOR } from "@spector/core";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

/** Each defense status in the look of the citation status nearest it, with its own word. */
const BADGE: Record<DefenseStatus, StatusKind> = {
  Verified: "verified",
  "Needs review": "review",
  Fails: "mismatch",
  Unverified: "unchecked",
};

/**
 * The printable Defense Report of one chat answer: the question, each statement with its source, what was
 * checked, its status and any approval, the next step and the AI used. One page a lawyer can hand to a partner,
 * a client or a court. The links to go back, copy and print are left out of print.
 */
export function DefenseReportView({ report, chatId }: { report: DefenseReport; chatId: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12 print:max-w-none print:px-0 print:py-0">
      <nav aria-label="Report actions" className="-mx-3 flex flex-wrap items-center gap-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/chats/${encodeURIComponent(chatId)}`}>
            <ArrowLeft aria-hidden />
            Back to the chat
          </Link>
        </Button>
        <PrintButton />
        <CopySummary text={defenseReportText(report)} reportOn={false} />
        <DownloadCitations csv={reportCitationsCsv(report)} />
      </nav>

      <header className="flex flex-col gap-1">
        <p className="text-xs text-muted">{DEFENSE_TITLE}</p>
        <h1 className="text-lg font-medium tracking-headline break-words">{report.question || "A chat answer"}</h1>
        <p className="text-sm text-muted">
          {[report.matterName, report.askedAt ? `Asked ${report.askedAt.slice(0, 10)}` : null].filter(Boolean).join(" · ")}
        </p>
      </header>

      <ol aria-label="Statements" className="flex flex-col divide-y divide-line">
        {report.statements.map((s, i) => (
          <li key={i} className="flex flex-col gap-2 break-inside-avoid py-4 first:pt-0">
            <p className="text-xs text-muted">{s.section}</p>
            <p className={s.section === "Bottom line" ? "text-lg font-medium tracking-headline break-words" : "text-base break-words"}>
              {s.text}
            </p>
            <div>
              <StatusBadge status={BADGE[s.status]} word={s.status} />
            </div>
            <p className="text-sm text-muted">{s.reason}</p>
            {s.source ? (
              <p className="text-sm break-words">
                <span className="font-medium">Source: </span>
                {s.source.href ? (
                  <a href={s.source.href} className="underline decoration-current/40 underline-offset-4">
                    {s.source.label}
                  </a>
                ) : (
                  s.source.label
                )}
                {s.source.quote ? <span className="text-muted"> “{s.source.quote}”</span> : null}
              </p>
            ) : null}
            {s.approval ? <p className="text-sm text-muted">{s.approval}</p> : null}
          </li>
        ))}
      </ol>

      {report.nextStep ? (
        <section aria-label="Next step" className="flex flex-col gap-1">
          <p className="text-xs text-muted">Next step</p>
          <p className="text-base">{report.nextStep}</p>
        </section>
      ) : null}

      <section aria-label="AI used" className="flex flex-col gap-1">
        <p className="text-xs text-muted">AI used</p>
        {report.aiUsed.length > 0 ? (
          <ul className="text-sm">
            {report.aiUsed.map((a) => (
              <li key={a.label}>
                {`${a.label}: ${a.calls} ${a.calls === 1 ? "call" : "calls"}`}
              </li>
            ))}
          </ul>
        ) : null}
        {report.notes.map((n) => (
          <p key={n} className="text-sm text-muted">
            {n}
          </p>
        ))}
      </section>

      <p className="text-xs text-muted">{NOT_A_CITATOR}</p>
    </main>
  );
}
