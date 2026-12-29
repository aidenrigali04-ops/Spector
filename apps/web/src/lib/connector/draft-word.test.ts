import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import type { DraftDocumentOutput } from "@/workflows/draft-document";
import type { DraftDeps } from "./draft";

vi.mock("server-only", () => ({}));
vi.mock("workflow/api", () => ({ getRun: vi.fn(), start: vi.fn() }));
vi.mock("@/workflows/draft-document", () => ({ draftDocumentWorkflow: async () => undefined }));
vi.mock("@/lib/check-start", () => ({ checkSettings: () => ({ ok: true, settings: { SPECTOR_DAILY_RUN_CAP: 100 } }) }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null, firmDbOn: () => false }));
vi.mock("@/lib/shared-stores", () => ({ chooseAppSpendStore: () => undefined, productionLiveRefusal: async () => null, connectorRunCounter: vi.fn(), connectorDemoCounter: vi.fn(), appRunCounter: vi.fn() }));

const { DRAFT_NOT_FOUND_COPY, DRAFT_NOT_VERIFIED } = await import("./draft");
const { DRAFT_STILL_WRITING_COPY, draftDocument, draftForBrowser, draftWordFile, draftWordLink, draftWordUrl, NOTES_HEADING, wordText } = await import("./draft-word");

const LINK = { id: "l1", kind: "demo", ownerId: null, firmId: null } as ConnectorLink;
const DRAFTED = {
  status: "drafted" as const,
  title: "Demand letter: Coastline / Bellhaven",
  text: "",
  paragraphs: [
    { text: "Dear Counsel:", sources: [] },
    { text: "Coastline delivered 340 crates on [NEEDED: the date]. See [AUTHORITY NEEDED: the buyer's remedy] & more.", sources: [{ id: "S1", label: "Parties" }, { id: "S2", label: "Parties" }, { id: "S3", label: "Fact sheet" }] },
    { text: "Sincerely,\n[NEEDED: name]", sources: [] },
  ],
  gaps: ["The delivery date.", "Authority for the remedy.", "Who signs."],
  blanks: 3,
  sourcesRead: 3,
  partial: false,
};
const OUTPUT: DraftDocumentOutput = { kind: "draft", matter: "Bellhaven v. Coastline Freight", sample: true, result: DRAFTED };

function setup(over: { status?: string | null; owned?: string[]; isDraft?: boolean; output?: DraftDocumentOutput | null } = {}) {
  const ownsRun = vi.fn(async (linkId: string) => (over.owned ?? ["l1"]).includes(linkId));
  const deps = {
    runs: { store: { ownsRun }, runs: { status: vi.fn(async () => (over.status === undefined ? "completed" : over.status)) } },
    isDraft: vi.fn(async () => over.isDraft ?? true),
    output: vi.fn(async () => (over.output === undefined ? OUTPUT : over.output)),
  } as unknown as Pick<DraftDeps, "runs" | "output" | "isDraft">;
  return { deps, ownsRun };
}

const words = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]!).join("").replace(/&apos;/g, "'").replace(/&amp;/g, "&");

describe("export_word", () => {
  it("answers the address of a finished draft's file, with no secret in it, and what the file is", async () => {
    const answer = await draftWordLink(setup().deps, LINK, "wrun_d1", "https://spector.test/");
    if (answer.kind !== "word") throw new Error("expected a link");
    expect(answer.url).toBe("https://spector.test/api/connector/drafts/wrun_d1/word");
    expect(answer.url).toBe(draftWordUrl("https://spector.test", "wrun_d1"));
    const text = wordText(answer);
    expect(text).toContain(answer.url);
    expect(text).toContain(`version ${answer.version}`);
    expect(text).toContain("does not hold any change made in this conversation");
  });

  it("gives no link for a draft still being written, another link's draft, or a check's id", async () => {
    expect(await draftWordLink(setup({ status: "running" }).deps, LINK, "wrun_d1", "https://s.test")).toEqual({ kind: "message", text: DRAFT_STILL_WRITING_COPY });
    expect(await draftWordLink(setup({ owned: [] }).deps, LINK, "wrun_d1", "https://s.test")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
    expect(await draftWordLink(setup({ isDraft: false }).deps, LINK, "wrun_d1", "https://s.test")).toEqual({ kind: "message", text: DRAFT_NOT_FOUND_COPY });
  });
});

describe("a draft's Word file", () => {
  it("is read only for a browser whose links started the draft", async () => {
    const mine = setup({ owned: ["l2"] });
    expect(await draftForBrowser(mine.deps, ["l1", "l2", "l2"], "wrun_d1")).toMatchObject({ state: "done", id: "wrun_d1" });
    // Each link once (the repeat is dropped), and once more where the draft is read.
    expect(mine.ownsRun).toHaveBeenCalledTimes(3);
    // A store that can't be reached is a failure, never "not found".
    const down = setup();
    down.ownsRun.mockRejectedValueOnce(new Error("db down"));
    await expect(draftForBrowser(down.deps, ["l1"], "wrun_d1")).rejects.toThrow();
    const unread = setup();
    (unread.deps.output as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("run store down"));
    await expect(draftForBrowser(unread.deps, ["l1"], "wrun_d1")).rejects.toThrow("A draft could not be read");
    expect(await draftForBrowser(setup({ owned: ["l9"] }).deps, ["l1", "l2"], "wrun_d1")).toBeNull();
    expect(await draftForBrowser(setup().deps, [], "wrun_d1")).toBeNull();
    const bad = setup();
    expect(await draftForBrowser(bad.deps, ["l1"], "../../etc")).toBeNull();
    expect(bad.ownsRun).not.toHaveBeenCalled();
    expect(await draftForBrowser(setup({ status: "running" }).deps, ["l1"], "wrun_d1")).toBeNull();
    expect(await draftForBrowser(setup({ status: "failed" }).deps, ["l1"], "wrun_d1")).toBeNull();
  });

  it("marks a blank that holds a bracket of its own, or was never closed, and counts what it marked", async () => {
    const odd = { ...OUTPUT, result: { ...DRAFTED, blanks: 9, paragraphs: [{ text: "Sent on [NEEDED: date of the [second] notice] by courier.", sources: [] }, { text: "Signed [NEEDED: who signs", sources: [] }] } };
    const draft = (await draftForBrowser(setup({ output: odd }).deps, ["l1"], "wrun_d1"))!;
    const content = draftDocument(draft).content!;
    const marked = content.slice(0, 2).flatMap((p) => (p.content ?? []).filter((n) => n.marks).map((n) => n.text));
    expect(marked).toEqual(["[NEEDED: date of the [second] notice]", "[NEEDED: who signs"]);
    expect(JSON.stringify(content)).toContain("Left open for the lawyer (2 blanks highlighted in the text)");
  });

  it("holds the draft's paragraphs with each blank highlighted, then Spector's notes on their own page", async () => {
    const draft = (await draftForBrowser(setup().deps, ["l1"], "wrun_d1"))!;
    const content = draftDocument(draft).content!;
    expect(content.slice(0, 3).every((n) => n.type === "paragraph")).toBe(true);
    const marked = (content[1]!.content ?? []).filter((n) => n.marks?.some((m) => m.type === "highlight")).map((n) => n.text);
    expect(marked).toEqual(["[NEEDED: the date]", "[AUTHORITY NEEDED: the buyer's remedy]"]);
    // A line break inside a paragraph stays a line break.
    expect(content[2]!.content!.map((n) => n.type)).toEqual(["text", "hardBreak", "text"]);
    expect(content[3]).toEqual({ type: "pageBreak" });

    const file = await draftWordFile(draft);
    expect(file.fileName).toMatch(/^Demand letter.*\.docx$/);
    expect(file.fileName).not.toMatch(/[/:]/);
    const xml = strFromU8(unzipSync(file.bytes)["word/document.xml"]!);
    const text = words(xml);
    expect(text).toContain("Coastline delivered 340 crates on [NEEDED: the date]. See [AUTHORITY NEEDED: the buyer's remedy] & more.");
    // The writer shades a highlight in the editor's yellow.
    expect(xml.match(/w:fill="FFF475"/g)).toHaveLength(3);
    expect(text.indexOf(NOTES_HEADING)).toBeGreaterThan(text.indexOf("Sincerely,"));
    expect(text).toContain(DRAFT_NOT_VERIFIED);
    expect(text).toContain("Spector's sample matter; it is made up");
    expect(text).toContain("Left open for the lawyer (3 blanks highlighted in the text)");
    expect(text).toContain("Who signs.");
    // One label for two sources that share it.
    expect(text).toContain("Paragraph 2: Parties; Fact sheet");
  });
});
