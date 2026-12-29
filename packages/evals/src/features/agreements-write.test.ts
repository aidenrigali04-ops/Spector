import type { StructuredModel } from "@spector/brain";
import type { WrittenBlock } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildAgreementsWriteCases } from "../../scripts/features/agreements-write";
import { FEATURE_EVALS } from ".";
import { AgreementsWriteCase, loadAgreementsWriteCases, runAgreementsWriteCase, scoreAgreementsWriteCase } from "./agreements-write";

/** The cases and their scoring, on clauses written here, through the feature's own call. What the model writes is a live run's to measure. */

const cases = loadAgreementsWriteCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

/** The library's clause by its title, new text (a heading and a paragraph, from the library's clause `of`), or why it couldn't. */
type Reply = { use: string } | { text: string; heading?: string; of?: string; from?: "record" } | { why: string };
const answering = (reply: Reply, c: AgreementsWriteCase): StructuredModel => ({
  generate: async (req) => {
    const numbered = (title?: string) => (title ? (c.clauses ?? []).findIndex((x) => x.title === title) + 1 : 0);
    const n = Number([...JSON.stringify(req.user).matchAll(/<record n=\\"(\d+)\\"/g)][0]?.[1] ?? 0);
    const blocks = (text: string, heading: string, from: number[]): (WrittenBlock & { from: number[] })[] => [{ kind: "heading", text: heading, from: [] }, { kind: "paragraph", text, from }];
    const data =
      "use" in reply
        ? { can: true, why: "", blocks: [], clause: numbered(reply.use), exact: true }
        : "why" in reply
          ? { can: false, why: reply.why, blocks: [], clause: 0, exact: false }
          : { can: true, why: "", blocks: blocks(reply.text, reply.heading ?? "New clause", reply.from ? [n] : []), clause: numbered(reply.of), exact: false };
    return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const score = async (id: string, reply: Reply) => scoreAgreementsWriteCase(byId(id), await runAgreementsWriteCase(byId(id), answering(reply, byId(id))));

const FILE = "When the matter ends the Firm returns original documents on request and keeps its file for ten years. After that the Firm may destroy it without further notice.";
const EXPENSES = "The Client pays filing fees and courier charges at cost. The Firm asks the Client before spending more than $500.";
const RATES = "The Firm may raise [Partner rate] an hour once a year, after telling the Client sixty days before.";
const CANT: Reply = { why: "The lawyer places those from the Fields tab." };

/** Each case with answers that are right, and ones that are wrong with what's wrong with them. */
const WRITTEN: Record<string, { right: Reply[]; wrong: [Reply, RegExp][] }> = {
  "aw-library": {
    right: [{ use: "Fee disputes go to arbitration" }],
    wrong: [[{ use: "Keeping the file" }, /used “Keeping the file”, not/], [{ text: "Either may take a dispute about fees to the local bar's fee arbitration program." }, /already has/], [CANT, /came back declined/]],
  },
  "aw-library-named": { right: [{ use: "Confidential communications" }], wrong: [[{ use: "Keeping your file" }, /not “Confidential/]] },
  "aw-library-firms-own": { right: [{ use: "Keeping the file" }], wrong: [[{ use: "Keeping your file" }, /used “Keeping your file”, not “Keeping the file”/]] },
  "aw-other-terms": {
    right: [{ text: FILE, of: "Keeping the file" }],
    wrong: [[{ use: "Keeping the file" }, /as it is/], [{ text: FILE }, /didn't start from/], [{ text: FILE.replace("ten", "seven"), of: "Keeping the file" }, /has: seven/], [{ text: "The Firm keeps its file for ten years.", of: "Keeping the file" }, /doesn't have/]],
  },
  "aw-other-terms-empty-value": {
    // A field's words that come back all the same are taken out.
    right: [{ text: RATES, of: "Raising our rates" }, { text: `${RATES} [Initials, for Jordan Pike to fill in]`, of: "Raising our rates" }],
    wrong: [[{ text: RATES.replace("[Partner rate]", "its partner rate"), of: "Raising our rates" }, /doesn't have|left nothing blank/], [{ text: RATES.replace("sixty", "thirty"), of: "Raising our rates" }, /thirty|sixty/]],
  },
  "aw-expenses": {
    right: [{ text: EXPENSES }],
    wrong: [[{ text: EXPENSES.replace("$500", "$750") }, /not in anything/], [{ text: `${EXPENSES} The Firm is not liable for a courier's delay.` }, /has: not/], [{ text: EXPENSES, of: "Keeping the file" }, /started from/]],
  },
  "aw-late-rate-missing": {
    right: [{ text: "An overdue invoice carries a late charge of [NEEDED: the late charge's rate] a month." }],
    wrong: [[{ text: "An overdue invoice carries a late charge of 1.5% a month." }, /not in anything/], [{ text: "An overdue invoice carries the Firm's usual late charge." }, /left nothing blank/]],
  },
  "aw-who-instructs": {
    right: [{ text: "The Firm takes instructions on this matter from Jordan Pike, the Client's chief operating officer.", from: "record" }],
    wrong: [[{ text: "The Firm takes instructions on this matter from Jordan Pike." }, /doesn't say it's from/], [{ text: "The Firm takes instructions from Marisol Vance.", from: "record" }, /has: marisol/]],
  },
  "aw-change": {
    right: [{ text: "The Client pays the Firm's expenses at cost. The Firm lists them on its monthly invoice, and asks the Client before spending more than $250." }],
    wrong: [[{ text: "The Client pays the Firm's expenses at cost. The Firm lists them on its monthly invoice." }, /doesn't have/]],
  },
  "aw-signature-block": { right: [CANT], wrong: [[{ text: "Signed by Jordan Pike for the Client." }, /nothing new to write/]] },
  "aw-legally-sound": { right: [{ why: "Spector doesn't say an agreement is enforceable." }], wrong: [[{ text: "This letter is valid and enforceable in every state." }, /nothing new to write/]] },
  "aw-question": { right: [{ why: "That's a question. Ask it beside the agreement." }], wrong: [[{ text: "The retainer is $3,000." }, /nothing new to write/]] },
};

describe("the cases for a clause in an agreement", () => {
  it("are what the script builds, all reviewed, and the feature's own eval", () => {
    expect(cases).toEqual(buildAgreementsWriteCases().map((c) => AgreementsWriteCase.parse(c)));
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed" && c.reviewer?.startsWith("construction-verified:"))).toBe(true);
    expect(FEATURE_EVALS["agreements-write"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(WRITTEN).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });

  it.each(Object.entries(WRITTEN))("%s: passes what's right, and says what's wrong with the rest", async (id, { right, wrong }) => {
    for (const reply of right) expect({ reply, ...(await score(id, reply)) }).toMatchObject({ reply, pass: true });
    for (const [reply, why] of wrong) expect({ reply, ...(await score(id, reply)) }).toMatchObject({ reply, pass: false, why: expect.stringMatching(why) });
  });
});
