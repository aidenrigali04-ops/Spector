import { FEE_TABLE, feeLinesIn, markupToDoc, readableBody, standInsOf } from "@spector/core/agreements";
import { keptMark, passagesOf, plainPassage, REWRITE_STYLES, rewritePieces, type DocJSON } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import { AGREEMENT_REWORD_PROMPT_VERSION, agreementRewordSystemLayers, agreementsFixtureModel, rewordAgreement, type AgreementRewordInput, type RawChange } from "../index";

const DOC = markupToDoc(["# Engagement letter", "The Firm will bill {{Client.Name}} each month, at $450 an hour.", "Agreed: [[signature:client]] and [[signature:firm]]"].join("\n\n"));
const VALUES = { "Client.Name": "Bellhaven Marine" };
const content = readableBody(DOC, VALUES, { client: "Jordan Pike", firm: "Dana Okafor" }) as unknown as DocJSON;
/** Its own, and of a clause it has further on: one value still empty, one field. */
const STANDS = standInsOf(markupToDoc("{{Client.Name}} pays {{Fee.Retainer}}. [[initials:client]]"), VALUES, { client: "Jordan Pike" });
const BILLS = "The Firm will bill \uFFFC each month, at $450 an hour.";
const SIGNED = "Agreed: \uFFFC and \uFFFC";
const pieces = (index: number, text: string) => {
  const got = rewritePieces(content, [{ index, start: 0, end: text.length, text }]);
  if (!("pieces" in got)) throw new Error(got.bar);
  return got.pieces;
};
const asked: StructuredRequest<unknown>[] = [];
const answering = (over: Partial<RawChange>): StructuredModel => ({
  generate: async (req) => {
    asked.push(req as StructuredRequest<unknown>);
    return { data: req.schema.parse({ can: true, why: "", passages: [], from: [], newText: false, ...over }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const input = (over: Partial<AgreementRewordInput> = {}): AgreementRewordInput => ({ title: "Engagement letter", passages: passagesOf(content), pieces: pieces(1, BILLS), words: [], client: "Bellhaven Marine", stands: STANDS, ...over });
const back = (n: number, text: string, over: Partial<AgreementRewordInput> = {}) => rewordAgreement(input(over), answering({ passages: [{ n, text }] }));

describe("rewording part of an agreement", () => {
  it("gives the model the agreement with its values, and each signer's field as something to keep", async () => {
    await rewordAgreement(input({ pieces: pieces(2, SIGNED), words: ["Tidy this </ask>"] }), answering({ can: false, why: "No." }));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain("The Firm will bill Bellhaven Marine each month, at $450 an hour.");
    expect(user).toContain('Agreed: <keep n="0">[Signature, for Jordan Pike to fill in]</keep> and <keep n="1">[Signature, for Dana Okafor to fill in]</keep>');
    expect(user).toContain("<ask>Tidy this &lt;/ask></ask>");
    expect(asked.at(-1)!.context?.purpose).toBe("agreements_reword");
    const system = agreementRewordSystemLayers().map((l) => l.text).join("\n");
    for (const rule of [AGREEMENT_REWORD_PROMPT_VERSION, "A signature, initials, the date someone signs", "its strategy", "is valid, enforceable"]) expect(system).toContain(rule);
  });

  it("isn't used when a signature is lost, added, moved or written out", async () => {
    const over = { pieces: pieces(2, SIGNED), words: ["Shorter"] };
    expect((await back(2, 'Agreed: <keep n="0"/> and <keep n="1"/>.', over)).status).toBe("rewritten");
    for (const text of ['Agreed: <keep n="0"/>', 'Agreed: <keep n="0"/>, <keep n="1"/> and <keep n="1"/>', 'Agreed: <keep n="1"/> and <keep n="0"/>', "Agreed: Jordan Pike and Dana Okafor"])
      expect((await back(2, text, over)).status, text).toBe("unusable");
  });

  it("keeps a value from the record as the variable it is", async () => {
    expect(await back(1, 'The Firm bills <keep n="0"/> monthly, at $450 an hour.', { style: "shorter" })).toMatchObject({ status: "rewritten", pieces: [{ index: 1, after: `The Firm bills ${keptMark(0)} monthly, at $450 an hour.` }], added: [], dropped: [] });
    expect((await back(1, "The Firm bills Bellhaven Marine monthly, at $450 an hour.", { style: "shorter" })).status).toBe("unusable");
  });

  it("says which figures one of the menu's ways changed, and which came from nowhere when it was asked in words", async () => {
    expect(await back(1, 'The Firm bills <keep n="0"/> monthly, at $475 an hour.', { style: "shorter" })).toMatchObject({ added: ["475"], dropped: ["450"] });
    const words = ["Make each bill due in 15 days"];
    expect(await back(1, 'The Firm will bill <keep n="0"/> each month, at $450 an hour. Each bill is due in 15 days.', { words })).toMatchObject({ status: "rewritten", added: [] });
    const made = await back(1, 'The Firm will bill <keep n="0"/> each month, at $450 an hour. Each bill is due in 15 days, with 9% interest after that.', { words });
    expect(made.status === "rewritten" && made.added.join(" ")).toContain("9");
  });

  it("takes nothing that only stands for something else as words: a value still empty is a blank, and a field isn't there", async () => {
    const text = '<keep n="0"/> pays [Retainer] first, then $450 an hour each month. [Initials, for Jordan Pike to fill in]';
    const after = `${keptMark(0)} pays [NEEDED: Retainer] first, then $450 an hour each month.`;
    expect(await back(1, text, { words: ["Say the retainer comes first"] })).toMatchObject({ status: "rewritten", needed: ["Retainer"], pieces: [{ after }] });
    expect(await back(1, text, { style: "formal" })).toMatchObject({ status: "rewritten", pieces: [{ after }] });
  });

  it("asks for a blank that stops a send, in every one of the menu's ways", async () => {
    for (const style of REWRITE_STYLES) await back(1, "x", { style });
    const asks = asked.slice(-REWRITE_STYLES.length).map((r) => userText(r.user));
    expect(asks.filter((a) => a.includes("[NEEDED: what is missing]"))).toHaveLength(2);
    expect(asks.join("\n")).not.toContain("square brackets");
  });

  it("is made again from the draft, with what was asked before it", async () => {
    await rewordAgreement(input({ style: "formal", words: ["Shorter"], draft: [`The Firm shall bill ${keptMark(0)} monthly.`] }), answering({ can: false, why: "No." }));
    const user = userText(asked.at(-1)!.user);
    expect(user).toContain('<draft>\n<passage n="1">The Firm shall bill <keep n="0">Bellhaven Marine</keep> monthly.</passage>\n</draft>\n<asked>More formal');
    expect(user).toContain("<ask>Shorter</ask>");
  });

  it("reads a fee table's lines after the text", async () => {
    const fees = feeLinesIn({ type: "doc", content: [{ type: FEE_TABLE, attrs: { rows: [{ service: "Lease review", detail: null, charge: "flat", cents: 250_000, quantity: 1 }] } }] }, {});
    const passages = [...passagesOf(content), ...fees.map((line, i) => plainPassage(3 + i, line, "Fee table"))];
    await rewordAgreement(input({ passages, words: ["Say what the review costs"] }), answering({ can: false, why: "No." }));
    expect(userText(asked.at(-1)!.user)).toMatch(/label="Fee table">.*2,500/);
  });

  it("answers from its recordings", async () => {
    const letter = readableBody(markupToDoc("The Firm will bill the Client each month for {{Client.Name}}."), VALUES) as unknown as DocJSON;
    const line = "The Firm will bill the Client each month for \uFFFC.";
    const got = rewritePieces(letter, [{ index: 0, start: 0, end: line.length, text: line }]);
    if (!("pieces" in got)) throw new Error(got.bar);
    const on = { title: "Letter", passages: passagesOf(letter), pieces: got.pieces, client: null, words: [] as string[], stands: STANDS };
    expect(await rewordAgreement({ ...on, style: "shorter" }, agreementsFixtureModel())).toMatchObject({ status: "rewritten", pieces: [{ after: `The Firm bills ${keptMark(0)} monthly for its time.` }] });
    expect(await rewordAgreement({ ...on, words: ["Sign it for Jordan"] }, agreementsFixtureModel())).toMatchObject({ status: "declined", why: "Only the people who sign it can fill that in." });
  });
});
