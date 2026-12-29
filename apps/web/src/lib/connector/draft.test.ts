import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import type { DraftDocumentInput, DraftDocumentOutput } from "@/workflows/draft-document";
import type { DraftDeps } from "./draft";
import type { MatterContext, MatterContextDeps, MatterSource } from "./matter-context";

vi.mock("server-only", () => ({}));
vi.mock("workflow/api", () => ({ getRun: vi.fn(), start: vi.fn() }));
vi.mock("@/workflows/draft-document", () => ({ draftDocumentWorkflow: async () => undefined }));
vi.mock("@/lib/check-start", () => ({ checkSettings: () => ({ ok: true, settings: { SPECTOR_DAILY_RUN_CAP: 100 } }) }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null, firmDbOn: () => false }));
vi.mock("@/lib/shared-stores", () => ({ chooseAppSpendStore: () => undefined, productionLiveRefusal: async () => null, connectorRunCounter: vi.fn(), connectorDemoCounter: vi.fn(), appRunCounter: vi.fn() }));

const { DEMO_CAP_COPY, LINK_CAP_COPY } = await import("./runs");
const { DAILY_CAP_COPY } = await import("@/lib/checks-server");
const { getRun } = await import("workflow/api");
const { DECLINED_DRAFT_COPY, draftDepsFromEnv, DRAFT_FAILED_COPY, DRAFT_NOT_FOUND_COPY, DRAFT_NOT_VERIFIED, DRAFT_UNAVAILABLE_COPY, draftText, NO_KIND_COPY, NO_MATTER_FILE_COPY, readDraft, startDraft } = await import("./draft");

const CONTEXT: MatterContext = {
  sample: false,
  matter: { id: "m1", name: "Bellhaven v. Coastline Freight", number: "2026-0014", clientName: "Bellhaven", status: "open", practiceArea: null, jurisdiction: "D. Me.", summary: null },
  parties: [],
  facts: [{ label: "Crates delivered", value: "340 crates PRIVILEGED-FILE-MARKER", source: "verified" }],
  documents: [],
  agreements: [],
  dates: [],
  notes: [],
  passages: [],
  gaps: [],
};
const CHOICE = { id: "m1", name: CONTEXT.matter.name, number: "2026-0014", clientName: "Bellhaven", status: "open" };
const MEMBER = { id: "l1", kind: "member", ownerId: "u1", firmId: "f1" } as ConnectorLink;
const DEMO = { id: "l2", kind: "demo", ownerId: null, firmId: null } as ConnectorLink;
const DRAFTED = {
  status: "drafted" as const,
  title: "Demand letter",
  text: "Dear Counsel:\n\nCoastline delivered 340 crates on [NEEDED: the date].",
  paragraphs: [
    { text: "Dear Counsel:", sources: [] },
    { text: "Coastline delivered 340 crates on [NEEDED: the date].", sources: [{ id: "S2", label: "Fact sheet: Crates delivered" }] },
  ],
  gaps: ["The delivery date."],
  blanks: 1,
  sourcesRead: 2,
  partial: false,
};
const OUTPUT: DraftDocumentOutput = { kind: "draft", matter: CONTEXT.matter.name, sample: false, result: DRAFTED };

function setup(over: { statuses?: (string | null)[]; output?: DraftDocumentOutput | null; available?: boolean; list?: MatterSource["list"]; context?: MatterContext; cap?: boolean; demoCap?: boolean; siteCap?: boolean; owns?: boolean; isDraft?: boolean; declined?: () => Promise<boolean> } = {}) {
  const source: MatterSource = { list: over.list ?? (async () => [CHOICE]), read: vi.fn(async () => over.context ?? CONTEXT) };
  const matters: MatterContextDeps = { member: () => source, sample: () => source };
  const statuses = [...(over.statuses ?? ["completed"])];
  const status = vi.fn(async () => (statuses.length > 1 ? statuses.shift()! : statuses[0]!));
  const counter = vi.fn(() => ({ tryStart: async () => over.cap ?? true }));
  const demoCounter = vi.fn(() => ({ tryStart: async () => over.demoCap ?? true }));
  const declined = vi.fn(over.declined ?? (async () => false));
  const start = vi.fn(async (input: DraftDocumentInput) => (input ? "wrun_d1" : ""));
  const addRun = vi.fn(async () => undefined);
  const cancel = vi.fn(async () => undefined);
  let now = 0;
  const deps = {
    runs: {
      settings: { demoDailyRuns: 5, memberDailyRuns: 50, demoTotalDailyRuns: 100, waitSeconds: 3 },
      declined,
      counter,
      demoCounter,
      store: { addRun, ownsRun: vi.fn(async () => over.owns ?? true) },
      cancel,
      runs: { status, events: vi.fn() },
      now: () => new Date(now),
      sleep: async (ms: number) => void (now += ms),
    },
    matters,
    available: vi.fn(async () => over.available ?? true),
    countSite: vi.fn(async () => over.siteCap ?? true),
    isDraft: vi.fn(async () => over.isDraft ?? true),
    start,
    output: vi.fn(async () => (over.output === undefined ? OUTPUT : over.output)),
  } as unknown as DraftDeps;
  return { deps, start, addRun, cancel, counter, demoCounter, declined, source, status };
}

const ASK = { matter: "Bellhaven", kind: "  Demand   letter ", instructions: "To Coastline's counsel." };

describe("startDraft", () => {
  it("opens the matter, starts the draft as the member with the matter's sources, records it, and answers the draft with its version", async () => {
    const { deps, start, addRun, counter } = setup();
    const answer = await startDraft(deps, MEMBER, ASK);
    expect(counter).toHaveBeenCalledWith("member:u1", 50);
    const input = start.mock.calls[0]![0];
    expect(input).toMatchObject({ kind: "Demand letter", instructions: "To Coastline's counsel.", matterId: "m1", matterName: CONTEXT.matter.name, sample: false, member: { userId: "u1", firmId: "f1" } });
    expect(input.sources.map((s) => s.label)).toEqual(["Matter details", "Fact sheet: Crates delivered"]);
    expect(addRun).toHaveBeenCalledWith("l1", "wrun_d1", expect.any(Date));
    expect(answer).toMatchObject({ kind: "draft", id: "wrun_d1", state: "done", matter: CONTEXT.matter.name, draft: DRAFTED });
    expect(answer.kind === "draft" && answer.state === "done" && answer.version).toMatch(/^[0-9a-f]{12}$/);
  });

  it("answers a draft still being written with its id once the wait is over", async () => {
    const { deps } = setup({ statuses: ["running"] });
    expect(await startDraft(deps, MEMBER, ASK)).toEqual({ kind: "draft", id: "wrun_d1", state: "running" });
  });

  it("starts nothing without a kind, where no draft can be written, or when the matter is not one matter", async () => {
    const none = setup();
    expect(await startDraft(none.deps, MEMBER, { ...ASK, kind: "   " })).toEqual({ kind: "message", text: NO_KIND_COPY });
    const off = setup({ available: false });
    expect(await startDraft(off.deps, MEMBER, ASK)).toEqual({ kind: "message", text: DRAFT_UNAVAILABLE_COPY });
    const two = setup({ list: async () => [CHOICE, { ...CHOICE, id: "m2", name: "Bellhaven lease renewal" }] });
    expect((await startDraft(two.deps, MEMBER, ASK)).kind).toBe("choose");
    for (const s of [none, off, two]) expect(s.start).not.toHaveBeenCalled();
  });

  it("answers that a draft which ended and could not be read is unavailable, not still being written", async () => {
    const { deps } = setup();
    vi.mocked(deps.output).mockRejectedValueOnce(new Error("gone"));
    expect(await startDraft(deps, MEMBER, ASK)).toEqual({ kind: "message", text: DRAFT_UNAVAILABLE_COPY });
  });

  it("what a member asks for that names a client who declined AI use opens no matter, starts nothing and spends no slot", async () => {
    const asked = setup({ declined: async () => true });
    expect(await startDraft(asked.deps, MEMBER, ASK)).toEqual({ kind: "message", text: DECLINED_DRAFT_COPY });
    // The kind is the member's own words too.
    expect(asked.declined).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, "Demand letter. To Coastline's counsel.");
    const down = setup({ declined: async () => Promise.reject(new Error("down")) });
    expect(await startDraft(down.deps, MEMBER, ASK)).toEqual({ kind: "message", text: DRAFT_UNAVAILABLE_COPY });
    for (const s of [asked, down]) {
      expect(s.source.read).not.toHaveBeenCalled();
      expect(s.counter).not.toHaveBeenCalled();
      expect(s.start).not.toHaveBeenCalled();
    }
    // A demo has no clients to ask about.
    const demo = setup({ declined: async () => true });
    expect((await startDraft(demo.deps, DEMO, ASK)).kind).toBe("draft");
    expect(demo.declined).not.toHaveBeenCalled();
  });

  it("does not draft from a matter with nothing on file", async () => {
    const { deps, start } = setup({ context: { ...CONTEXT, facts: [], parties: [{ name: "Coastline Freight", role: "Defendant" }], matter: { ...CONTEXT.matter, summary: "A supply dispute." } } as MatterContext });
    expect(await startDraft(deps, MEMBER, ASK)).toEqual({ kind: "message", text: NO_MATTER_FILE_COPY });
    expect(start).not.toHaveBeenCalled();
  });

  it("is under the link's daily cap, and a demo link under the demo's total", async () => {
    const capped = setup({ cap: false });
    expect(await startDraft(capped.deps, MEMBER, ASK)).toEqual({ kind: "message", text: LINK_CAP_COPY });
    const demo = setup({ demoCap: false });
    expect(await startDraft(demo.deps, DEMO, ASK)).toEqual({ kind: "message", text: DEMO_CAP_COPY });
    expect(demo.counter).toHaveBeenCalledWith("l2", 5);
    const site = setup({ siteCap: false });
    expect(await startDraft(site.deps, MEMBER, ASK)).toEqual({ kind: "message", text: DAILY_CAP_COPY });
    for (const s of [capped, demo, site]) expect(s.start).not.toHaveBeenCalled();
  });

  it("cancels a draft it could not record, and never answers with an error's own text", async () => {
    const { deps, addRun, cancel } = setup();
    addRun.mockRejectedValueOnce(new Error("PRIVILEGED-FILE-MARKER"));
    const answer = await startDraft(deps, MEMBER, ASK);
    expect(cancel).toHaveBeenCalledWith("wrun_d1");
    expect(answer).toEqual({ kind: "message", text: DRAFT_UNAVAILABLE_COPY });
  });
});

describe("readDraft", () => {
  it("reads only a draft this link started", async () => {
    expect(await readDraft(setup({ owns: false }).deps, MEMBER, "wrun_d1")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
    expect(await readDraft(setup().deps, MEMBER, "not an id!")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
    expect(await readDraft(setup({ statuses: [null] }).deps, MEMBER, "wrun_d1")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
  });

  it("reads this link's check, running or ended, as not found", async () => {
    expect(await readDraft(setup({ isDraft: false, statuses: ["running"] }).deps, MEMBER, "wrun_c1")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
    expect(await readDraft(setup({ isDraft: false, statuses: ["failed"] }).deps, MEMBER, "wrun_c1")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
  });

  it("takes only a draft's answer from a finished run", async () => {
    const deps = draftDepsFromEnv({}, {} as never, {} as never);
    vi.mocked(getRun).mockReturnValue({ returnValue: Promise.resolve({ status: "finished", citations: [] }), workflowName: Promise.resolve("workflow//src/workflows/cite-check.ts//citeCheckWorkflow") } as never);
    expect(await deps.output("wrun_c1")).toBeNull();
    expect(await deps.isDraft("wrun_c1")).toBe(false);
    vi.mocked(getRun).mockReturnValue({ returnValue: Promise.resolve(OUTPUT), workflowName: Promise.resolve("workflow//src/workflows/draft-document.ts//draftDocumentWorkflow") } as never);
    expect(await deps.output("wrun_d1")).toEqual(OUTPUT);
    expect(await deps.isDraft("wrun_d1")).toBe(true);
  });

  it("reads a check's id as not found, and a run that failed or wrote nothing as not finished", async () => {
    expect(await readDraft(setup({ output: null }).deps, MEMBER, "wrun_c1")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
    expect(await readDraft(setup({ statuses: ["failed"] }).deps, MEMBER, "wrun_d1")).toEqual({ kind: "message", text: DRAFT_FAILED_COPY });
    expect(await readDraft(setup({ output: { ...OUTPUT, result: { status: "unavailable" } } }).deps, MEMBER, "wrun_d1")).toEqual({ kind: "message", text: DRAFT_FAILED_COPY });
  });
});

describe("draftText", () => {
  it("gives the draft, where each paragraph's facts come from, what is left open, and that nothing is verified", async () => {
    const answer = await readDraft(setup().deps, MEMBER, "wrun_d1");
    if (answer.kind !== "draft" || answer.state !== "done") throw new Error("expected a draft");
    const text = draftText(answer);
    expect(text).toContain("Spector draft: Demand letter");
    expect(text).toContain(DRAFTED.text);
    expect(text).toContain("Paragraph 2: Fact sheet: Crates delivered");
    expect(text).toContain("Left open for the lawyer (1 blank marked in the text):\n1. The delivery date.");
    expect(text).toContain(DRAFT_NOT_VERIFIED);
    // Two sources with one label (two parties, say) are named once.
    const twice = { ...answer, draft: { ...answer.draft, paragraphs: [{ text: "x", sources: [{ id: "S1", label: "Parties" }, { id: "S2", label: "Parties" }, { id: "S3", label: "Matter details" }] }] } };
    expect(draftText(twice)).toContain("Paragraph 1: Parties; Matter details\n");
    expect(draftText({ kind: "draft", id: "wrun_d1", state: "running" })).toContain('get_draft with id "wrun_d1"');
  });
});
