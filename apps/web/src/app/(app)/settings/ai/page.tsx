import { modelName } from "@specter/brain";
import type { Json } from "@specter/db";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge, Callout, EmptyState, TBody, TD, TH, THead, Table, type BadgeTone } from "@/components/ui";
import { aiMode } from "@/server/ai";
import { createSupabase } from "@/server/supabase";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton, formatWhen } from "../settings-ui";
import { formatUsd, monthStart } from "./format";
import { RunDetails, type RunView } from "./run-details";
import { TestCall } from "./test-call";

export const metadata: Metadata = { title: "AI work log" };

/** Plain names for features in the log. A feature not listed shows its name in words. */
const FEATURES: Record<string, string> = { test_call: "Test call" };
const featureLabel = (name: string) => FEATURES[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());

/** A run's answer as the details show it: the text itself when it is a single piece of text. */
function outputView(output: Json | null): RunView["output"] {
  if (output === null) return null;
  if (typeof output === "string") return { text: output, structured: false };
  if (typeof output === "object" && !Array.isArray(output)) {
    const values = Object.values(output);
    if (values.length === 1 && typeof values[0] === "string") return { text: values[0], structured: false };
  }
  return { text: JSON.stringify(output, null, 2), structured: true };
}

const SOURCE: Record<RunView["source"], { label: string; tone: BadgeTone }> = {
  live: { label: "Live", tone: "blue" },
  replay: { label: "Replay", tone: "neutral" },
  sample: { label: "Sample", tone: "warn" },
};

const STATUS: Record<RunView["status"], { label: string; tone: BadgeTone }> = {
  succeeded: { label: "Answered", tone: "ok" },
  refused: { label: "Declined", tone: "warn" },
  failed: { label: "Failed", tone: "danger" },
};

export default function AiWorkLogPage() {
  return (
    <Suspense
      fallback={
        <>
          <SettingsHeader title="AI work log">Every AI run at the firm: who asked, which model answered and what it cost.</SettingsHeader>
          <TableSkeleton />
        </>
      }
    >
      <WorkLog />
    </Suspense>
  );
}

async function WorkLog() {
  const viewer = await getViewer();
  const admin = administers(viewer.role);
  const supabase = await createSupabase();
  const [runs, month] = await Promise.all([
    supabase
      .from("ai_runs")
      .select(
        "id, created_at, user_label, feature, source, recording, status, requested_model, model, effort, input_tokens, output_tokens, thinking_tokens, cache_read_tokens, cache_write_tokens, cost_usd, latency_ms, fell_back, attempts, request, output, error",
      )
      .eq("workspace_id", viewer.firm.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("ai_runs")
      .select("cost_usd")
      .eq("workspace_id", viewer.firm.id)
      .eq("source", "live")
      .gte("created_at", monthStart(viewer.firm.timezone).toISOString()),
  ]);
  if (runs.error) throw runs.error;
  if (month.error) throw month.error;

  const mode = aiMode();
  const spent = month.data.reduce((sum, r) => sum + Number(r.cost_usd), 0);
  const views: RunView[] = runs.data.map((r) => ({
    id: r.id,
    when: formatWhen(r.created_at, viewer.firm.timezone),
    who: r.user_label,
    feature: featureLabel(r.feature),
    model: modelName(r.model),
    requestedModel: modelName(r.requested_model),
    effort: r.effort,
    source: r.source,
    recording: r.recording,
    status: r.status,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    thinkingTokens: r.thinking_tokens,
    cacheReadTokens: r.cache_read_tokens,
    cacheWriteTokens: r.cache_write_tokens,
    cost: formatUsd(Number(r.cost_usd)),
    latency: r.latency_ms < 1000 ? `${r.latency_ms} ms` : `${(r.latency_ms / 1000).toFixed(1)} s`,
    fellBack: r.fell_back,
    attempts: (Array.isArray(r.attempts) ? r.attempts : []).map((a) => {
      const att = a as { model?: string; costUsd?: number | null; billed?: boolean | null };
      return {
        model: modelName(att.model ?? "unknown"),
        cost: att.costUsd == null ? "Unknown" : formatUsd(att.costUsd),
        billed: att.billed ?? null,
      };
    }),
    request: r.request,
    output: outputView(r.output),
    error: r.error,
  }));

  return (
    <>
      <SettingsHeader title="AI work log" action={admin ? <TestCall /> : undefined}>
        {admin
          ? "Every AI run at the firm: who asked, which model answered and what it cost. Nobody can edit or delete a run."
          : "Your AI runs: which model answered and what it cost. Nobody can edit or delete a run."}
      </SettingsHeader>

      {admin && mode.mode === "replay" ? (
        <Callout tone="info" title="Replaying, not calling Claude" className="mb-5">
          {mode.why}, so runs play back recorded replies and nothing is charged. To call Claude, sign in with{" "}
          <code className="font-mono text-[0.95em]">ant auth login</code> or set{" "}
          <code className="font-mono text-[0.95em]">ANTHROPIC_API_KEY</code>, then restart Specter.
        </Callout>
      ) : null}

      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:max-w-md">
        <div className="bg-card px-4 py-3">
          <dt className="text-xs text-muted">Spent this month</dt>
          <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{formatUsd(spent)}</dd>
        </div>
        <div className="bg-card px-4 py-3">
          <dt className="text-xs text-muted">Live runs this month</dt>
          <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{month.data.length}</dd>
        </div>
      </dl>

      {views.length === 0 ? (
        <div className="rounded-lg border border-line bg-card">
          <EmptyState title="No AI runs yet">
            {admin ? "Run a test call to check that Specter can reach the AI. It shows up here with its cost." : "Your AI runs show up here."}
          </EmptyState>
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-card">
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Person</TH>
                <TH>Feature</TH>
                <TH>Model</TH>
                <TH>Source</TH>
                <TH>Outcome</TH>
                <TH align="right">Tokens</TH>
                <TH align="right">Cost</TH>
                <TH>
                  <span className="sr-only">Details</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {views.map((r) => (
                <tr key={r.id}>
                  <TD className="whitespace-nowrap text-ink-2">{r.when}</TD>
                  <TD className="whitespace-nowrap">{r.who}</TD>
                  <TD className="whitespace-nowrap">{r.feature}</TD>
                  <TD className="whitespace-nowrap text-ink-2">{r.source === "sample" ? "None (sample)" : r.model}</TD>
                  <TD>
                    <Badge tone={SOURCE[r.source].tone}>{SOURCE[r.source].label}</Badge>
                  </TD>
                  <TD>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  </TD>
                  <TD numeric className="text-ink-2">
                    {(r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens + r.outputTokens).toLocaleString("en-US")}
                  </TD>
                  <TD numeric>{r.cost}</TD>
                  <TD align="right">
                    <RunDetails run={r} />
                  </TD>
                </tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </>
  );
}
