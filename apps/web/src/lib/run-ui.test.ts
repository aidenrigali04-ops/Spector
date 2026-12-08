import { CHECK_KINDS, reduceRun, RunEvent, type CheckKind, type CheckOutcome, type RunEventInput } from "@spector/core";
import { describe, expect, it } from "vitest";
import {
  checkedAt,
  formatBytes,
  isIncomplete,
  NETWORK_ERROR_COPY,
  fileProblem,
  retryUnavailableCopy,
  runAnnouncement,
  runPhase,
  runProblem,
  TOO_LARGE_COPY,
  UPLOAD_LIMIT_BYTES,
  runStatusText,
  START_FAILED_COPY,
  startErrorCopy,
  type LiveState,
} from "./run-ui";

function log(inputs: RunEventInput[]): RunEvent[] {
  return inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: new Date(Date.UTC(2026, 11, 4, 10, 0, seq)).toISOString() }));
}

const checks = (id: string, outcomes: Partial<Record<CheckKind, [CheckOutcome, string]>>): RunEventInput[] =>
  Object.entries(outcomes).map(([kind, [outcome, reason]]) => ({
    type: "check_completed",
    citationId: id,
    kind: kind as CheckKind,
    outcome,
    reason,
  }));

const allSix = (id: string, outcome: CheckOutcome, reason: string) =>
  checks(id, Object.fromEntries(CHECK_KINDS.map((k) => [k, [outcome, reason]])));

const found = (id: string, rawText: string, extra: Partial<RunEventInput> = {}): RunEventInput =>
  ({ type: "citation_extracted", citationId: id, rawText, authorityKind: "case", ...extra }) as RunEventInput;

const START: RunEventInput = { type: "run_started", task: "Check citations", spectorModel: "auto" };
const OPEN: LiveState = { connection: "open", ended: null };

/** Three citations found; c1 verified, c2 a problem, c3 still checking. */
const RUNNING = log([
  START,
  found("c1", "Brown v. Board of Education, 347 U.S. 483 (1954)", { pinCite: "495" }),
  found("c2", "Varghese v. China Southern, 925 F.3d 1339"),
  found("c3", "Smith v. Jones, 512 F.3d 100"),
  ...allSix("c1", "pass", "Passed"),
  ...checks("c1", { treatment: ["pass", "No negative treatment found (as of 2026-12-04)"] }),
  { type: "badge_assigned", citationId: "c1", badge: "verified" },
  ...checks("c2", { existence: ["fail", "No case at 925 F.3d 1339"] }),
  { type: "badge_assigned", citationId: "c2", badge: "unverified" },
]);

describe("runStatusText", () => {
  it("labels a recording 'Sample', never live, whatever its progress", () => {
    expect(runStatusText(reduceRun(RUNNING), "sample")).toBe("Sample");
    expect(runStatusText(reduceRun(log([START, { type: "run_completed", durationMs: 4000 }])), "sample")).toBe("Sample");
  });

  it("reads 'Checking · N of M citations checked' while a live run is going", () => {
    expect(runStatusText(reduceRun(RUNNING), "live", OPEN)).toBe("Checking · 2 of 3 citations checked");
  });

  it("reads 'Checking' before any citation is found", () => {
    expect(runStatusText(reduceRun(log([START])), "live", OPEN)).toBe("Checking");
    expect(runStatusText(reduceRun([]), "live", { connection: "connecting", ended: null })).toBe("Checking");
  });

  it("keeps the last known progress while reconnecting", () => {
    expect(runStatusText(reduceRun(RUNNING), "live", { connection: "error", ended: null })).toBe(
      "Reconnecting… · 2 of 3 citations checked",
    );
    expect(runStatusText(reduceRun([]), "live", { connection: "error", ended: null })).toBe("Reconnecting…");
  });

  it("only says done once the run has completed", () => {
    const done = reduceRun([...RUNNING, ...log([{ type: "run_completed", durationMs: 14200 }]).map((e) => ({ ...e, seq: 99 }))]);
    expect(runStatusText(done, "live", { connection: "closed", ended: "finished" })).toBe("Done in 14.2s");
  });

  it("marks a failed run, or one that ended without finishing, as incomplete", () => {
    const failed = reduceRun([...RUNNING, { ...log([{ type: "run_failed", error: "Something went wrong. Please try again." }])[0]!, seq: 99 }]);
    expect(runStatusText(failed, "live", { connection: "closed", ended: "finished" })).toBe("Stopped · results incomplete");
    expect(runStatusText(reduceRun(RUNNING), "live", { connection: "closed", ended: "ended" })).toBe(
      "Ended early · results incomplete",
    );
    expect(runStatusText(reduceRun(RUNNING), "live", { connection: "closed", ended: "unreachable" })).toBe(
      "Connection lost · results incomplete",
    );
  });
});

describe("isIncomplete and runProblem", () => {
  const failed = reduceRun([...RUNNING, { ...log([{ type: "run_failed", error: "Something went wrong. Please try again." }])[0]!, seq: 99 }]);

  it("a running or reconnecting run is neither finished nor a problem", () => {
    expect(isIncomplete(reduceRun(RUNNING), OPEN)).toBe(false);
    expect(runProblem(reduceRun(RUNNING), OPEN)).toBeNull();
    expect(runProblem(reduceRun(RUNNING), { connection: "error", ended: null })).toBeNull();
  });

  it("a failed run: plain message with the server's words, and a restart", () => {
    expect(isIncomplete(failed, { connection: "closed", ended: "finished" })).toBe(true);
    expect(runProblem(failed, { connection: "closed", ended: "finished" })).toEqual({
      title: "This check stopped before it finished.",
      detail: "Something went wrong. Please try again.",
      action: "restart",
    });
  });

  it("a run that ended without a final event, or can't be found, is restarted", () => {
    expect(runProblem(reduceRun(RUNNING), { connection: "closed", ended: "ended" })?.action).toBe("restart");
    expect(runStatusText(reduceRun([]), "live", { connection: "closed", ended: "missing" })).toBe(
      "This check couldn't be found",
    );
    expect(runProblem(reduceRun([]), { connection: "closed", ended: "missing" })).toMatchObject({
      title: "This check couldn't be found.",
      action: "restart",
    });
  });

  it("a lost connection reconnects instead of starting over", () => {
    expect(runProblem(reduceRun(RUNNING), { connection: "closed", ended: "unreachable" })).toMatchObject({
      title: "The connection to this check was lost.",
      action: "reconnect",
    });
  });

  it("a finished run is not incomplete", () => {
    const done = reduceRun([...RUNNING, { ...log([{ type: "run_completed", durationMs: 1 }])[0]!, seq: 99 }]);
    expect(isIncomplete(done, { connection: "closed", ended: "finished" })).toBe(false);
    expect(runProblem(done, { connection: "closed", ended: "finished" })).toBeNull();
  });
});

describe("startErrorCopy for a visitor asked to sign in", () => {
  it("401 shows the server's copy, or the sign-in copy when the body can't be read, with no Retry", () => {
    expect(startErrorCopy(401, "Sign in to run a check.")).toEqual({ kind: "error", message: "Sign in to run a check.", retry: false });
    expect(startErrorCopy(401, undefined)).toEqual({ kind: "error", message: "Sign in to run a check.", retry: false });
  });
});

describe("startErrorCopy", () => {
  it("404 means checks are off: keep the sample", () => {
    expect(startErrorCopy(404, "Not found")).toEqual({ kind: "disabled" });
  });

  it("shows the server's message as it is for 413, 422 and 429, with no retry", () => {
    expect(startErrorCopy(413, "Files up to 4 MB for now")).toEqual({ kind: "error", message: "Files up to 4 MB for now", retry: false });
    const scanned = "This PDF has no text layer. Scanned documents aren't supported yet.";
    expect(startErrorCopy(422, scanned)).toEqual({ kind: "error", message: scanned, retry: false });
    const cap = "Today's check limit has been reached. Try again tomorrow.";
    expect(startErrorCopy(429, cap)).toEqual({ kind: "error", message: cap, retry: false });
  });

  it("shows the server's 400 message, which says what to add", () => {
    expect(startErrorCopy(400, "There's no text to check. Paste a brief or choose a file.")).toMatchObject({
      message: "There's no text to check. Paste a brief or choose a file.",
      retry: false,
    });
  });

  it("anything else is a generic message with a retry", () => {
    expect(startErrorCopy(503, "Spector is not fully configured yet.")).toEqual({ kind: "error", message: START_FAILED_COPY, retry: true });
    expect(startErrorCopy(500, undefined)).toEqual({ kind: "error", message: START_FAILED_COPY, retry: true });
    expect(startErrorCopy(null, undefined)).toEqual({ kind: "error", message: NETWORK_ERROR_COPY, retry: true });
  });

  it("a 413 with no body still says the limit, with no retry: the same file can't succeed", () => {
    expect(startErrorCopy(413, undefined)).toEqual({ kind: "error", message: TOO_LARGE_COPY, retry: false });
    expect(TOO_LARGE_COPY).toBe("Files up to 4 MB for now");
  });

  it("falls back to the generic message when a shown status has no message", () => {
    expect(startErrorCopy(422, "")).toEqual({ kind: "error", message: START_FAILED_COPY, retry: true });
  });

  it("never names a provider", () => {
    expect(`${START_FAILED_COPY} ${NETWORK_ERROR_COPY}`).not.toMatch(/anthropic|claude|gemini|openai|google/i);
  });
});

describe("small helpers", () => {
  it("formatBytes", () => {
    expect(formatBytes(200)).toBe("1 KB");
    expect(formatBytes(12_400)).toBe("12 KB");
    expect(formatBytes(3.5 * 1024 * 1024)).toBe("3.5 MB");
  });

  it("checkedAt is when the run completed, else its latest event", () => {
    const events = log([START, { type: "run_completed", durationMs: 1 }]);
    expect(checkedAt(events)).toBe(events[1]!.at);
    expect(checkedAt(RUNNING)).toBe(RUNNING.at(-1)!.at);
    expect(checkedAt([])).toBeNull();
  });
});

describe("fileProblem", () => {
  it("refuses a file over the server's 4 MB limit before it is sent, in the server's words", () => {
    expect(fileProblem({ name: "big.pdf", size: UPLOAD_LIMIT_BYTES + 1, type: "application/pdf" })).toBe("Files up to 4 MB for now");
    expect(fileProblem({ name: "ok.pdf", size: UPLOAD_LIMIT_BYTES, type: "application/pdf" })).toBeNull();
  });

  it("refuses a file it can't read", () => {
    expect(fileProblem({ name: "song.mp3", size: 10, type: "audio/mpeg" })).toBe(
      "song.mp3 can't be read here. Add a PDF, Word file, text file or photo.",
    );
  });
});

describe("runPhase", () => {
  const view = reduceRun(RUNNING);
  it("names the phase the card, strip and panel show", () => {
    expect(runPhase(view, OPEN)).toBe("checking");
    expect(runPhase(view, { connection: "connecting", ended: null })).toBe("checking");
    expect(runPhase(view, { connection: "error", ended: null })).toBe("reconnecting");
    expect(runPhase(view, { connection: "closed", ended: "ended" })).toBe("incomplete");
    const done = reduceRun([...RUNNING, { ...log([{ type: "run_completed", durationMs: 1 }])[0]!, seq: 99 }]);
    expect(runPhase(done, { connection: "closed", ended: "finished" })).toBe("done");
  });
});

describe("runAnnouncement", () => {
  it("announces phases, never progress ticks", () => {
    const a = runAnnouncement(reduceRun(RUNNING), "live", OPEN);
    const b = runAnnouncement(reduceRun(RUNNING.slice(0, 5)), "live", OPEN);
    expect(a).toBe("Checking citations");
    expect(b).toBe(a);
    expect(runAnnouncement(reduceRun(RUNNING), "live", { connection: "error", ended: null })).toBe("Reconnecting…");
    const done = reduceRun([...RUNNING, { ...log([{ type: "run_completed", durationMs: 1 }])[0]!, seq: 99 }]);
    expect(runAnnouncement(done, "live", { connection: "closed", ended: "finished" })).toBe("Check finished");
  });

  it("leaves problem states to the one alert in the column", () => {
    expect(runAnnouncement(reduceRun(RUNNING), "live", { connection: "closed", ended: "ended" })).toBe("");
  });

  it("a sample announces only that it is a sample, and when it ends", () => {
    expect(runAnnouncement(reduceRun(RUNNING), "sample")).toBe("Playing a sample check");
    expect(runAnnouncement(reduceRun(RUNNING.slice(0, 5)), "sample")).toBe("Playing a sample check");
  });
});

describe("a stopped run", () => {
  const stopped = reduceRun([...RUNNING, ...log([{ type: "run_stopped" }]).map((e) => ({ ...e, seq: 99 }))]);
  const ENDED: LiveState = { connection: "closed", ended: "finished" };

  it("is over without finishing, in any connection state", () => {
    expect(stopped.status).toBe("stopped");
    expect(isIncomplete(stopped, OPEN)).toBe(true);
    expect(runPhase(stopped, OPEN)).toBe("incomplete");
    expect(runPhase(stopped, ENDED)).toBe("incomplete");
  });

  it("says plainly that the person stopped it, and offers a restart", () => {
    expect(runProblem(stopped, ENDED)).toEqual({
      title: "Stopped",
      detail: 'You stopped this check. The results so far are kept, marked "Not finished".',
      action: "restart",
    });
    expect(runProblem(stopped, OPEN)?.title).toBe("Stopped");
  });

  it("announces 'Check stopped' and reads 'Stopped' in the status", () => {
    expect(runAnnouncement(stopped, "live", ENDED)).toBe("Check stopped");
    expect(runStatusText(stopped, "live", ENDED)).toBe("Stopped · results incomplete");
  });
});

describe("retryUnavailableCopy", () => {
  it("asks for the document again, in the words that fit how it came in", () => {
    expect(retryUnavailableCopy(true)).toBe("To check it again, paste the text again.");
    expect(retryUnavailableCopy(false)).toBe("To check it again, add the file again.");
  });
});
