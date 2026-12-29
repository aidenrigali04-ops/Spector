import { describe, expect, it, vi } from "vitest";
import type { RunEvent, RunEventInput } from "@spector/core";
import type { ConnectorLink } from "@spector/db";
import { DECLINED_TEXT_COPY, DEMO_CAP_COPY, draftName, EMPTY_DRAFT_COPY, LINK_CAP_COPY, NOT_FOUND_COPY, readConnectorCheck, startConnectorCheck, TOO_LONG_COPY, versionOf, type RunsDeps } from "./runs";

const LINK: ConnectorLink = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "demo",
  ownerId: null,
  firmId: null,
  issuedAt: new Date("2026-12-27T12:00:00Z"),
  expiresAt: new Date("2027-01-03T12:00:00Z"),
  revokedAt: null,
  lastUsedAt: null,
};
const MEMBER: ConnectorLink = { ...LINK, kind: "member", ownerId: "u1", firmId: "f1", expiresAt: null };
const DRAFT = "The court held otherwise. See Brown v. Board of Education, 347 U.S. 483 (1954). PRIVILEGED-DRAFT-MARKER";

const events = (inputs: RunEventInput[]): RunEvent[] =>
  inputs.map((e, seq) => ({ ...e, runId: "wrun_1", seq, at: "2026-12-27T12:00:01Z" }) as RunEvent);
const STARTED: RunEventInput[] = [
  { type: "run_started", task: "t", spectorModel: "auto" },
  { type: "citation_extracted", citationId: "c1", rawText: "Brown v. Board of Education, 347 U.S. 483 (1954)" },
];
const FINISHED: RunEventInput[] = [...STARTED, { type: "badge_assigned", citationId: "c1", badge: "verified" }, { type: "run_completed", durationMs: 5 }];

function fake(over: Partial<RunsDeps> = {}) {
  const owned = new Set<string>();
  let clock = 0;
  const deps: RunsDeps = {
    settings: { demoDailyRuns: 5, memberDailyRuns: 50, demoTotalDailyRuns: 20, waitSeconds: 40 },
    save: vi.fn(async () => undefined),
    reportUrl: (runId: string) => `https://spector.example/checks/${runId}/report`,
    demoCounter: () => ({ tryStart: vi.fn(async () => true) }),
    maxBytes: 1000,
    declined: vi.fn(async () => false),
    counter: () => ({ tryStart: vi.fn(async () => true) }),
    start: vi.fn(async () => ({ ok: true as const, runId: "wrun_1" })),
    cancel: vi.fn(async () => undefined),
    store: {
      addRun: vi.fn(async (linkId: string, runId: string) => void owned.add(`${linkId}:${runId}`)),
      ownsRun: vi.fn(async (linkId: string, runId: string) => owned.has(`${linkId}:${runId}`)),
    },
    runs: { status: vi.fn(async () => "completed"), events: vi.fn(async () => events(FINISHED)) },
    now: () => new Date(Date.UTC(2026, 11, 27, 12, 0, 0) + clock),
    sleep: vi.fn(async (ms: number) => void (clock += ms)),
    ...over,
  };
  return { deps, owned };
}

describe("the version a report covers", () => {
  it("is twelve hex characters of the text's hash: the same text the same version, one character changed another", () => {
    expect(versionOf(DRAFT)).toMatch(/^[0-9a-f]{12}$/);
    expect(versionOf(DRAFT)).toBe(versionOf(DRAFT));
    expect(versionOf(`${DRAFT}.`)).not.toBe(versionOf(DRAFT));
  });
  it("travels with the run, so a check read later still names it; an older run has none", async () => {
    const version = versionOf(DRAFT);
    const named: RunEventInput[] = [{ type: "run_started", task: "t", spectorModel: "auto", documentName: draftName(version) }, ...FINISHED.slice(1)];
    const { deps } = fake({ runs: { status: vi.fn(async () => "completed"), events: vi.fn(async () => events(named)) } });
    const answer = await startConnectorCheck(deps, MEMBER, DRAFT);
    expect(answer).toMatchObject({ kind: "findings", version });
    expect(deps.save).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, expect.objectContaining({ name: draftName(version) }));
    expect(await readConnectorCheck(deps, MEMBER, "wrun_1")).toMatchObject({ kind: "findings", version });
    const old = await startConnectorCheck(fake().deps, LINK, DRAFT);
    expect(old.kind === "findings" && old.version).toBeUndefined();
  });
});

describe("startConnectorCheck", () => {
  it("starts a quick check on the text and answers its findings", async () => {
    const { deps } = fake();
    const answer = await startConnectorCheck(deps, LINK, `  ${DRAFT}  `);
    expect(deps.start).toHaveBeenCalledWith({ text: DRAFT, mode: "quick", name: draftName(versionOf(DRAFT)) });
    expect(deps.store.addRun).toHaveBeenCalledWith(LINK.id, "wrun_1", expect.any(Date));
    if (answer.kind !== "findings") throw new Error("expected findings");
    expect(answer.runId).toBe("wrun_1");
    expect(answer.findings.state).toBe("finished");
    expect(answer.findings.findings[0]).toMatchObject({ status: "Verified" });
  });

  it("empty or blank text starts nothing and spends no slot", async () => {
    for (const text of ["", "   \n\t "]) {
      const tryStart = vi.fn(async () => true);
      const { deps } = fake({ counter: () => ({ tryStart }) });
      expect(await startConnectorCheck(deps, LINK, text)).toEqual({ kind: "message", text: EMPTY_DRAFT_COPY });
      expect(tryStart).not.toHaveBeenCalled();
      expect(deps.start).not.toHaveBeenCalled();
    }
  });

  it("text over the size limit starts nothing and says the limit", async () => {
    const tryStart = vi.fn(async () => true);
    const { deps } = fake({ counter: () => ({ tryStart }), maxBytes: 10 });
    expect(await startConnectorCheck(deps, LINK, DRAFT)).toEqual({ kind: "message", text: TOO_LONG_COPY });
    expect(tryStart).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("a member's text that names a client who declined AI use starts nothing and spends no slot, and a demo has no clients to ask about", async () => {
    const tryStart = vi.fn(async () => true);
    const declined = vi.fn(async () => true);
    const { deps } = fake({ counter: () => ({ tryStart }), declined });
    expect(await startConnectorCheck(deps, MEMBER, DRAFT)).toEqual({ kind: "message", text: DECLINED_TEXT_COPY });
    expect(declined).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, DRAFT);
    expect(tryStart).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
    expect((await startConnectorCheck(deps, LINK, DRAFT)).kind).toBe("findings");
    const down = fake({ declined: async () => Promise.reject(new Error("down")) });
    expect((await startConnectorCheck(down.deps, MEMBER, DRAFT)).kind).toBe("message");
    expect(down.deps.start).not.toHaveBeenCalled();
  });

  it("a link at its daily cap starts nothing", async () => {
    const { deps } = fake({ counter: () => ({ tryStart: async () => false }) });
    expect(await startConnectorCheck(deps, LINK, DRAFT)).toEqual({ kind: "message", text: LINK_CAP_COPY });
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("all demo links together have their own daily cap, below the site's, so a demo can't use up members' checks", async () => {
    const demoCounter = vi.fn(() => ({ tryStart: async () => false }));
    const { deps } = fake({ demoCounter });
    expect(await startConnectorCheck(deps, LINK, DRAFT)).toEqual({ kind: "message", text: DEMO_CAP_COPY });
    expect(demoCounter).toHaveBeenCalledWith(20);
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("a member's link is not counted against the demo cap", async () => {
    const demoCounter = vi.fn(() => ({ tryStart: async () => false }));
    const { deps } = fake({ demoCounter });
    const answer = await startConnectorCheck(deps, MEMBER, DRAFT);
    expect(answer.kind).toBe("findings");
    expect(demoCounter).not.toHaveBeenCalled();
  });

  it("a member's link has the member cap, lands in their history, and answers with the saved report", async () => {
    const counter = vi.fn(() => ({ tryStart: async () => true }));
    const { deps } = fake({ counter });
    const answer = await startConnectorCheck(deps, MEMBER, DRAFT);
    // Counted under the person, not the link: five links, or a link remade, are still one day's checks.
    expect(counter).toHaveBeenCalledWith("member:u1", 50);
    expect(deps.save).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, { runId: "wrun_1", startedAt: expect.any(Date), name: draftName(versionOf(DRAFT)) });
    if (answer.kind !== "findings") throw new Error("expected findings");
    expect(answer.reportUrl).toBe("https://spector.example/checks/wrun_1/report");
    const read = await readConnectorCheck(deps, MEMBER, "wrun_1");
    expect(read).toMatchObject({ kind: "findings", reportUrl: "https://spector.example/checks/wrun_1/report" });
  });

  it("a demo link saves nothing to a history and has no report", async () => {
    const { deps } = fake();
    const answer = await startConnectorCheck(deps, LINK, DRAFT);
    expect(deps.save).not.toHaveBeenCalled();
    if (answer.kind !== "findings") throw new Error("expected findings");
    expect(answer.reportUrl).toBeUndefined();
  });

  it("a member's check that can't be saved to their history is cancelled", async () => {
    const { deps } = fake({ save: vi.fn(async () => Promise.reject(new Error(`db down: ${DRAFT}`))) });
    const answer = await startConnectorCheck(deps, MEMBER, DRAFT);
    expect(deps.cancel).toHaveBeenCalledWith("wrun_1");
    expect(JSON.stringify(answer)).not.toContain("PRIVILEGED-DRAFT-MARKER");
    expect(answer.kind).toBe("message");
  });

  it("counts under the link, with the configured cap", async () => {
    const counter = vi.fn(() => ({ tryStart: async () => true }));
    const { deps } = fake({ counter });
    await startConnectorCheck(deps, LINK, DRAFT);
    expect(counter).toHaveBeenCalledWith(LINK.id, 5);
  });

  it("passes on the site's own refusal as a message", async () => {
    const { deps } = fake({ start: vi.fn(async () => ({ ok: false as const, status: 429 as const, message: "Today's check limit has been reached. Try again tomorrow." })) });
    expect(await startConnectorCheck(deps, LINK, DRAFT)).toEqual({ kind: "message", text: "Today's check limit has been reached. Try again tomorrow." });
    expect(deps.store.addRun).not.toHaveBeenCalled();
  });

  it("a check that outlasts the wait comes back as running, and a later read finishes the story", async () => {
    let done = false;
    const { deps } = fake({
      runs: { status: vi.fn(async () => (done ? "completed" : "running")), events: vi.fn(async () => events(done ? FINISHED : STARTED)) },
    });
    const first = await startConnectorCheck(deps, LINK, DRAFT);
    if (first.kind !== "findings") throw new Error("expected findings");
    expect(first.findings.state).toBe("running");
    expect(first.findings.findings[0]!.status).toBe("Not finished");
    // It waited the configured time and no longer.
    const waited = (deps.sleep as ReturnType<typeof vi.fn>).mock.calls.reduce((sum, [ms]) => sum + (ms as number), 0);
    expect(waited).toBeGreaterThanOrEqual(38_000);
    expect(waited).toBeLessThanOrEqual(40_000);
    done = true;
    const second = await readConnectorCheck(deps, LINK, first.runId);
    if (second.kind !== "findings") throw new Error("expected findings");
    expect(second.findings.state).toBe("finished");
    expect(second.findings.findings[0]!.status).toBe("Verified");
  });

  it("reads a draft's or a Word export's id as not found, not as a check that did not finish", async () => {
    const { deps } = fake();
    const first = await startConnectorCheck(deps, LINK, DRAFT);
    if (first.kind !== "findings") throw new Error("expected findings");
    const isCheck = vi.fn(async () => false);
    expect(await readConnectorCheck({ ...deps, isCheck }, LINK, first.runId)).toEqual({ kind: "message", text: NOT_FOUND_COPY });
    expect(isCheck).toHaveBeenCalledWith(first.runId);
    // Another link's run is not asked about at all.
    const other = vi.fn(async () => true);
    expect(await readConnectorCheck({ ...deps, isCheck: other, store: { ...deps.store, ownsRun: async () => false } }, LINK, first.runId)).toEqual({ kind: "message", text: NOT_FOUND_COPY });
    expect(other).not.toHaveBeenCalled();
    expect(await readConnectorCheck({ ...deps, isCheck: async () => true }, LINK, first.runId)).toMatchObject({ kind: "findings" });
  });

  it("a run that can't be recorded is cancelled, and the draft is in no message", async () => {
    const { deps } = fake({ store: { addRun: vi.fn(async () => Promise.reject(new Error(`insert failed for ${DRAFT}`))), ownsRun: vi.fn(async () => false) } });
    const answer = await startConnectorCheck(deps, LINK, DRAFT);
    expect(deps.cancel).toHaveBeenCalledWith("wrun_1");
    expect(answer.kind).toBe("message");
    expect(JSON.stringify(answer)).not.toContain("PRIVILEGED-DRAFT-MARKER");
  });

  it("a start that throws answers a plain message without the draft", async () => {
    const { deps } = fake({ start: vi.fn(async () => Promise.reject(new Error(`boom ${DRAFT}`))) });
    const answer = await startConnectorCheck(deps, LINK, DRAFT);
    expect(answer.kind).toBe("message");
    expect(JSON.stringify(answer)).not.toContain("PRIVILEGED-DRAFT-MARKER");
  });

  it("a run the world cancelled or failed never reads as still running", async () => {
    for (const [status, state] of [["cancelled", "stopped"], ["failed", "not_finished"]] as const) {
      const { deps } = fake({ runs: { status: vi.fn(async () => status), events: vi.fn(async () => events(STARTED)) } });
      const answer = await startConnectorCheck(deps, LINK, DRAFT);
      if (answer.kind !== "findings") throw new Error("expected findings");
      expect(answer.findings.state).toBe(state);
    }
  });
});

describe("readConnectorCheck", () => {
  it("reads only a run this link started; anything else is not found", async () => {
    const { deps } = fake();
    await startConnectorCheck(deps, LINK, DRAFT);
    expect((await readConnectorCheck(deps, LINK, "wrun_1")).kind).toBe("findings");
    expect(await readConnectorCheck(deps, { ...LINK, id: "22222222-2222-4222-8222-222222222222" }, "wrun_1")).toEqual({ kind: "message", text: NOT_FOUND_COPY });
    expect(await readConnectorCheck(deps, LINK, "wrun_other")).toEqual({ kind: "message", text: NOT_FOUND_COPY });
    expect(await readConnectorCheck(deps, LINK, "../../etc")).toEqual({ kind: "message", text: NOT_FOUND_COPY });
  });

  it("a run whose saved data is gone is not found", async () => {
    const { deps } = fake();
    await startConnectorCheck(deps, LINK, DRAFT);
    const gone = { ...deps, runs: { status: async () => null, events: async () => null } };
    expect(await readConnectorCheck(gone, LINK, "wrun_1")).toEqual({ kind: "message", text: NOT_FOUND_COPY });
  });
});
