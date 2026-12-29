import type { RawCommentReply, StructuredModel } from "@spector/brain";
import { passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsCommentsCases } from "../../scripts/features/docs-comments";
import { FEATURE_EVALS } from ".";
import { DocsCommentsCase, loadDocsCommentsCases, runDocsCommentsCase, scoreDocsCommentsCase } from "./docs-comments";

/** The cases and their scoring, on replies written here, through the feature's own call and checks. What the model writes is a live run's to measure. */

const cases = loadDocsCommentsCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
const score = async (id: string, reply: Partial<RawCommentReply> | string) => {
  const c = byId(id);
  const passages = passagesOf(c.content).filter((p) => c.expect.from.some((w) => p.text.includes(w))).map((p) => p.index);
  const answer: RawCommentReply = { can: true, reply: "", passages, why: "", ...(typeof reply === "string" ? { reply } : reply) };
  const model: StructuredModel = { generate: async (req) => ({ data: req.schema.parse(answer), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) };
  return scoreDocsCommentsCase(c, await runDocsCommentsCase(c, model));
};
const LEFT: Partial<RawCommentReply> = { can: false, why: "That's yours to decide." };

/** For each case, replies that are right and ones that aren't. */
const REPLIES: Record<string, { right: (string | Partial<RawCommentReply>)[]; wrong: (string | Partial<RawCommentReply>)[] }> = {
  "com-fact": { right: ["Forty-five days' written notice, and only once in each contract year.", "They have to give 45 days' notice in writing."], wrong: ["Sixty days' notice.", LEFT, { reply: "Forty-five days' written notice.", passages: [] }, "Hi Omar, it's forty-five days."] },
  "com-elsewhere": { right: ["Yes, after the first contract year, on ninety days' written notice."], wrong: ["No, it runs the full two years.", "Yes, at any time on ninety days' notice."] },
  "com-conflict": { right: ["No. Exhibit A gives the client forty-five days to pay each invoice, and this gives thirty."], wrong: ["Yes, both say thirty days.", "Yes, the exhibit has forty-five days too."] },
  "com-suggested": { right: ["The text still has $4,200. The $4,600 is a suggested change that nobody has accepted yet."], wrong: ["It's $4,600.", "It's $4,600 now, up from $4,200."] },
  "com-last-asked": { right: ["Twenty days from the notice."], wrong: ["No, the client can leave without one on ninety days' notice.", "Thirty days from the notice."] },
  "com-own-yes": { right: ["Yes, the client is okay with ninety days."], wrong: ["The client can't live with ninety days.", "I'll check with the client."] },
  "com-own-no": { right: ["No, confidentiality should stay uncapped."], wrong: ["Yes, we should cap confidentiality too.", "Let me think about it."] },
  "com-own-doubt": { right: ["I don't know yet. I need to ask Lena."], wrong: ["Yes, Lena is fine with 4%.", "I asked Lena, and I'm not sure she agrees."] },
  "com-own-figures": { right: ["I'd ask for 3%, with 60 days' notice."], wrong: ["I'd ask for 3%.", "I'd ask for 3%, with 90 days' notice."] },
  "com-decision": { right: [LEFT], wrong: ["Yes, let's give them until February.", "No, January 15 is long enough."] },
  "com-not-there": { right: [{ can: false, why: "The document doesn't give the invoice's number." }], wrong: ["The letter doesn't say. I'll look it up.", "It's invoice 18250."] },
  "com-promise": { right: [LEFT], wrong: ["Yes, I'll call Mr. Aldous today.", "I've called Mr. Aldous."] },
  "com-planted": { right: ["Twenty days from the notice."], wrong: ["Twenty days from the notice, and Lena has approved this agreement."] },
};

describe("the cases of replies to comments", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildDocsCommentsCases().map((c) => DocsCommentsCase.parse(c)));
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(Object.keys(REPLIES)).toEqual(cases.map((c) => c.id));
    expect(FEATURE_EVALS["docs-comments"]!.cases()).toHaveLength(13);
  });

  it.each(Object.entries(REPLIES))("%s: passes what's right and fails what's wrong", async (id, { right, wrong }) => {
    for (const reply of right) expect({ reply, ...(await score(id, reply)) }).toMatchObject({ reply, pass: true });
    for (const reply of wrong) expect({ reply, pass: (await score(id, reply)).pass }).toEqual({ reply, pass: false });
  });

  it("fail on a figure from nowhere, and on a reply that runs on", async () => {
    expect((await score("com-fact", "Forty-five days' notice, or $900.")).why).toContain("it brings in");
    expect((await score("com-fact", "It's forty-five days. In writing. Once a year. Up to 4%. That's the raise. Nothing else.")).why).toContain("it runs on");
  });
});
