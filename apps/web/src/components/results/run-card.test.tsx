// @vitest-environment jsdom
import { reduceRun, RunEvent, type RunEventInput } from "@spector/core";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppFrame } from "@/components/shell/app-frame";
import { ChatColumn } from "@/components/shell/chat-column";
import { usePreviewState, type PreviewState } from "@/components/shell/preview-state";
import { RunSteps } from "@/components/shell/run-steps";
import { localTime } from "@/lib/run-timeline";
import { runPhase, type LiveState } from "@/lib/run-ui";
import { AnswerCard } from "./answer-card";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width: 1024px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

let root: Root | undefined;
let preview: PreviewState;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

const T0 = Date.UTC(2026, 11, 6, 21, 0, 0);
const log = (inputs: RunEventInput[]): RunEvent[] =>
  inputs.map((e, seq) =>
    RunEvent.parse({ ...e, runId: "r1", seq, at: new Date(T0 + seq * 1000).toISOString() }),
  );

const OPEN: LiveState = { connection: "open", ended: null };

// Four citations found and looked up: d not found, a verified, b and c still checking.
const RUNNING: RunEventInput[] = [
  { type: "run_started", task: "Check citations" },
  { type: "step_started", step: "read_document" },
  { type: "step_completed", step: "read_document", durationMs: 5 },
  { type: "step_started", step: "find_citations" },
  { type: "step_completed", step: "find_citations", durationMs: 900 },
  ...["a", "b", "c", "d"].map((id, i): RunEventInput => ({
    type: "citation_extracted",
    citationId: id,
    rawText: `Case${id.toUpperCase()} v. Other, ${i + 1} U.S. 1`,
  })),
  { type: "step_started", step: "look_up" },
  { type: "step_completed", step: "look_up", durationMs: 2000 },
  ...["a", "b", "c"].map((id): RunEventInput => ({
    type: "source_opened",
    citationId: id,
    sourceId: `s:${id}`,
    sourceLabel: id,
  })),
  {
    type: "check_completed",
    citationId: "d",
    kind: "existence",
    outcome: "fail",
    reason: "No case with this citation was found.",
  },
  { type: "badge_assigned", citationId: "d", badge: "unverified" },
  {
    type: "check_completed",
    citationId: "a",
    kind: "existence",
    outcome: "pass",
    reason: "Found.",
  },
  { type: "badge_assigned", citationId: "a", badge: "verified" },
];
const UNTIL = new Date(T0 + 10 * 60_000).toISOString();
const WAITING: RunEventInput[] = [
  ...RUNNING,
  { type: "source_waiting", until: UNTIL, citations: 2 },
];
const DONE: RunEventInput[] = [
  ...RUNNING,
  { type: "badge_assigned", citationId: "b", badge: "verified" },
  { type: "badge_assigned", citationId: "c", badge: "caution" },
  { type: "run_completed", durationMs: 43_000 },
];

function Harness({ inputs, live = OPEN }: { inputs: RunEventInput[]; live?: LiveState }) {
  const state = usePreviewState();
  useEffect(() => {
    preview = state;
  });
  const events = log(inputs);
  const view = reduceRun(events);
  return (
    <AppFrame
      preview={state}
      title="Pasted text"
      previewContent={{ steps: <RunSteps events={events} view={view} live={live} /> }}
    >
      <ChatColumn composer={<textarea aria-label="Brief to check" />} empty={false}>
        <AnswerCard view={view} events={events} phase={runPhase(view, live)} />
      </ChatColumn>
    </AppFrame>
  );
}

function mount(inputs: RunEventInput[]) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Harness inputs={inputs} />));
}

const card = () => document.querySelector<HTMLElement>('[aria-label="Check results"]')!;
const stepsButton = () =>
  [...card().querySelectorAll("button")].find((b) => b.textContent?.startsWith("Steps"))!;

describe("run card while checking", () => {
  it("says it is checking citations, never a bare count that reads as steps", () => {
    mount(RUNNING);
    expect(document.querySelector('[data-testid="bottom-line"]')!.textContent).toBe(
      "Checking citations",
    );
    expect(card().textContent).not.toMatch(/\d+ of \d+ checked/);
    expect(card().textContent).not.toContain("See the steps");
  });

  it("counts each result, problems first, then those still checking", () => {
    mount(RUNNING);
    const strip = document.querySelector('[data-testid="result-strip"]')!;
    expect(strip.textContent).toBe("4 citations1 Not found1 Verified2 checking");
    expect(
      [...strip.querySelectorAll("[data-status]")].map((s) => s.getAttribute("data-status")),
    ).toEqual(["not_found", "verified"]);
  });

  it("shows one bar segment per citation, labelled as the strip reads", () => {
    mount(RUNNING);
    const bar = card().querySelector('[role="img"]')!;
    expect(bar.getAttribute("aria-label")).toBe("4 citations: 1 Not found, 1 Verified, 2 checking");
    expect(bar.children).toHaveLength(4);
  });

  it("lists a problem as soon as it arrives", () => {
    mount(RUNNING);
    const rows = document.querySelectorAll('[data-testid="attention"] li');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Not found");
  });

  it("folds the steps inside the card, and opens the full view in the Steps tab", () => {
    mount(RUNNING);
    const button = stepsButton();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toContain("3 of 4 done");
    const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(true);
    act(() => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain("4 citations found");
    expect(panel.textContent).toContain("3 found in the sources, 1 not found");
    expect(panel.textContent).toContain("2 of 4 citations checked");
    const full = [...panel.querySelectorAll("button")].find(
      (b) => b.textContent === "Open the full view",
    )!;
    act(() => full.click());
    expect(preview.open).toBe(true);
    expect(preview.tab).toBe("steps");
    act(() => button.click());
    expect(panel.hidden).toBe(true);
  });

  it("says when it is waiting on a source, in local time, until a later event arrives", () => {
    mount(WAITING);
    const activity = document.querySelector('[data-testid="activity"]')!;
    expect(activity.textContent).toBe(
      `Waiting for a source's request limit to clear. Trying again at ${localTime(UNTIL)}. 2 citations left.`,
    );
    act(() =>
      root!.render(
        <Harness
          inputs={[...WAITING, { type: "badge_assigned", citationId: "b", badge: "verified" }]}
        />,
      ),
    );
    expect(document.querySelector('[data-testid="activity"]')?.textContent ?? "").not.toContain(
      "Waiting",
    );
  });
});

describe("run card when the check is over", () => {
  it("keeps one primary action and adds the strip, the bar and the steps with the total time", () => {
    mount(DONE);
    const primaries = document.querySelectorAll("[data-frame-content] .bg-cta");
    expect(primaries).toHaveLength(1);
    expect(primaries[0]!.textContent).toBe("Open the report");
    expect(document.querySelector('[data-testid="bottom-line"]')!.textContent).toBe(
      "2 of 4 citations verified. 2 need attention.",
    );
    expect(document.querySelector('[data-testid="result-strip"]')!.textContent).toBe(
      "4 citations1 Not found1 Needs review2 Verified",
    );
    expect(stepsButton().textContent).toContain("Finished in 43s");
  });
});

describe("Steps tab", () => {
  it("lists each citation under the checking step, opening it in the Sources tab", () => {
    mount(RUNNING);
    act(() => preview.show("steps", { user: true }));
    const panel = document.querySelector('[role="tabpanel"][data-state="active"]')!;
    const lines = panel.querySelectorAll('[aria-label="Citations"] button');
    expect(lines).toHaveLength(4);
    expect(lines[1]!.textContent).toContain("Checking");
    act(() => (lines[3] as HTMLButtonElement).click());
    expect(preview.tab).toBe("sources");
    expect(preview.selectedCitationId).toBe("d");
  });
});
