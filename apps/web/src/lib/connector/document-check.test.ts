import { describe, expect, it, vi } from "vitest";
import type { StructuredModel } from "@spector/brain";
import type { ConnectorLink } from "@spector/db";
import type { MatterContext, MatterContextDeps, MatterSource } from "./matter-context";
import type { ConnectorAnswer, RunsDeps } from "./runs";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null, firmDbOn: () => false }));
vi.mock("@/lib/shared-stores", () => ({ chooseAppSpendStore: () => undefined, productionLiveRefusal: async () => null }));
const start = vi.fn<(deps: RunsDeps, link: ConnectorLink, text: string, onStarted?: () => void) => Promise<ConnectorAnswer>>();
vi.mock("./runs", () => ({ startConnectorCheck: (...a: Parameters<typeof start>) => start(...a) }));

const { checkDocument, factModelFromEnv, factSources, factsText, pickText } = await import("./document-check");

const FINDINGS = { kind: "findings", runId: "wrun_1", findings: { state: "finished", summary: "", findings: [], notice: "", instruction: "" }, version: "3f9a1c2b7d10" } as ConnectorAnswer;
const DRAFT = "Coastline delivered 430 crates. PRIVILEGED-DRAFT-MARKER";
const CONTEXT: MatterContext = {
  sample: false,
  matter: { id: "m1", name: "Bellhaven v. Coastline Freight", number: "2026-0014", clientName: "Bellhaven", status: "open", practiceArea: null, jurisdiction: "D. Me.", summary: null },
  parties: [],
  facts: [{ label: "Crates delivered", value: "340 crates", source: "verified" }],
  documents: [{ title: "Supply agreement", detail: "document" }],
  agreements: [{ title: "Fee agreement", detail: "completed", terms: ["Fee.Retainer: $10,000"] }],
  dates: [{ on: "2026-12-31", title: "Opposition due", kind: "deadline", note: null }],
  notes: [{ on: "2026-12-27", title: "Call", text: "Coastline never answered." }],
  passages: [{ file: "Invoice.pdf", page: 3, text: "Net 30 days." }],
  gaps: [],
};
const MEMBER = { id: "l1", kind: "member", ownerId: "u1", firmId: "f1" } as ConnectorLink;
const CHOICE = { id: "m1", name: CONTEXT.matter.name, number: "2026-0014", clientName: "Bellhaven", status: "open" };

function setup(over: { list?: MatterSource["list"]; model?: StructuredModel | null; timeoutMs?: number } = {}) {
  const source: MatterSource = { list: over.list ?? (async () => [CHOICE]), read: vi.fn(async () => CONTEXT) };
  const matters: MatterContextDeps = { member: () => source, sample: () => source };
  const generate = vi.fn(async () => ({ data: { conflicts: [{ draftQuote: "delivered 430 crates", sourceId: "S2", sourceQuote: "340 crates", reason: "The count differs." }] } }));
  const model = over.model === undefined ? ({ generate } as unknown as StructuredModel) : over.model;
  const done = vi.fn(async () => undefined);
  const factModel = vi.fn(async () => (model ? { model, done } : null));
  start.mockReset();
  start.mockImplementation(async (_d, _l, _t, onStarted) => {
    onStarted?.();
    return FINDINGS;
  });
  return { deps: { runs: {} as RunsDeps, matters, factModel, factsTimeoutMs: over.timeoutMs ?? 5000 }, source, generate, factModel, done };
}

describe("check_document", () => {
  it("without a matter is the citation check alone: no matter is read and no comparison is made", async () => {
    const { deps, source, factModel } = setup();
    expect(await checkDocument(deps, MEMBER, DRAFT, undefined)).toEqual({ kind: "document", check: FINDINGS });
    expect(source.read).not.toHaveBeenCalled();
    expect(factModel).not.toHaveBeenCalled();
  });

  it("with a matter compares the draft with that matter's sources, beside the check, logged as the member", async () => {
    const { deps, source, generate, factModel, done } = setup();
    const answer = await checkDocument(deps, MEMBER, `  ${DRAFT} `, "2026-0014");
    expect(source.read).toHaveBeenCalledWith("m1", DRAFT);
    expect(factModel).toHaveBeenCalledWith({ userId: "u1", firmId: "f1" }, "m1");
    expect((generate.mock.calls[0] as unknown as [{ context: unknown }])[0].context).toEqual({ firmId: "f1", memberId: "u1", matterId: "m1", purpose: "matter_fact_check" });
    expect(done).toHaveBeenCalled();
    expect(answer).toMatchObject({
      kind: "document",
      check: FINDINGS,
      facts: { matter: "Bellhaven v. Coastline Freight", sample: false, result: { status: "checked", conflicts: [{ draftQuote: "delivered 430 crates", sourceLabel: "Fact sheet: Crates delivered", sourceQuote: "340 crates" }] } },
    });
  });

  it("a matter that is not one matter answers the pick list and starts nothing", async () => {
    const { deps, factModel } = setup({ list: async () => [CHOICE, { ...CHOICE, id: "m2", name: "Coastline insurance claim" }] });
    const answer = await checkDocument(deps, MEMBER, DRAFT, "coastline");
    expect(answer.kind).toBe("choose");
    expect(start).not.toHaveBeenCalled();
    expect(factModel).not.toHaveBeenCalled();
    if (answer.kind === "choose") expect(pickText(answer.pick)).toContain("Nothing was checked.");
  });

  it("a check that is refused makes no comparison", async () => {
    const { deps, factModel } = setup();
    start.mockImplementation(async () => ({ kind: "message", text: "This link has reached today's checks. It resets tomorrow." }));
    expect(await checkDocument(deps, MEMBER, DRAFT, "2026-0014")).toEqual({ kind: "message", text: "This link has reached today's checks. It resets tomorrow." });
    expect(factModel).not.toHaveBeenCalled();
  });

  it("a comparison that fails, has no model, or runs too long is unavailable, and the citations still come back", async () => {
    const failing = setup({ model: { generate: async () => Promise.reject(new Error(`boom ${DRAFT}`)) } as unknown as StructuredModel });
    expect(await checkDocument(failing.deps, MEMBER, DRAFT, "2026-0014")).toMatchObject({ kind: "document", check: FINDINGS, facts: { result: { status: "unavailable" } } });
    expect(await checkDocument(setup({ model: null }).deps, MEMBER, DRAFT, "2026-0014")).toMatchObject({ facts: { result: { status: "unavailable" } } });
    const slow = setup({ model: { generate: () => new Promise(() => undefined) } as unknown as StructuredModel, timeoutMs: 20 });
    expect(await checkDocument(slow.deps, MEMBER, DRAFT, "2026-0014")).toMatchObject({ facts: { result: { status: "unavailable" } } });
  });

  it("searches the record with the draft's opening pages, not its first lines alone", async () => {
    const { deps, source } = setup();
    const long = `${DRAFT} ${"fact ".repeat(2000)}`.trim();
    await checkDocument(deps, MEMBER, long, "2026-0014");
    expect(vi.mocked(source.read).mock.calls[0]![1]).toHaveLength(4000);
  });

  it("stops the comparison when the check cannot be read after it started", async () => {
    let signal: AbortSignal | undefined;
    const hanging = { generate: (req: { signal?: AbortSignal }) => ((signal = req.signal), new Promise(() => undefined)) } as unknown as StructuredModel;
    const { deps } = setup({ model: hanging });
    start.mockImplementation(async (_d, _l, _t, onStarted) => {
      onStarted?.();
      await new Promise((r) => setTimeout(r, 10));
      return { kind: "message", text: "Spector couldn't run this check right now." };
    });
    expect((await checkDocument(deps, MEMBER, DRAFT, "2026-0014")).kind).toBe("message");
    expect(signal?.aborted).toBe(true);
  });

  it("no comparison model exists in fixture mode: nothing is paid for there", async () => {
    expect(await factModelFromEnv({ SPECTOR_FIXTURE_MODE: "true", NODE_ENV: "test" })(null, "m1")).toBeNull();
  });
});

describe("the matter's sources and the comparison in words", () => {
  it("labels each source as a lawyer would name it, and leaves out document titles", () => {
    const sources = factSources(CONTEXT);
    expect(sources.map((s) => s.label)).toEqual(["Matter details", "Fact sheet: Crates delivered", "Agreement: Fee agreement", "Calendar", "Note of 2026-12-27: Call", "Invoice.pdf, page 3"]);
    expect(sources.map((s) => s.id)).toEqual(["S1", "S2", "S3", "S4", "S5", "S6"]);
    expect(JSON.stringify(sources)).not.toContain("Supply agreement");
  });
  it("shows both wordings for each conflict and never says the rest is right", () => {
    const text = factsText({ matter: "Bellhaven v. Coastline Freight", sample: false, result: { status: "checked", conflicts: [{ draftQuote: "430 crates", sourceId: "S2", sourceLabel: "Fact sheet: Crates delivered", sourceQuote: "340 crates", reason: "The count differs." }], dropped: 0, sourcesRead: 6, partial: false } });
    expect(text).toContain('1. The draft says: "430 crates"\n   The matter says (Fact sheet: Crates delivered): "340 crates"\n   What differs: The count differs.');
    expect(text).toContain("found 1 statement a source contradicts");
    expect(text).toContain("Statements with no conflict were not verified.");
  });
  it("a clean comparison is not proof, a partial one says so, and a failed one says the facts were not compared", () => {
    const clean = factsText({ matter: "M", sample: true, result: { status: "checked", conflicts: [], dropped: 0, sourcesRead: 1, partial: true } });
    expect(clean).toContain("(Spector's sample matter; it is made up)");
    expect(clean).toContain("compared the draft with 1 source from this matter and found no statement they contradict. That is not proof the facts are right");
    expect(clean).toContain("too long to read whole");
    expect(factsText({ matter: "M", sample: false, result: { status: "unavailable" } })).toContain("could not compare the draft with this matter's facts right now");
  });
});
