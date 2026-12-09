// @vitest-environment jsdom
import { reduceRun, RunEvent, type RunEventInput } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { LiveState } from "@/lib/run-ui";
import { RunSteps } from "./run-steps";

let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

const log = (inputs: RunEventInput[]): RunEvent[] =>
  inputs.map((e, seq) =>
    RunEvent.parse({
      ...e,
      runId: "r1",
      seq,
      at: new Date(Date.UTC(2026, 11, 6, 10, 0, seq)).toISOString(),
    }),
  );

// A run whose second stage is still going.
const EVENTS = log([
  { type: "run_started", task: "Check citations", spectorModel: "auto" },
  { type: "step_started", step: "find_citations" },
  { type: "step_completed", step: "find_citations", durationMs: 100 },
  { type: "step_started", step: "look_up" },
]);

function mount(live: LiveState) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<RunSteps events={EVENTS} view={reduceRun(EVENTS)} live={live} />));
}

describe("RunSteps", () => {
  it("turns the running stage's icon while the stream is open", () => {
    mount({ connection: "open", ended: null });
    expect(document.body.textContent).toContain("Running");
    expect(document.querySelectorAll(".spector-working").length).toBe(1);
  });

  it("holds still while reconnecting, as the badges do, and says so", () => {
    mount({ connection: "error", ended: null });
    expect(document.body.textContent).toContain("Reconnecting…");
    expect(document.querySelectorAll(".spector-working")).toHaveLength(0);
  });

  it("holds still once the run has stopped, and calls the unfinished stage 'Not finished'", () => {
    mount({ connection: "closed", ended: "unreachable" });
    expect(document.querySelectorAll(".spector-working")).toHaveLength(0);
    expect(document.body.textContent).toContain("Not finished");
  });
});
