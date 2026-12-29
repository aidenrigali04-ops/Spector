import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import type { CheckedWordInput, CheckedWordOutput } from "@/workflows/checked-word";

vi.mock("server-only", () => ({}));
vi.mock("workflow/api", () => ({ getRun: vi.fn(), start: vi.fn() }));
vi.mock("@/workflows/checked-word", () => ({ checkedWordWorkflow: async () => undefined }));
vi.mock("@/workflows/draft-document", () => ({ draftDocumentWorkflow: async () => undefined }));
vi.mock("@/lib/check-retention", () => ({ workflowRunData: { removeData: vi.fn() } }));
vi.mock("@/lib/check-start", () => ({ checkSettings: () => ({ ok: true, settings: { SPECTOR_DAILY_RUN_CAP: 100 } }) }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null, firmDbOn: () => false }));
vi.mock("@/lib/shared-stores", () => ({ chooseAppSpendStore: () => undefined, productionLiveRefusal: async () => null, connectorRunCounter: vi.fn(), connectorDemoCounter: vi.fn(), appRunCounter: vi.fn() }));
const check = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("./runs", async (original) => ({ ...(await original<typeof import("./runs")>()), readConnectorCheck: async () => check.answer }));

const { LINK_CAP_COPY, TOO_LONG_COPY, versionOf } = await import("./runs");
const { CHECK_NOTES_HEADING, CHECK_RUNNING_COPY, CHECK_UNFINISHED_COPY, checkedDocument, checkedWordFile, checkedWordForBrowser, checkedWordText, difference, exportWord, NO_TEXT_COPY, placeChanges, WORD_UNAVAILABLE_COPY, wrongVersionCopy } = await import("./checked-word");
const { DRAFT_NOT_FOUND_COPY } = await import("./draft");

const MEMBER = { id: "l1", kind: "member", ownerId: "u1", firmId: "f1" } as ConnectorLink;
const DEMO = { id: "l2", kind: "demo", ownerId: null, firmId: null } as ConnectorLink;
const TEXT = [
  "Notice is enough when it tells the seller what is wrong. The court held that \"notice need only inform the seller of the defect\" and no more. Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881, 884 (1st Cir. 2008).",
  "The same rule bars a late claim: \"a buyer who waits\nforfeits the remedy.\" Varghese v. China Southern, 925 F.3d 1339 (11th Cir. 2019).",
].join("\n\n");
const HARLOW = { citation: "Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881", replace: "notice need only inform the seller of the defect", replaceWith: "notice need only apprise the seller of the claimed defect" };
const FINDINGS = {
  state: "finished",
  summary: "2 citations checked. 1 needs a fix.",
  notice: "Spector is not a citator.",
  instruction: "",
  findings: [
    { citation: HARLOW.citation, status: "Misquoted", reason: "The quote differs from the source.", checks: [], fix: { kind: "quote", replace: HARLOW.replace, replaceWith: HARLOW.replaceWith } },
    { citation: "Varghese v. China Southern, 925 F.3d 1339", status: "Not found", reason: "No such case was found.", checks: [] },
    { citation: "Smith v. Jones", status: "Verified", reason: null, checks: [] },
  ],
};

function setup(over: { cap?: boolean; statuses?: (string | null)[]; owned?: string[]; isExport?: boolean; output?: CheckedWordOutput | null; addRun?: boolean; maxBytes?: number } = {}) {
  let now = Date.parse("2026-12-28T12:00:00Z");
  const statuses = [...(over.statuses ?? ["completed"])];
  const start = vi.fn(async (input: CheckedWordInput) => (input ? "wrun_w1" : ""));
  const counter = vi.fn(() => ({ tryStart: async () => over.cap ?? true }));
  const addRun = vi.fn(async () => (over.addRun === false ? Promise.reject(new Error("db")) : undefined));
  const cancel = vi.fn(async () => undefined);
  const remove = vi.fn(async () => undefined);
  const ownsRun = vi.fn(async (linkId: string) => (over.owned ?? ["l1"]).includes(linkId));
  const draftRuns = { store: { ownsRun: vi.fn(async () => false) }, runs: { status: vi.fn(async () => null) } };
  const deps = {
    runs: {
      settings: { demoDailyRuns: 5, memberDailyRuns: 50, demoTotalDailyRuns: 100, waitSeconds: 3 },
      counter,
      store: { addRun, ownsRun },
      cancel,
      runs: { status: vi.fn(async () => (statuses.length > 1 ? statuses.shift()! : statuses[0]!)), events: vi.fn() },
      now: () => new Date(now),
      sleep: async (ms: number) => void (now += ms),
      reportUrl: () => "",
      maxBytes: over.maxBytes ?? 1_000_000,
    },
    isExport: vi.fn(async () => over.isExport ?? true),
    start,
    remove,
    output: vi.fn(async () => (over.output === undefined ? null : over.output)),
    drafts: { runs: draftRuns, isDraft: vi.fn(async () => false), output: vi.fn(async () => null) },
  } as unknown as Parameters<typeof exportWord>[0];
  return { deps, start, counter, addRun, cancel, remove, ownsRun };
}
const found = (over: Record<string, unknown> = {}) => ({ kind: "findings", runId: "wrun_c1", findings: FINDINGS, version: versionOf(TEXT), ...over });
const OUTPUT = (input: CheckedWordInput): CheckedWordOutput => ({ kind: "checked-word", ...input });

describe("placing a check's corrections", () => {
  it("strikes only the words that differ, where the quote stands once", () => {
    const laid = placeChanges(TEXT, [HARLOW]);
    expect(laid.placed).toBe(1);
    expect(laid.unplaced).toEqual([]);
    expect(laid.paragraphs[0]!.filter((s) => s.change)).toEqual([
      { text: "inform", change: "deletion" },
      { text: "apprise", change: "insertion" },
      { text: " claimed", change: "insertion" },
    ]);
    // What stays and what goes is the paragraph as it was, to the letter.
    expect(laid.paragraphs[0]!.filter((s) => s.change !== "insertion").map((s) => s.text).join("")).toBe(TEXT.split("\n\n")[0]);
    expect(laid.paragraphs[1]).toEqual([{ text: TEXT.split("\n\n")[1] }]);
  });

  it("finds a quote across a line's end, and never guesses at one found twice, nowhere, or already right", () => {
    const wrapped = placeChanges(TEXT, [{ citation: "V", replace: "a buyer who waits forfeits the remedy.", replaceWith: "a buyer who delays forfeits the remedy." }]);
    expect(wrapped.paragraphs[1]!.filter((s) => s.change)).toEqual([{ text: "waits", change: "deletion" }, { text: "delays", change: "insertion" }]);
    const twice = { citation: "X", replace: "the seller", replaceWith: "the vendor" };
    const nowhere = { citation: "Y", replace: "words that are not there", replaceWith: "other words" };
    const none = placeChanges(TEXT, [twice, nowhere, { citation: "E", replace: "  ", replaceWith: "x" }]);
    expect(none.placed).toBe(0);
    expect(none.unplaced).toHaveLength(3);
    // A quote already as the source has it, white space aside, is no correction and nothing to do by hand.
    const same = placeChanges(TEXT, [{ citation: "Z", replace: "no more", replaceWith: "no more" }, { citation: "W", replace: "a buyer who waits forfeits", replaceWith: "a buyer  who waits\nforfeits" }]);
    expect([same.placed, same.unplaced.length]).toEqual([0, 0]);
    expect(none.paragraphs.map((p) => p.map((s) => s.text).join(""))).toEqual(TEXT.split("\n\n"));
    // A quote with a pattern's own characters is read as text.
    expect(placeChanges("Pay $5 (five) [sic].", [{ citation: "P", replace: "$5 (five) [sic]", replaceWith: "$6 (six) [sic]" }]).placed).toBe(1);
  });

  it("keeps a tracked change to one line: the source's line ends are dropped, and a change across the text's own is left for the lawyer", () => {
    const laid = placeChanges(TEXT, [{ ...HARLOW, replaceWith: "notice need only apprise\nthe seller of the\n claimed defect" }]);
    expect(laid.paragraphs[0]!.filter((s) => s.change === "insertion").map((s) => s.text)).toEqual(["apprise", " claimed"]);
    // Words changed on both sides of the text's own line end: two changes, and the line end stays as it was.
    const across = placeChanges(TEXT, [{ citation: "V", replace: "a buyer who waits forfeits the remedy.", replaceWith: "a buyer who sleeps loses the remedy." }]);
    expect(across.placed).toBe(1);
    expect(across.paragraphs[1]!.filter((s) => s.change)).toEqual([{ text: "waits", change: "deletion" }, { text: "sleeps", change: "insertion" }, { text: "forfeits", change: "deletion" }, { text: "loses", change: "insertion" }]);
    expect(across.paragraphs[1]!.some((s) => s.change && /\n/.test(s.text))).toBe(false);
    expect(across.paragraphs[1]!.filter((s) => s.change !== "insertion").map((s) => s.text).join("")).toBe(TEXT.split("\n\n")[1]);
  });

  it("marks each word that differs and no more, and two changed words side by side as one change", () => {
    const text = 'The Court held that "separate educational facilities are inherently unfair." Brown, 347 U.S. at 495.';
    const laid = placeChanges(text, [{ citation: "Brown", replace: "separate educational facilities are inherently unfair.", replaceWith: "Separate educational facilities are inherently unequal." }]);
    expect(laid.paragraphs[0]!.filter((s) => s.change)).toEqual([
      { text: "separate", change: "deletion" },
      { text: "Separate", change: "insertion" },
      { text: "unfair.", change: "deletion" },
      { text: "unequal.", change: "insertion" },
    ]);
    expect(difference("the old grey mare", "the young bay mare").filter((s) => s.change)).toEqual([{ text: "old grey", change: "deletion" }, { text: "young bay", change: "insertion" }]);
    // Words only the text has, and words only the source has.
    expect(difference("a very long day", "a day").map((s) => s.text + (s.change?.[0] ?? ""))).toEqual(["a ", "very long d", "day"]);
    expect(difference("a day", "a very long day").map((s) => s.text + (s.change?.[0] ?? ""))).toEqual(["a ", "very long i", "day"]);
    // Whatever the two hold, what stays and what goes is the text as it was.
    for (const [x, y] of [["one two  three\nfour", "two three five four six"], ["", "x"], ["x y", ""], ["same", "same"]] as const) expect(difference(x, y).filter((s) => s.change !== "insertion").map((s) => s.text).join("")).toBe(x);
  });

  it("makes the same correction once when two findings carry it", () => {
    const laid = placeChanges(TEXT, [HARLOW, { ...HARLOW, citation: "Harlow, 512 F.3d at 884" }]);
    expect([laid.placed, laid.unplaced.length]).toEqual([1, 0]);
  });

  it("places one of two corrections that would overlap, and leaves the other for the lawyer's hand", () => {
    const laid = placeChanges(TEXT, [HARLOW, { citation: "H2", replace: "inform the seller of the defect\" and no more", replaceWith: "tell the seller of the defect\" and no more" }]);
    expect(laid.placed).toBe(1);
    expect(laid.unplaced.map((c) => c.citation)).toEqual(["H2"]);
  });
});

describe("export_word for a checked document", () => {
  it("starts the export with the text, the check's fixes and its flagged citations, records it, and answers the link", async () => {
    check.answer = found();
    const s = setup();
    const answer = await exportWord(s.deps, MEMBER, { id: "wrun_c1", text: `  ${TEXT}\n`, title: "  Opposition   brief " }, "https://spector.test");
    expect(answer).toEqual({ kind: "checked-word", id: "wrun_w1", url: "https://spector.test/api/connector/drafts/wrun_w1/word", title: "Opposition brief", version: versionOf(TEXT), changes: 1, unplaced: 0, flagged: 2 });
    expect(s.counter).toHaveBeenCalledWith("member:u1", 50);
    expect(s.addRun).toHaveBeenCalledWith("l1", "wrun_w1", expect.any(Date));
    const input = s.start.mock.calls[0]![0];
    expect(input).toMatchObject({ title: "Opposition brief", text: TEXT, checkId: "wrun_c1", changes: [HARLOW], summary: FINDINGS.summary, notice: FINDINGS.notice, at: "2026-12-28T12:00:00.000Z" });
    expect(input.flagged.map((f) => f.status)).toEqual(["Misquoted", "Not found"]);
    if (answer.kind !== "checked-word") throw new Error("expected a link");
    expect(checkedWordText(answer)).toContain("1 quote corrected to the source's own words as tracked changes");
    expect(checkedWordText(answer)).toContain("2 citations that are not Verified are listed there too");
  });

  it("refuses text that is not the version the check covered, a check not finished, and text too long, starting nothing", async () => {
    const s = setup();
    check.answer = found({ version: "000000000000" });
    expect(await exportWord(s.deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: wrongVersionCopy("000000000000") });
    check.answer = found({ findings: { ...FINDINGS, state: "running" } });
    expect(await exportWord(s.deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: CHECK_RUNNING_COPY });
    check.answer = found({ findings: { ...FINDINGS, state: "stopped" } });
    expect(await exportWord(s.deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: CHECK_UNFINISHED_COPY });
    check.answer = { kind: "message", text: "This check wasn't found." };
    expect(await exportWord(s.deps, MEMBER, { id: "nope", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: "This check wasn't found." });
    check.answer = found();
    expect(await exportWord(setup({ maxBytes: 10 }).deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: TOO_LONG_COPY });
    expect(s.start).not.toHaveBeenCalled();
    expect(s.counter).not.toHaveBeenCalled();
  });

  it("is one of the link's runs for the day, cancels an export it could not record, and gives no link to a run that failed", async () => {
    check.answer = found();
    const capped = setup({ cap: false });
    expect(await exportWord(capped.deps, DEMO, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: LINK_CAP_COPY });
    expect(capped.counter).toHaveBeenCalledWith("l2", 5);
    expect(capped.start).not.toHaveBeenCalled();
    const lost = setup({ addRun: false });
    expect(await exportWord(lost.deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: WORD_UNAVAILABLE_COPY });
    expect(lost.cancel).toHaveBeenCalledWith("wrun_w1");
    // The run may already have ended, so its text is removed, not only stopped.
    expect(lost.remove).toHaveBeenCalledWith("wrun_w1");
    // A run that has not ended when the wait is over gets no link: the file could not be made yet.
    expect(await exportWord(setup({ statuses: ["running"] }).deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: WORD_UNAVAILABLE_COPY });
    expect(await exportWord(setup({ statuses: ["running", "failed"] }).deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toEqual({ kind: "message", text: WORD_UNAVAILABLE_COPY });
    // The default title, when none is given.
    expect(await exportWord(setup({ statuses: ["running", "completed"] }).deps, MEMBER, { id: "wrun_c1", text: TEXT, title: undefined }, "o")).toMatchObject({ kind: "checked-word", title: "Checked draft" });
  });

  it("with no text reads the id as a draft's, and says what a check's id needs", async () => {
    expect(await exportWord(setup().deps, MEMBER, { id: "wrun_c1", text: "  ", title: undefined }, "o")).toEqual({ kind: "message", text: NO_TEXT_COPY });
    expect(NO_TEXT_COPY).not.toBe(DRAFT_NOT_FOUND_COPY);
  });
});

describe("a checked document's Word file", () => {
  const input: CheckedWordInput = { title: "Opposition: brief", text: TEXT, version: versionOf(TEXT), checkId: "wrun_c1", summary: FINDINGS.summary, notice: FINDINGS.notice, changes: [HARLOW, { citation: "Nowhere v. None", replace: "not in the text", replaceWith: "still not" }], flagged: [{ citation: "Varghese v. China Southern, 925 F.3d 1339", status: "Not found", reason: "No such case was found." }], at: "2026-12-28T12:00:00.000Z" };

  it("is read only for a browser whose link asked for it, once it is an export that completed", async () => {
    const out = OUTPUT(input);
    expect(await checkedWordForBrowser(setup({ output: out, owned: ["l2"] }).deps, ["l1", "l2"], "wrun_w1")).toBe(out);
    expect(await checkedWordForBrowser(setup({ output: out, owned: [] }).deps, ["l1"], "wrun_w1")).toBeNull();
    expect(await checkedWordForBrowser(setup({ output: out, isExport: false }).deps, ["l1"], "wrun_w1")).toBeNull();
    expect(await checkedWordForBrowser(setup({ output: out, statuses: ["running"] }).deps, ["l1"], "wrun_w1")).toBeNull();
    const bad = setup({ output: out });
    expect(await checkedWordForBrowser(bad.deps, ["l1"], "../x")).toBeNull();
    expect(bad.ownsRun).not.toHaveBeenCalled();
  });

  it("holds the text with the correction as Word's own tracked change, by Spector, and the check's findings on a last page", async () => {
    const content = checkedDocument(OUTPUT(input)).content!;
    expect(content[2]).toEqual({ type: "pageBreak" });
    const file = await checkedWordFile(OUTPUT(input));
    expect(file.fileName).toBe("Opposition brief.docx");
    const xml = strFromU8(unzipSync(file.bytes)["word/document.xml"]!);
    const del = xml.match(/<w:del [^>]*>[\s\S]*?<\/w:del>/)![0];
    const ins = xml.match(/<w:ins [^>]*>[\s\S]*?<\/w:ins>/)![0];
    expect(xml.match(/<w:del /g)).toHaveLength(1);
    expect(xml.match(/<w:ins /g)).toHaveLength(2);
    expect(del).toContain('w:author="Spector"');
    expect(del).toContain("2026-12-28T12:00:00");
    expect(del).toMatch(/<w:delText[^>]*>inform<\/w:delText>/);
    expect(ins).toMatch(/<w:t[^>]*>apprise<\/w:t>/);
    const text = xml.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    expect(text).toContain(CHECK_NOTES_HEADING);
    expect(text).toContain("1 quote is corrected to the source's own words as tracked changes");
    expect(text).toContain('Nowhere v. None: "not in the text" should read "still not"');
    expect(text).toContain("Varghese v. China Southern, 925 F.3d 1339: Not found. No such case was found.");
    expect(text).toContain("Spector is not a citator.");
  });
});
