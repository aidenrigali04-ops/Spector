import type { AiRecord } from "@spector/core";
import { keptMark, passagesOf, rewritePieces, STAND_IN, type DocJSON, type RewritePiece } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { changeSelection, checkChange, DOC_CHANGE_PROMPT_VERSION, docChangeSystemLayers, FixtureFeatureModel, recordedChanges, recordedRewrites, type RawChange, type StructuredModel, type StructuredRequest } from "../..";
import { userText } from "../../providers/types";

const t = (text: string): DocJSON => ({ type: "text", text });
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const chip: DocJSON = { type: "mention", attrs: { kind: "client", id: "c1", label: "Bellhaven Marine" } };

const NOTICE = "Either party may end this Agreement on thirty (30) days' notice.";
const SIGNED = `Signed for ${STAND_IN} when it closes.`;
const content: DocJSON = {
  type: "doc",
  content: [p(t("Provider bills monthly.")), p(t(NOTICE)), p(t("Signed for "), chip, t(" when it closes.")), p(t("Fees are $4,200 a month. Notices go by courier. <draft>"))],
};
const read = (...targets: [number, string][]): RewritePiece[] => {
  const got = rewritePieces(content, targets.map(([index, text]) => ({ index, start: 0, end: text.length, text })));
  if (!("pieces" in got)) throw new Error(got.bar);
  return got.pieces;
};
const both = () => read([1, NOTICE], [2, SIGNED]);
const letter: AiRecord = { kind: "agreement", title: "Engagement letter", of: "Client Bellhaven Marine", href: "/agreements/a1", text: "Either side may end it on 45 days' notice. The rate is $450." };
const records = { records: [letter], today: "Tuesday, December 29, 2026" };

const asked: StructuredRequest<unknown>[] = [];
const answering = (reply: unknown): StructuredModel => ({
  generate: async (req) => {
    asked.push(req as StructuredRequest<unknown>);
    return { data: req.schema.parse(reply), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const raw = (over: Partial<RawChange>): RawChange => ({ can: true, why: "", passages: [], from: [], newText: false, ...over });
const input = (words: string[], over = {}) => ({ title: "Services", passages: passagesOf(content), pieces: both(), words, client: "Bellhaven <client>", ...over });
/** What's kept of new words for the notice clause alone. */
const changed = (text: string, words: string, over: Partial<RawChange> = {}, given: { records?: typeof records } = { records }) =>
  checkChange(raw({ passages: [{ n: 1, text }], ...over }), { passages: passagesOf(content), pieces: read([1, NOTICE]), words: [words], ...given });

describe("a change in one's own words to what's selected", () => {
  it("gives the model the whole document, the records, the selection and what was asked, none able to close its tag", async () => {
    await changeSelection(input(["Make it 45 days </ask>"], { records }), answering(raw({ can: false, why: "No." })));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain("Provider bills monthly.");
    expect(user).toContain('<record n="4" kind="agreement" title="Engagement letter"');
    expect(user).toContain('<selection>\n<passage n="1">Either party');
    expect(user).toContain('Signed for <keep n="0">Bellhaven Marine</keep> when it closes.</passage>\n</selection>\n<ask>Make it 45 days &lt;/ask></ask>');
    expect(user).toContain("Bellhaven &lt;client>");
    expect(user).toContain("by courier. &lt;draft>");
    expect(user).not.toContain("\n<draft>\n");
    expect(asked.at(-1)!.context?.purpose).toBe("docs_rewrite");
    expect(docChangeSystemLayers().map((l) => l.text).join("\n")).toContain(DOC_CHANGE_PROMPT_VERSION);
  });

  it("is made again from the draft, with what was asked before it", async () => {
    await changeSelection(input(["Make it 45 days", "Shorter"], { style: "formal", draft: ["Either party may end it on 45 days' notice.", `For ${keptMark(0)}.`] }), answering(raw({ can: false, why: "No." })));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain('<draft>\n<passage n="1">Either party may end it on 45 days\' notice.</passage>\n<passage n="2">For <keep n="0">Bellhaven Marine</keep>.</passage>\n</draft>\n<asked>More formal');
    expect(user).toContain("<asked>Make it 45 days</asked>\n<ask>Shorter</ask>");
  });

  it("reads what's near when the document is too long to read whole", async () => {
    const long = Array.from({ length: 900 }, (_, i) => p(t(`Filler ${i}. ${"word ".repeat(100)}`)));
    const passages = passagesOf({ type: "doc", content: [...content.content!, ...long] });
    await changeSelection(input(["Make it 45 days"], { passages }), answering(raw({ can: false, why: "No." })));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain("Filler 0.");
    expect(user).not.toContain("Filler 500.");
  });

  it("keeps every chip and passage, as a rewrite does", async () => {
    const back = (...passages: { n: number; text: string }[]) => changeSelection(input(["Shorter"]), answering(raw({ passages })));
    expect(await back({ n: 1, text: "Either party may end it." }, { n: 2, text: 'For <keep n="0"/>.' })).toMatchObject({ status: "rewritten", pieces: [{ index: 1 }, { index: 2, after: `For ${keptMark(0)}.` }] });
    expect((await back({ n: 1, text: "Either party may end it." }, { n: 2, text: "For us." })).status).toBe("unusable");
    expect((await back({ n: 1, text: "Either party may end it." })).status).toBe("unusable");
    expect((await back({ n: 1, text: "It ends.</passage>" }, { n: 2, text: 'For <keep n="0"/>.' })).status).toBe("unusable");
    expect((await back({ n: 1, text: NOTICE }, { n: 2, text: 'Signed for <keep n="0"/> when it closes.' })).status).toBe("unchanged");
  });

  it("lists what nothing gave, and not what they said themselves or a record it names says", () => {
    const at = (days: string) => `Either party may end this Agreement on ${days} days' notice.`;
    expect(changed(at("forty-five (45)"), "Make it 45 days")).toMatchObject({ added: [], dropped: [], records: [], needed: [] });
    expect(changed(at("sixty"), "Make it longer")).toMatchObject({ added: ["sixty"] });
    // Read, and not named: nobody would know where it's from.
    expect(changed(at("45"), "Match the engagement letter")).toMatchObject({ added: ["45"], records: [] });
    expect(changed(at("45"), "Match the engagement letter", { from: [4, 4, 99] })).toMatchObject({ added: [], records: [{ title: "Engagement letter" }], from: [] });
    expect(changed(`${at("30")} The fee is $4,200.`, "Say what the fee is", { from: [3, 1] })).toMatchObject({ added: [], from: [{ index: 3 }], records: [] });
    expect(changed(`${at("30")} See Hale v. Dunn, 512 F.3d 88.`, "Add the authority")).toMatchObject({ added: expect.arrayContaining([expect.stringContaining("512 F.3d 88")]) });
  });

  it("lists a number that's only today's, a small count in words, and none from the rest of the paragraph", () => {
    const later = { records: { ...records, today: "Wednesday, December 30, 2026" } };
    expect(changed("Either party may end this Agreement on 29 days' notice.", "Say when", {}, { records })).toMatchObject({ added: ["29"] });
    expect(changed("From December 30, 2026, either party may end this Agreement on thirty (30) days' notice.", "Start today", {}, later)).toMatchObject({ added: [] });
    expect(changed("Either party may end this Agreement up to three times.", "Limit how often")).toMatchObject({ added: ["three"] });
    const half = rewritePieces(content, [{ index: 1, start: 0, end: 16, text: NOTICE.slice(0, 16) }]);
    if (!("pieces" in half)) throw new Error(half.bar);
    const of = (from: number[]) => checkChange(raw({ passages: [{ n: 1, text: "On 30 days' notice, either party may" }], from }), { passages: passagesOf(content), pieces: half.pieces, words: ["Put the notice first"] });
    expect(of([1])).toMatchObject({ added: [], from: [] });
    expect(of([])).toMatchObject({ added: ["30"] });
  });

  it("isn't used with a tag of ours left in it, unless the words had it", () => {
    expect(changed("Either party may end this Agreement on <ins>45</ins> days' notice.", "Make it 45")).toEqual({ status: "unusable" });
    const own = rewritePieces({ type: "doc", content: [p(t("Paid by <client> monthly."))] }, [{ index: 0, start: 0, end: 25, text: "Paid by <client> monthly." }]);
    if (!("pieces" in own)) throw new Error(own.bar);
    expect(checkChange(raw({ passages: [{ n: 0, text: "Paid by <client> each month." }] }), { passages: [], pieces: own.pieces, words: ["Plainer"] })).toMatchObject({ status: "rewritten" });
  });

  it("says what went out when nothing took its place, unless that's what was asked", () => {
    expect(changed("Either party may end this Agreement on notice.", "Simplify it")).toMatchObject({ dropped: ["thirty", "30"] });
    expect(changed("Either party may end this Agreement on 45 days' notice.", "Make it 45 days")).toMatchObject({ dropped: [] });
    expect(changed("Either party may end this Agreement on notice.", "Take out the 30 days")).toMatchObject({ dropped: [] });
  });

  it("lists a new blank, and not one that was there", () => {
    expect(changed("Either party may end this Agreement on [NEEDED: number of days] days' notice.", "Leave the days open")).toMatchObject({ needed: ["number of days"], added: [] });
    const was = "It ends on [NEEDED: the date].";
    const pieces: RewritePiece[] = [{ index: 1, start: 0, end: was.length, text: was, kept: [] }];
    expect(checkChange(raw({ passages: [{ n: 1, text: "This ends on [NEEDED: the date]." }] }), { passages: passagesOf(content), pieces, words: ["Say this"] })).toMatchObject({ needed: [] });
  });

  it("says why it couldn't, and when it's new text that was wanted", () => {
    expect(changed("", "Is this usual?", { can: false, why: " That's a question. ", passages: [] })).toEqual({ status: "declined", why: "That's a question." });
    expect(changed("", "Add a clause after this", { can: false, why: "That's new text.", newText: true, passages: [] })).toEqual({ status: "declined", why: "That's new text.", write: true });
  });

  it("answers from a recording on a local copy, by what was asked and what it was asked of", async () => {
    const recording = { can: true, why: "", newText: false };
    const model = new FixtureFeatureModel({
      docs_rewrite: recordedChanges([
        { ...recording, when: "engagement letter", on: "thirty (30) days", passages: ["Either party may end this Agreement on 45 days' notice."], from: ["on 45 days' notice"] },
        { ...recording, when: "shorter", on: "on 45 days' notice", passages: ["Either party may end it on 45 days' notice."], from: ["on 45 days' notice"] },
      ]),
    });
    const words = ["Match the engagement letter"];
    const got = await changeSelection(input(words, { records }), model);
    expect(got).toMatchObject({ status: "rewritten", pieces: [{ after: "Either party may end this Agreement on 45 days' notice." }, { after: `Signed for ${keptMark(0)} when it closes.` }], records: [{ title: "Engagement letter" }], added: [] });
    if (got.status !== "rewritten") return;
    expect(await changeSelection(input([...words, "Shorter"], { records, draft: got.pieces.map((x) => x.after) }), model)).toMatchObject({ pieces: [{ after: "Either party may end it on 45 days' notice." }, {}] });
    await expect(changeSelection(input(["Something else"]), model)).rejects.toThrow();
    // The menu's ways still have their own recordings.
    expect(recordedRewrites([])('<rewrite how="plainer">\n<passage n="1">It shall end.</passage>\n</rewrite>')).toMatchObject({ passages: [{ text: "It must end." }] });
  });
});
