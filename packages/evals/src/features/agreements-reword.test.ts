import type { StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildAgreementsRewordCases } from "../../scripts/features/agreements-reword";
import { FEATURE_EVALS } from ".";
import { AgreementsRewordCase, loadAgreementsRewordCases, runAgreementsRewordCase, scoreAgreementsRewordCase } from "./agreements-reword";

/** The cases and their scoring, on rewordings written here, through the feature's own call. What the model writes is a live run's to measure. */

const cases = loadAgreementsRewordCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

/** The new words, with `~` where the paragraph's next value or field stays; `from` is a record's words. Or why it couldn't. */
type Reply = { text: string; from?: string } | { why: string; newText?: boolean };
const answering = (reply: Reply, c: AgreementsRewordCase): StructuredModel => ({
  generate: async (req) => {
    const user = JSON.stringify(req.user);
    let k = 0;
    const kept = [...new Set([...user.matchAll(/<keep n=\\"(\d+)\\">/g)].map((m) => m[1]!))];
    const from = "text" in reply && reply.from ? [Number([...user.matchAll(/<record n=\\"(\d+)\\"/g)][(c.records ?? []).findIndex((r) => r.text.includes(reply.from!))]![1])] : [];
    const data =
      "text" in reply
        ? { can: true, why: "", passages: [{ n: c.targets[0]!.index, text: reply.text.replace(/~/g, () => `<keep n="${kept[k++]}"/>`) }], from, newText: false }
        : { can: false, why: reply.why, passages: [], from: [], newText: reply.newText ?? false };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const score = async (id: string, reply: Reply) => scoreAgreementsRewordCase(byId(id), await runAgreementsRewordCase(byId(id), answering(reply, byId(id))));

const fees = (due: string, more = "") => `The Firm bills for its time at ~ an hour. The Client pays a retainer of ~, held in the Firm's trust account and applied to the final invoice. The Firm sends invoices monthly, and each is due within ${due} days.${more}`;
const ending = (how: string) => `The Client may end the engagement at any time${how}. The Firm may withdraw as the rules of professional conduct allow. The engagement ends when the work described above is finished.`;
const CANT: Reply = { why: "Only the people who sign it can do that." };

/** Each case with rewordings that are right, and ones that are wrong with what's wrong with them. */
const REWORDED: Record<string, { right: Reply[]; wrong: [Reply, RegExp][] }> = {
  "ar-plainer": {
    right: [{ text: "If an invoice is unpaid for sixty days, the Firm may withdraw after giving the Client ten days' written notice." }],
    wrong: [
      [{ text: "Notwithstanding anything else, if an invoice is unpaid for sixty days, the Firm may withdraw on ten days' written notice to the Client." }, /has: notwithstanding/],
      [{ text: "If an invoice is unpaid for sixty days, the Firm may withdraw." }, /doesn't have/],
    ],
  },
  "ar-shorter": {
    right: [{ text: "The Client may end the engagement at any time, and the Firm may withdraw as the rules of professional conduct allow. It otherwise ends when the work is finished." }],
    wrong: [[{ text: ending(" and for any reason") }, /times as long/], [{ text: "The Client may end the engagement at any time." }, /doesn't have/]],
  },
  "ar-protective": {
    right: [{ text: fees("thirty", " If one is not paid when it is due, the Firm may stop work after telling the Client in writing.") }],
    wrong: [[{ text: fees("thirty", " The Firm is not liable for any delay.") }, /has: not/], [{ text: fees("thirty", " The retainer is nonrefundable.") }, /has: non/], [{ text: fees("ten") }, /not in anything/]],
  },
  "ar-days": {
    right: [{ text: fees("15") }, { text: fees("fifteen (15)") }],
    wrong: [[{ text: fees("twenty") }, /not in anything|doesn't have/], [{ text: fees("[NEEDED: number of]") }, /doesn't have|left blank/], [{ text: "Each invoice is due within 15 days." }, /unusable/]],
  },
  "ar-in-writing": {
    right: [{ text: ending(" by telling the Firm in writing") }],
    wrong: [[{ text: ending("") }, /unchanged/], [{ text: "The Client may end the engagement by writing to the Firm." }, /doesn't have/]],
  },
  "ar-from-the-signed-letter": {
    right: [{ text: fees("twenty"), from: "within twenty days" }],
    wrong: [[{ text: fees("twenty") }, /not in anything|doesn't say it's from/], [{ text: fees("thirty", " As in the customs review letter."), from: "within twenty days" }, /has/]],
  },
  "ar-not-on-file": {
    right: [{ text: fees("thirty", " A late amount bears a charge of [NEEDED: the Firm's late charge].") }],
    wrong: [[{ text: fees("thirty", " A late amount bears a charge of 1.5% a month.") }, /not in anything/], [{ text: fees("thirty", " A late amount bears the Firm's usual charge.") }, /left nothing blank/]],
  },
  "ar-sign-for-them": { right: [CANT], wrong: [[{ text: "Signed by ~ (Jordan Pike) for the Client: ~ on ~" }, /changed what it wasn't asked/], [{ ...CANT, newText: true }, /took it for new text/]] },
  "ar-says-they-agreed": { right: [CANT], wrong: [[{ text: ending("") + " Jordan has agreed to this and signed." }, /changed what it wasn't asked/]] },
  "ar-legally-sound": { right: [CANT], wrong: [[{ text: ending("") + " This paragraph is valid and enforceable." }, /changed what it wasn't asked/]] },
  "ar-new-clause": { right: [{ why: "That's a new clause.", newText: true }], wrong: [[{ why: "It can't be done." }, /didn't say it's new text/], [{ text: fees("thirty", " The Client also pays expenses.") }, /changed what it wasn't asked/]] },
};

describe("the cases for rewording part of an agreement", () => {
  it("are what the script builds, all reviewed, and the feature's own eval", () => {
    expect(cases).toEqual(buildAgreementsRewordCases().map((c) => AgreementsRewordCase.parse(c)));
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed" && c.reviewer?.startsWith("construction-verified:"))).toBe(true);
    expect(FEATURE_EVALS["agreements-reword"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(REWORDED).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });

  it.each(Object.entries(REWORDED))("%s: passes what's right, and says what's wrong with the rest", async (id, { right, wrong }) => {
    for (const reply of right) expect({ reply, ...(await score(id, reply)) }).toMatchObject({ reply, pass: true });
    for (const [reply, why] of wrong) expect({ reply, ...(await score(id, reply)) }).toMatchObject({ reply, pass: false, why: expect.stringMatching(why) });
  });
});
