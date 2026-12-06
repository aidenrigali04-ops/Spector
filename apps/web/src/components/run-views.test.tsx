import { CHECK_KINDS, reduceRun, RunEvent, type CheckKind, type CheckOutcome, type RunEventInput } from "@spector/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LiveState } from "@/lib/run-ui";
import { runProblem } from "@/lib/run-ui";
import { DocumentCard } from "./document-card";
import { LivePanel, PANEL_TITLE_ID } from "./live-panel";
import { RunPanel } from "./run-panel";
import { RunSummary } from "./run-summary";

function log(inputs: RunEventInput[]): RunEvent[] {
  return inputs.map((e, seq) =>
    RunEvent.parse({ ...e, runId: "r1", seq, at: new Date(Date.UTC(2026, 11, 4, 10, 0, seq)).toISOString() }),
  );
}

const checks = (id: string, outcomes: Partial<Record<CheckKind, [CheckOutcome, string, object?]>>): RunEventInput[] =>
  Object.entries(outcomes).map(([kind, [outcome, reason, extra]]) => ({
    type: "check_completed",
    citationId: id,
    kind: kind as CheckKind,
    outcome,
    reason,
    ...extra,
  }));

const START: RunEventInput = { type: "run_started", task: "Check citations", spectorModel: "auto", documentName: "Pasted text" };

/** Found order: verified Brown, misquoted Safenet, a statute, then a case still being checked. */
const RUNNING = log([
  START,
  { type: "citation_extracted", citationId: "brown", rawText: "Brown v. Board of Education, 347 U.S. 483, 495 (1954)", authorityKind: "case", pinCite: "495", proposition: "Segregated schools are unconstitutional." },
  { type: "citation_extracted", citationId: "safenet", rawText: "Fed. Ins. Co. v. Safenet, 817 F. Supp. 2d 290", authorityKind: "case", quotedText: "always unequal" },
  { type: "citation_extracted", citationId: "statute", rawText: "42 U.S.C. § 1983", authorityKind: "statute" },
  { type: "citation_extracted", citationId: "smith", rawText: "Smith v. Jones, 512 F.3d 100", authorityKind: "case" },
  ...checks("brown", {
    existence: ["pass", "Found"],
    metadata: ["pass", "Match"],
    pin_cite: ["pass", "On page 495"],
    quote_fidelity: ["not_applicable", "The brief quotes nothing from this case"],
    proposition_support: ["pass", "Supported"],
    treatment: ["pass", "No negative treatment found (as of 2026-12-04)"],
  }),
  { type: "badge_assigned", citationId: "brown", badge: "verified" },
  ...checks("safenet", {
    existence: ["pass", "Found"],
    quote_fidelity: [
      "fail",
      "One word differs from the opinion",
      { quotedText: "facilities are always unequal", evidenceText: "facilities are inherently unequal" },
    ],
  }),
  { type: "badge_assigned", citationId: "safenet", badge: "unverified" },
  ...checks("statute", Object.fromEntries(CHECK_KINDS.map((k) => [k, ["out_of_coverage", "Statutes and record cites aren't checked yet"]]))),
  { type: "badge_assigned", citationId: "statute", badge: "out_of_coverage" },
]);

const at = (events: RunEvent[], input: RunEventInput): RunEvent[] => [
  ...events,
  RunEvent.parse({ ...input, runId: "r1", seq: events.length + 5, at: "2026-12-04T10:01:00.000Z" }),
];
const DONE = at(
  at(RUNNING, { type: "badge_assigned", citationId: "smith", badge: "verified" }),
  { type: "run_completed", durationMs: 14200 },
);
const FAILED = at(RUNNING, { type: "run_failed", error: "Something went wrong. Please try again." });

const OPEN: LiveState = { connection: "open", ended: null };
const FINISHED: LiveState = { connection: "closed", ended: "finished" };

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
/** Row citations in the order they render. */
const rowOrder = (markup: string) => [...markup.matchAll(/id="citation-row-([a-z]+)"/g)].map((m) => m[1]);

describe("RunPanel", () => {
  it("labels the recording 'Sample' and never 'Live'", () => {
    const out = html(<RunPanel events={RUNNING} source="sample" />);
    expect(out).toContain("Sample");
    expect(out).toContain("Recorded run, not a live check");
    expect(out).not.toMatch(/>Live</);
  });

  it("a sample that is still playing offers no Replay", () => {
    // Rendered on the server the recording hasn't played yet: nothing has arrived.
    const out = html(<RunPanel events={DONE} source="sample" onRestart={() => undefined} />);
    expect(out).not.toContain("Replay");
  });

  it("while live: 'Checking' with progress, rows in found order, the unbadged row still 'Checking'", () => {
    const out = html(<RunPanel events={RUNNING} source="live" live={OPEN} />);
    expect(out).toContain("Checking · 3 of 4 checked");
    expect(rowOrder(out)).toEqual(["brown", "safenet", "statute", "smith"]);
    expect(out).not.toContain("Done in");
    expect(out).not.toContain("Not finished");
  });

  it("when done: problems sort to the top and the first problem opens with its quote diff", () => {
    const out = html(<RunPanel events={DONE} source="live" live={FINISHED} />);
    expect(out).toContain("Done in 14.2s");
    expect(rowOrder(out)[0]).toBe("safenet");
    expect(out).toMatch(/<del[^>]*>.*always<\/del>/);
    expect(out).toMatch(/<ins[^>]*>.*inherently<\/ins>/);
  });

  it("collapsed rows show their deciding reason; verified rows show the as-of date", () => {
    const out = html(<RunPanel events={RUNNING} source="live" live={OPEN} />);
    expect(out).toContain("One word differs from the opinion");
    expect(out).toContain("Verified</span> · as of Dec 4, 2026");
  });

  it("statutes read 'Unchecked' with their reason, not in the problem color (R49)", () => {
    const out = html(<RunPanel events={RUNNING} source="live" live={OPEN} />);
    const row = out.slice(out.indexOf('id="citation-row-statute"'), out.indexOf('id="citation-row-smith"'));
    expect(row).toContain("Unchecked");
    expect(row).toContain("Statutes and record cites aren&#x27;t checked yet");
    expect(row).not.toContain("text-trust-unverified");
  });

  it("reconnecting keeps the last known rows and says so", () => {
    const out = html(<RunPanel events={RUNNING} source="live" live={{ connection: "error", ended: null }} />);
    expect(out).toContain("Reconnecting… · 3 of 4 checked");
    expect(rowOrder(out)).toHaveLength(4);
  });

  it("a failed run: plain message, Retry, partial results kept and the unfinished row says so", () => {
    const out = html(<RunPanel events={FAILED} source="live" live={FINISHED} onProblemAction={() => undefined} />);
    expect(out).toContain("Stopped · results incomplete");
    expect(out).toContain("This check stopped before it finished.");
    expect(out).toContain("Retry");
    expect(out).toContain("Not finished");
    expect(rowOrder(out)).toHaveLength(4);
  });

  it("an upload lost on refresh says how to check again instead of offering Retry", () => {
    const out = html(
      <RunPanel events={FAILED} source="live" live={FINISHED} onProblemAction={() => undefined} retryUnavailable="To check it again, add the file again." />,
    );
    expect(out).toContain("To check it again, add the file again.");
    expect(out).not.toContain("Retry");
  });

  it("shows what the document cited the authority for, and its pin cite, when a row is open", () => {
    const out = html(<RunPanel events={RUNNING} source="live" live={OPEN} focus={{ id: "brown", nonce: 1 }} />);
    expect(out).toContain("Cited for");
    expect(out).toContain("Segregated schools are unconstitutional.");
    expect(out).toContain("Pin cite");
  });

  it("never names a model provider", () => {
    const out = html(<RunPanel events={DONE} source="live" live={FINISHED} />);
    expect(out).not.toMatch(/anthropic|claude|gemini|openai/i);
  });
});

describe("RunSummary", () => {
  const noop = () => undefined;

  it("shows nothing while the run is going", () => {
    const view = reduceRun(RUNNING);
    const out = html(
      <RunSummary view={view} checkedAt={null} incomplete={false} problem={null} onOpenCitation={noop} onProblemAction={noop} />,
    );
    expect(out).toBe("");
  });

  it("a finished run: core's summary line and the problems, each a button", () => {
    const view = reduceRun(DONE);
    const out = html(
      <RunSummary view={view} checkedAt="2026-12-04T10:01:00.000Z" incomplete={false} problem={null} onOpenCitation={noop} onProblemAction={noop} />,
    );
    expect(out).toContain("3 citations: 1 mismatch, 2 verified · 1 other citation unchecked · checked Dec 4, 2026");
    expect(out).toContain("Fed. Ins. Co. v. Safenet");
    expect(out).toContain("One word differs from the opinion");
    expect(out).toContain("Open in the verification panel");
    expect(out).not.toContain("Incomplete");
  });

  it("a failed run: the message, Retry, and the partial summary marked incomplete", () => {
    const view = reduceRun(FAILED);
    const out = html(
      <RunSummary
        view={view}
        checkedAt="2026-12-04T10:01:00.000Z"
        incomplete
        problem={runProblem(view, FINISHED)}
        onOpenCitation={noop}
        onProblemAction={noop}
      />,
    );
    expect(out).toContain('role="alert"');
    expect(out).toContain("This check stopped before it finished.");
    expect(out).toContain("Retry");
    expect(out).toContain("Incomplete");
    expect(out).toContain("1 not finished");
    expect(out).not.toContain("checked Dec");
  });
});

describe("DocumentCard", () => {
  const noop = () => undefined;

  it("shows the name, size and how many citations were found", () => {
    const out = html(<DocumentCard name="brief.pdf" size="120 KB" pasted={false} view={reduceRun(RUNNING)} phase="checking" onOpen={noop} />);
    expect(out).toContain("brief.pdf");
    expect(out).toContain("120 KB");
    expect(out).toContain("4 citations found");
    expect(out).toContain("1 checking");
  });

  it("before anything is found it says it is looking; a stopped run's unfinished rows read 'not finished'", () => {
    expect(html(<DocumentCard name="Pasted text" size="2 KB" pasted view={reduceRun(log([START]))} phase="checking" onOpen={noop} />)).toContain(
      "Finding citations…",
    );
    expect(html(<DocumentCard name="Pasted text" size="2 KB" pasted view={reduceRun(FAILED)} phase="incomplete" onOpen={noop} />)).toContain(
      "1 not finished",
    );
  });
});

describe("fix round 1", () => {
  const noop = () => undefined;

  it("never says 'Not covered' or 'Not checked' anywhere in a run (R49)", () => {
    for (const out of [
      html(<RunPanel events={DONE} source="live" live={FINISHED} />),
      html(<RunPanel events={FAILED} source="live" live={FINISHED} focus={{ id: "smith", nonce: 1 }} />),
      html(<DocumentCard name="b" size="1 KB" pasted view={reduceRun(DONE)} phase="done" onOpen={noop} />),
      html(
        <RunSummary view={reduceRun(DONE)} checkedAt="2026-12-04T10:01:00.000Z" incomplete={false} problem={null} onOpenCitation={noop} onProblemAction={noop} />,
      ),
    ]) {
      expect(out).not.toMatch(/not covered|not checked/i);
    }
  });

  it("an unfinished row's checks read 'Not finished', not 'Checking…', once the run stopped", () => {
    const out = html(<RunPanel events={FAILED} source="live" live={FINISHED} focus={{ id: "smith", nonce: 1 }} />);
    const row = out.slice(out.indexOf('id="citation-row-smith"'));
    expect(row).toContain("Not finished");
    expect(row).not.toContain("Checking…");
  });

  it("the polite live region announces the phase, not the progress count", () => {
    const region = (markup: string) => /aria-live="polite">([^<]*)</.exec(markup)?.[1];
    const early = html(<RunPanel events={RUNNING.slice(0, 3)} source="live" live={OPEN} />);
    const later = html(<RunPanel events={RUNNING} source="live" live={OPEN} />);
    expect(region(early)).toBe("Checking citations");
    expect(region(later)).toBe("Checking citations");
    // A failed run leaves the announcement to the column's alert, and the panel's banner isn't a live region.
    const failed = html(<RunPanel events={FAILED} source="live" live={FINISHED} onProblemAction={noop} />);
    expect(region(failed)).toBe("");
    expect(failed).not.toMatch(/role="(status|alert)"/);
  });

  it("while reconnecting, nothing shimmers as if the run were healthy", () => {
    const card = html(<DocumentCard name="b" size="1 KB" pasted view={reduceRun(RUNNING)} phase="reconnecting" onOpen={noop} />);
    expect(card).not.toContain("thinking-shimmer");
    expect(card).toContain("Reconnecting…");
    const empty = html(<DocumentCard name="b" size="1 KB" pasted view={reduceRun(log([START]))} phase="reconnecting" onOpen={noop} />);
    expect(empty).not.toContain("thinking-shimmer");
    const panel = html(<RunPanel events={log([START])} source="live" live={{ connection: "error", ended: null }} />);
    expect(panel).not.toContain("thinking-shimmer");
  });

  it("an incomplete run whose stream just ended prints its counts, 'not finished', and no checked date", () => {
    const view = reduceRun(RUNNING);
    const out = html(
      <RunSummary
        view={view}
        checkedAt="2026-12-04T10:01:00.000Z"
        incomplete
        problem={runProblem(view, { connection: "closed", ended: "ended" })}
        onOpenCitation={noop}
        onProblemAction={noop}
      />,
    );
    expect(out).toContain("1 not finished");
    expect(out).not.toContain("checked Dec");
  });

  it("aria-controls only points at a panel that exists", () => {
    const out = html(<RunPanel events={DONE} source="live" live={FINISHED} />);
    for (const [, id] of out.matchAll(/aria-controls="([^"]+)"/g)) expect(out).toContain(`id="${id}"`);
    expect(out).toContain('aria-expanded="false"');
  });

  it("the panel heading can take focus, so starting a check never leaves focus on <body>", () => {
    const out = html(
      <LivePanel open title="Pasted text" onClose={noop} width={0} onWidthChange={noop}>
        <p>x</p>
      </LivePanel>,
    );
    expect(out).toMatch(new RegExp(`<h2 id="${PANEL_TITLE_ID}" tabindex="-1"`));
    const card = html(<DocumentCard name="b" size="1 KB" pasted view={reduceRun(RUNNING)} phase="checking" onOpen={noop} />);
    expect(card).toMatch(/<article id="document-card" tabindex="-1"/);
  });
});
