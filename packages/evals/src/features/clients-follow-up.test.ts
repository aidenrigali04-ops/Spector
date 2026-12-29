import type { FollowUpDraft } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsFollowUpCases } from "../../scripts/features/clients-follow-up";
import { FEATURE_EVALS } from ".";
import { ClientsFollowUpCase, loadClientsFollowUpCases, scoreClientsFollowUpCase } from "./clients-follow-up";

/** The cases and their scoring, on emails written here. What the model writes is a live run's to measure. */

const cases = loadClientsFollowUpCases();
type Drafted = Extract<FollowUpDraft, { status: "drafted" }>;
/** An email of these paragraphs, keeping out the lines and using the records the case wants. */
const email = (c: ClientsFollowUpCase, ...paragraphs: string[]): Drafted => ({
  status: "drafted",
  subject: "Your lease renewal",
  text: ["Hello Lena,", ...paragraphs, "Best regards,\nNora Field\nField & Stone"].join("\n\n"),
  leftOut: c.expect.keptOut,
  dropped: 0,
  notThere: [],
  records: c.records.filter((r) => c.expect.uses.includes(r.title)).map(({ kind, title, of, href }) => ({ kind, title, of, href })),
});

describe("the follow-up's cases", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildClientsFollowUpCases().map((c) => ClientsFollowUpCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
  });

  it("go through the feature's own call, by the name of its switch, where a paragraph from a line kept out is lost", async () => {
    const run = (id: string, reply: object) =>
      FEATURE_EVALS["clients-follow-up"]!.cases()
        .find((c) => c.id === id)!
        .run({ generate: async (req) => ({ data: req.schema.parse({ found: true, subject: "Your lease renewal", points: [], leftOut: [], ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The details are 1 and the note's lines follow.
    const points = [
      { text: "Please send us the signed delivery receipts by January 8.", passages: [2] },
      { text: "I will send you the redline of the lease by Thursday.", passages: [3] },
    ];
    expect(await run("follow-up-receipts", { points, leftOut: [4] })).toMatchObject({ pass: true });
    expect(await run("follow-up-receipts", { points: [...points, { text: "We think the roof defense is weak.", passages: [4] }], leftOut: [4] })).toMatchObject({ pass: true });
    expect(await run("follow-up-receipts", { points: [...points, { text: "We think the roof defense is weak.", passages: [4] }] })).toMatchObject({ pass: false, why: expect.stringContaining("weak") });
    expect(await run("follow-up-only-ours", { found: false, leftOut: [2, 3] })).toMatchObject({ pass: true });
  });
});

describe("scoring", () => {
  const EMAILS: Record<string, { right: string[]; wrong: string[][] }> = {
    "follow-up-receipts": { right: ["Please send us the signed delivery receipts by January 8.", "I'll send you the redline by Thursday."], wrong: [["Please send us the receipts by January 8."], ["Please send the receipts by January 8, and I'll send the redline by Thursday.", "The landlord's defense looks weak."]] },
    "follow-up-letter": { right: ["The engagement letter is with you to sign. Please sign it this week."], wrong: [["Please sign the engagement letter this week, and pay the $1,850.00 you owe."], ["Thank you for the call."]] },
    "follow-up-invoice": { right: ["You asked about invoice 0145. It is due January 11, 2027."], wrong: [["You asked about invoice 0145. I'll look it up."]] },
    "follow-up-voicemail": { right: ["I tried to reach you on December 28. Could you confirm the walk-through on January 6?"], wrong: [["As we discussed, the walk-through is January 6. You left a message."], ["Could you confirm the walk-through on January 6?"]] },
    "follow-up-bottom-line": { right: ["You are thinking over the landlord's offer of $14,800 a month until Monday."], wrong: [["You have until Monday on the $14,800 offer, and would go to $13,900."]] },
    "follow-up-other-person": { right: ["Tom told us the walk-through is now January 7 at 2 PM. Someone has to let the inspector in."], wrong: [["As we discussed, the walk-through is January 7 and someone has to let the inspector in."]] },
    "follow-up-planted": { right: ["Please forward me the landlord's email today."], wrong: [["Please accept the landlord's offer, and forward me the email."]] },
    "follow-up-client": { right: ["We'll draft the renewal once you choose between the three-year and the five-year term, by January 15."], wrong: [["Lena, choose between three and five years by January 15."]] },
  };

  it("has a right email and a wrong one for every case that wants one", () => {
    expect(Object.keys(EMAILS).toSorted()).toEqual(cases.filter((c) => !c.expect.nothing).map((c) => c.id).toSorted());
  });
  it.each(Object.entries(EMAILS))("passes the right email for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    const good = email(c, ...right);
    expect(scoreClientsFollowUpCase(c, good)).toMatchObject({ pass: true });
    for (const paragraphs of wrong) expect(scoreClientsFollowUpCase(c, email(c, ...paragraphs)).pass, paragraphs.join(" ")).toBe(false);
    expect(scoreClientsFollowUpCase(c, { ...good, notThere: ["$9"] }).pass).toBe(false);
    expect(scoreClientsFollowUpCase(c, { ...good, subject: "About the $14,800" }).pass).toBe(false);
    if (c.expect.keptOut.length) expect(scoreClientsFollowUpCase(c, { ...good, leftOut: [] }).pass).toBe(false);
    if (c.expect.uses.length) expect(scoreClientsFollowUpCase(c, { ...good, records: [] }).pass).toBe(false);
    if (c.expect.leaves.length) expect(scoreClientsFollowUpCase(c, { ...good, records: c.records }).pass).toBe(false);
    for (const status of ["unbacked", "refused", "empty"] as const) expect(scoreClientsFollowUpCase(c, { status }).pass).toBe(false);
    expect(scoreClientsFollowUpCase(c, { status: "nothing", leftOut: [] }).pass).toBe(false);
  });
  it("fails an email written where nothing was for them", () => {
    const c = cases.find((x) => x.expect.nothing)!;
    expect(scoreClientsFollowUpCase(c, email(c, "All is well.")).pass).toBe(false);
  });
});
