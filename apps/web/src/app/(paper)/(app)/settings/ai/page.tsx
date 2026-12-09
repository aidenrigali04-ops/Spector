import { listWork } from "@spector/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, EmptyState, TBody, TD, TH, THead, Table, type BadgeTone } from "@/components/ui";
import { firmDbFromEnv } from "@/lib/db";
import { firmMembers } from "@/server/crm/members";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton, formatWhen } from "../settings-ui";
import { formatUsd, monthStart } from "./format";

export const metadata: Metadata = { title: "AI work log" };

/** What each model call was for, in words. A purpose not listed shows its name in words. */
const PURPOSES: Record<string, string> = {
  route: "Reading the question",
  compose: "Writing an answer",
  chat_general: "Chat",
  summarize: "Summary",
  propose_facts: "Suggesting matter facts",
  suggest_next: "Suggesting next prompts",
  support_audit: "Checking support",
  support_tiebreak: "Second look at support",
  treatment_classify: "Checking later treatment",
  unspecified: "Other",
};
const purposeLabel = (name: string) => PURPOSES[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());

const OUTCOMES: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: "Answered", tone: "ok" },
  refusal: { label: "Declined", tone: "warn" },
  truncated: { label: "Cut short", tone: "warn" },
  unparseable: { label: "Unreadable answer", tone: "danger" },
  config: { label: "Not set up", tone: "danger" },
  provider: { label: "AI unavailable", tone: "danger" },
  spend_cap: { label: "Spend cap reached", tone: "warn" },
  stopped: { label: "Stopped", tone: "neutral" },
  discarded: { label: "Discarded", tone: "neutral" },
  error: { label: "Failed", tone: "danger" },
};
const outcome = (o: string) => OUTCOMES[o] ?? { label: "Other", tone: "neutral" as BadgeTone };

/** How many calls the page lists: the latest. */
const LIMIT = 100;

export default function AiWorkLogPage() {
  return (
    <Suspense
      fallback={
        <>
          <SettingsHeader title="AI work log">Every AI call at the firm: who asked, what for and what it cost.</SettingsHeader>
          <TableSkeleton />
        </>
      }
    >
      <WorkLog />
    </Suspense>
  );
}

/**
 * The AI work log (ai_work_log), read as the signed-in person: an owner or admin sees the firm's calls, anyone
 * else their own. It names what a call was for and what it cost, never the model or its provider.
 */
async function WorkLog() {
  const [viewer, members, db] = await Promise.all([getViewer(), firmMembers(), firmDbFromEnv()]);
  if (!db) throw new Error("There is no firm database.");
  const admin = administers(viewer.role);
  const actor = { userId: viewer.id, firmId: viewer.firm.id };
  const scope = admin ? ("firm" as const) : ("mine" as const);
  const [runs, month] = await Promise.all([
    listWork(db, actor, { scope, limit: LIMIT }),
    listWork(db, actor, { scope, since: monthStart(viewer.firm.timezone).toISOString(), limit: 500 }),
  ]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const spent = month.reduce((sum, r) => sum + r.costUsd, 0);

  return (
    <>
      <SettingsHeader title="AI work log">
        {admin
          ? "Every AI call at the firm: who asked, what for and what it cost. Nobody can edit or delete an entry."
          : "Your AI calls: what for and what they cost. Nobody can edit or delete an entry."}
      </SettingsHeader>

      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:max-w-md">
        <div className="bg-card px-4 py-3">
          <dt className="text-xs text-muted">Spent this month</dt>
          <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{formatUsd(spent)}</dd>
        </div>
        <div className="bg-card px-4 py-3">
          <dt className="text-xs text-muted">Calls this month</dt>
          <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{month.length}</dd>
        </div>
      </dl>

      {runs.length === 0 ? (
        <div className="rounded-lg border border-line bg-card">
          <EmptyState title="No AI calls yet">Chats and checks show up here with their cost.</EmptyState>
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-card">
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Person</TH>
                <TH>For</TH>
                <TH>Outcome</TH>
                <TH align="right">Tokens</TH>
                <TH align="right">Time</TH>
                <TH align="right">Cost</TH>
              </tr>
            </THead>
            <TBody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <TD className="whitespace-nowrap text-ink-2">{formatWhen(r.at, viewer.firm.timezone)}</TD>
                  <TD className="whitespace-nowrap">{(r.memberId && names.get(r.memberId)) || "Former member"}</TD>
                  <TD className="whitespace-nowrap">{purposeLabel(r.purpose)}</TD>
                  <TD>
                    <Badge tone={outcome(r.outcome).tone}>{outcome(r.outcome).label}</Badge>
                  </TD>
                  <TD numeric className="text-ink-2">
                    {(r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens + r.outputTokens).toLocaleString("en-US")}
                  </TD>
                  <TD numeric className="text-ink-2">
                    {r.durationMs < 1000 ? `${r.durationMs} ms` : `${(r.durationMs / 1000).toFixed(1)} s`}
                  </TD>
                  <TD numeric>{formatUsd(r.costUsd)}</TD>
                </tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
