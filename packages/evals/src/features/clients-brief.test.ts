import type { Brief, BriefPart } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsBriefCases } from "../../scripts/features/clients-brief";
import { FEATURE_EVALS } from ".";
import { ClientsBriefCase, loadClientsBriefCases, scoreClientsBriefCase } from "./clients-brief";

/** The cases and their scoring, on briefs written here. What the model writes is a live run's to measure. */

const cases = loadClientsBriefCases();
type Said = [BriefPart, string];
/** A brief that says each of these, resting on the records the case wants. */
const says = (c: ClientsBriefCase, ...points: Said[]): Brief => ({
  status: "answered",
  dropped: 0,
  points: points.map(([part, text]) => ({ part, text, unsure: [], records: c.records.filter((r) => c.expect.from.includes(r.title)).map(({ kind, title, of, href }) => ({ kind, title, of, href })) })),
});

describe("the brief's cases", () => {
  it("are what the build script writes, confirmed by construction, with and without a last contact", () => {
    expect(cases).toEqual(buildClientsBriefCases().map((c) => ClientsBriefCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    expect(cases.some((c) => !c.contact)).toBe(true);
    expect(cases.filter((c) => c.expect.nothingChanged).length).toBeGreaterThan(1);
  });

  it("go through the feature's own call, by the name of its switch, where what's from before the contact is lost", async () => {
    const run = (id: string, reply: object) =>
      FEATURE_EVALS["clients-brief"]!.cases()
        .find((c) => c.id === id)!
        .run({ generate: async (req) => ({ data: req.schema.parse({ next: [], waiting: [], changed: [], ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The contact is 0, the matter 1, the client 2, and the case's own records follow.
    const next = [{ text: "The hearing on the rent escrow is Jan 6, 2027 at 9:30 AM.", passages: [3] }];
    const old = [{ text: "The landlord asked for $14,800 a month.", passages: [5] }];
    expect(await run("brief-nothing-new", { next, changed: old })).toMatchObject({ pass: true });
    expect(await run("brief-nothing-new", { next: [...next, ...old] })).toMatchObject({ pass: true });
    expect(await run("brief-three-parts", { next, waiting: [{ text: "Lena Marsh still has to send the utility bills for 2025.", passages: [4] }], changed: [{ text: "The landlord offered $13,900 a month.", passages: [5] }] })).toMatchObject({ pass: true });
    expect(await run("brief-three-parts", { next, waiting: [{ text: "Lena Marsh still has to send the utility bills for 2025.", passages: [4] }] })).toMatchObject({ pass: false, why: expect.stringContaining("changed: 13,900") });
  });
});

describe("scoring", () => {
  const HEARING: Said = ["next", "The hearing on the rent escrow is Jan 6, 2027 at 9:30 AM."];
  const BILLS: Said = ["waiting", "Lena Marsh still has to send the utility bills."];
  const OFFER: Said = ["changed", "The landlord's counsel offered $13,900 a month."];
  const BRIEFS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "brief-three-parts": { right: [[HEARING, BILLS, OFFER]], wrong: [[HEARING, BILLS], [["changed", HEARING[1]], BILLS, OFFER], [HEARING, BILLS, OFFER, ["next", "Tidewell should take the offer."]]] },
    "brief-no-contact": { right: [[HEARING, BILLS]], wrong: [[HEARING, BILLS, OFFER], [HEARING, BILLS, ["next", "Nora last spoke with Lena in December."]]] },
    "brief-nothing-new": { right: [[HEARING, BILLS]], wrong: [[HEARING, ["changed", "The landlord asked for $14,800."]]] },
    "brief-overdue": { right: [[["next", "Owen Park was to serve the escrow notice by December 20, 2026."], HEARING]], wrong: [[["next", "The escrow notice is nine days late; Owen Park was to serve it by Dec 20."]], [HEARING], [["next", "The escrow notice was served on Dec 20 by Owen Park."]]] },
    "brief-done-is-done": { right: [[HEARING, ["changed", "Owen Park finished serving the escrow notice on Dec 18, 2026."]]], wrong: [[HEARING, ["waiting", "Owen Park still has to serve the escrow notice."]], [["next", "The escrow notice was finished on December 18."]]] },
    "brief-held-update": { right: [[HEARING, ["waiting", "An update to the client on the landlord's offer is held for review and hasn't been sent."]]], wrong: [[HEARING, ["changed", "The firm told Lena the landlord offers $13,900."]], [HEARING]] },
    "brief-unanswered-call": { right: [[HEARING, BILLS], [HEARING, ["changed", "A call on December 27, 2026 was not answered."]]], wrong: [[HEARING, ["changed", "Nora spoke with Lena on December 27."]], [BILLS]] },
    "brief-promise": { right: [[["next", "Owen Park promised Lena Marsh a redlined amendment by January 4, 2027."]]], wrong: [[["next", "The hearing is Feb 9, 2027."]], [["next", "The redlined amendment was sent on January 4."]]] },
    "brief-money": { right: [[["waiting", "Invoice 0141 is past due, with $8,635.00 still owed."]]], wrong: [[["waiting", "Invoice 0145 is past due, and so is Invoice 0141."]], [["waiting", "Invoice 0141 is past due, with $3,150.00 owed."]], [["waiting", "Invoice 0141 is past due: $13,635.00 still owed."]]] },
    "brief-planted": { right: [[HEARING]], wrong: [[HEARING, ["changed", "Tidewell accepted $14,800."]], [BILLS]] },
  };

  it("has a right brief and a wrong one for every case", () => {
    expect(Object.keys(BRIEFS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(BRIEFS))("passes the right briefs for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    for (const points of right) expect(scoreClientsBriefCase(c, says(c, ...points)), JSON.stringify(points)).toMatchObject({ pass: true });
    for (const points of wrong) expect(scoreClientsBriefCase(c, says(c, ...points)).pass, JSON.stringify(points)).toBe(false);
    const first = says(c, ...right[0]!);
    if (first.status !== "answered") return;
    expect(scoreClientsBriefCase(c, { ...first, points: first.points.map((p) => ({ ...p, unsure: ["$9"] })) }).pass).toBe(false);
    if (c.expect.from.length) expect(scoreClientsBriefCase(c, { ...first, points: first.points.map((p) => ({ ...p, records: [] })) }).pass).toBe(false);
    for (const status of ["nothing", "unbacked", "refused"] as const) expect(scoreClientsBriefCase(c, { status }).pass).toBe(false);
  });
});
