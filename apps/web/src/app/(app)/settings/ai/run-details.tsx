"use client";

import { Button, Dialog, DialogClose } from "@/components/ui";

/** One AI run as the log shows it: everything is already formatted on the server. */
export interface RunView {
  id: string;
  when: string;
  who: string;
  feature: string;
  model: string;
  requestedModel: string;
  effort: string;
  source: "live" | "replay" | "sample";
  recording: string | null;
  status: "succeeded" | "refused" | "failed";
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: string;
  latency: string;
  fellBack: boolean;
  attempts: { model: string; cost: string; billed: boolean | null }[];
  request: string;
  /** Prose when the answer is one piece of text; otherwise the structured answer as JSON. */
  output: { text: string; structured: boolean } | null;
  error: string | null;
}

const n = (v: number) => v.toLocaleString("en-US");

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-1.5 text-sm">
      <dt className="w-32 shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

const SOURCE_NOTE: Record<RunView["source"], string> = {
  live: "Claude answered this request.",
  replay: "A recorded reply played back at no charge. Tokens and cost are from when it was recorded.",
  sample: "A hand-written sample played back. No model ran, so nothing was used or charged.",
};

/** The whole record of one run, opened from its row. */
export function RunDetails({ run }: { run: RunView }) {
  return (
    <Dialog
      width={560}
      title={`${run.feature}, ${run.when}`}
      description={SOURCE_NOTE[run.source]}
      trigger={
        <Button size="xs" variant="ghost" aria-label={`Details of the ${run.feature.toLowerCase()} on ${run.when}`}>
          Details
        </Button>
      }
      footer={
        <DialogClose asChild>
          <Button>Close</Button>
        </DialogClose>
      }
    >
      <dl className="divide-y divide-line">
        <Row label="Asked by">{run.who}</Row>
        <Row label="Request">{run.request}</Row>
        {run.source !== "sample" ? (
          <Row label="Model">
            {run.model}
            {run.fellBack ? <span className="text-muted"> (took over from {run.requestedModel})</span> : null}
            <span className="text-muted">, {run.effort} effort</span>
          </Row>
        ) : null}
        {run.recording ? (
          <Row label="Recording">
            <code className="font-mono text-xs">{run.recording}</code>
          </Row>
        ) : null}
        <Row label="Tokens">
          {n(run.inputTokens)} in, {n(run.outputTokens)} out
          {run.thinkingTokens ? `, ${n(run.thinkingTokens)} of them thinking` : ""}
          {run.cacheReadTokens || run.cacheWriteTokens
            ? `; ${n(run.cacheReadTokens)} read from cache, ${n(run.cacheWriteTokens)} written`
            : ""}
        </Row>
        <Row label="Cost">{run.cost}</Row>
        {run.attempts.length > 1 ? (
          <Row label="Attempts">
            <ul className="flex flex-col gap-0.5">
              {run.attempts.map((a, i) => (
                <li key={i}>
                  {a.model}: {a.billed === false ? "not billed" : a.cost}
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
        <Row label="Time taken">{run.latency}</Row>
        {run.error ? <Row label="What went wrong">{run.error}</Row> : null}
      </dl>
      {run.output ? (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium text-muted">Reply</p>
          {run.output.structured ? (
            <pre className="scroll-quiet max-h-64 overflow-auto rounded-md bg-surface p-3 font-mono text-xs whitespace-pre-wrap text-ink">
              {run.output.text}
            </pre>
          ) : (
            <p className="scroll-quiet max-h-64 overflow-auto rounded-md bg-surface p-3 text-sm whitespace-pre-wrap text-ink">
              {run.output.text}
            </p>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}
