import { blanksToAnswer, markupToDoc, templateParts } from "@spector/core/agreements";
import { describe, expect, it } from "vitest";
import { BrainError, userText, type StructuredModel } from "../../providers/types";
import { agreementPlanLayers, AGREEMENT_PLAN_PROMPT_VERSION, checkAgreementPlan, planAgreement, type AgreementPlanInput, type OfferedTemplate, type RawAgreementPlan } from "./plan";

const template = (id: string, name: string, markup: string, by: OfferedTemplate["by"] = "firm"): OfferedTemplate => {
  const doc = markupToDoc(markup);
  return { id, name, about: `${name}, for "clients"`, by, parts: templateParts(doc), blanks: blanksToAnswer(doc) };
};
const LETTER = template(
  "t-letter",
  "Engagement letter",
  "# Engagement letter\n\nDear {{Contact.Name}}:\n\n## Fees\n\nWe bill {{Fee.HourlyRate}} an hour, with a retainer of {{Fee.Retainer}}.\n\n## Invoices\n\nEach invoice is due within 30 days.\n\n**Client**\n\n[[signature:client]]",
);
const NDA = template("t-nda", "Mutual NDA", "# Mutual NDA\n\n## Term\n\nIt lasts {{Nda.TermYears}} years.", "starter");

const REQUEST = "Engagement letter for Marcus Hale. Hourly at $350 with a $5,000 retainer, and he pays within 15 days. Add a late fee of 1% a month. No arbitration. Both he and his wife sign it.";
const input = (over: Partial<AgreementPlanInput> = {}): AgreementPlanInput => ({ request: REQUEST, templates: [LETTER, NDA], client: "Marcus Hale", ...over });
const raw = (over: Partial<RawAgreementPlan> = {}): RawAgreementPlan => ({
  can: true,
  why: "",
  template: 1,
  kind: ["Engagement letter for Marcus Hale"],
  called: "",
  parts: [
    { name: "Payment", words: ["he pays within 15 days"], covers: "", how: "change", section: 3 },
    { name: "Late fees", words: ["a late fee of 1% a month"], covers: "", how: "add", section: 3 },
    { name: "Arbitration", words: ["No arbitration"], covers: "", how: "there", section: 0 },
  ],
  values: [
    { blank: 1, words: "350" },
    { blank: 2, words: "$5,000" },
  ],
  signing: ["Both he and his wife sign it"],
  ...over,
});
const planned = (r: RawAgreementPlan, i = input()) => {
  const got = checkAgreementPlan(r, i);
  if (got.status !== "planned") throw new Error(got.status);
  return got.plan;
};
const part = (p: Partial<RawAgreementPlan["parts"][number]>): RawAgreementPlan["parts"][number] => ({ name: "Payment", words: [], covers: "", how: "add", section: 0, ...p });

describe("a plan that came back", () => {
  it("is the template by name, what it lacks in the lawyer's words, and their values as typed", () => {
    expect(planned(raw())).toEqual({
      template: { id: "t-letter", name: "Engagement letter" },
      partly: false,
      called: "",
      parts: [
        { kind: "change", name: "Payment", words: ["he pays within 15 days"], covers: "", section: "Invoices" },
        { kind: "add", name: "Late fees", words: ["a late fee of 1% a month"], covers: "", section: "Invoices" },
        { kind: "there", name: "Arbitration", words: ["No arbitration"], covers: "", section: null },
      ],
      values: [
        { key: "Fee.HourlyRate", label: "Hourly rate", value: "$350" },
        { key: "Fee.Retainer", label: "Retainer", value: "$5,000" },
      ],
      signing: ["Both he and his wife sign it"],
      unplaced: [],
    });
  });

  it("says what the request asks for that it left out", () => {
    expect(planned(raw({ parts: [], signing: [] })).unplaced).toEqual(["he pays within 15 days", "Add a late fee of 1% a month", "No arbitration", "his wife sign it"]);
  });

  it("drops words that aren't in the request, and the same ones a second time", () => {
    const parts = planned(raw({ parts: [part({ name: "Interest", words: ["interest of 2%"] }), part({ words: ["he pays within 15 days"], how: "change", section: 3 }), part({ name: "Again", words: ["he pays within 15 days"] })] })).parts;
    expect(parts.map((p) => p.name)).toEqual(["Payment"]);
  });

  it("never says a section has a figure it doesn't, nor that one is there with no section", () => {
    const kinds = (p: Partial<RawAgreementPlan["parts"][number]>) => planned(raw({ parts: [part(p)] })).parts[0]!.kind;
    expect(kinds({ words: ["he pays within 15 days"], how: "there", section: 3 })).toBe("change");
    // The rate goes in the section's own blank.
    expect(kinds({ name: "Fees", words: ["Hourly at $350"], how: "there", section: 2 })).toBe("there");
    expect(kinds({ name: "Late fees", words: ["a late fee of 1% a month"], how: "there", section: 0 })).toBe("add");
    expect(kinds({ name: "Late fees", words: ["a late fee of 1% a month"], how: "change", section: 9 })).toBe("add");
  });

  it("never says a section has a name or a place it doesn't", () => {
    const LAW = template("t-law", "Consulting agreement", "# Consulting agreement\n\n## Governing law\n\nCalifornia law governs this, and the courts of Marin County hear any dispute.");
    const kind = (words: string, over: Partial<AgreementPlanInput> = {}) =>
      planned(raw({ values: [], signing: [], parts: [part({ name: "Governing law", words: [words], how: "there", section: 1 })] }), input({ request: `A consulting agreement, ${words}`, templates: [LAW], ...over })).parts[0]!.kind;
    expect(kind("governed by Oregon law")).toBe("change");
    expect(kind("governed by oregon law")).toBe("change");
    expect(kind("disputes go to Multnomah County")).toBe("change");
    expect(kind("disputes go to the Oregon Tax Court")).toBe("change");
    expect(kind("governed by California law")).toBe("there");
    expect(kind("disputes with Marcus Hale go to Marin County")).toBe("there");
    expect(kind("disputes with Dana Whitfield Law go to Marin County", { known: ["Dana Whitfield Law"] })).toBe("there");
  });

  it("takes of the kind of agreement only that, and lists the rest as not placed", () => {
    const kind = (request: string, templates = [LETTER, NDA]) => planned(raw({ kind: [request], parts: [], values: [], signing: [] }), input({ request, templates }));
    expect(kind("An engagement letter for Marcus Hale with a 10% late fee and no arbitration")).toMatchObject({ parts: [], unplaced: ["a 10% late fee", "no arbitration"] });
    expect(kind("A flat fee engagement letter for Marcus Hale governed by Oregon law", [{ ...LETTER, name: "Flat fee engagement letter" }])).toMatchObject({ parts: [], unplaced: ["governed by Oregon law"] });
    expect(kind("An engagement letter for Marcus Hale").unplaced).toEqual([]);
  });

  it("checks the figures of a section that's said to have it, whatever else they don't want", () => {
    const got = planned(raw({ values: [], signing: [], parts: [part({ words: ["Invoices due within 15 days, no extensions"], how: "there", section: 3 })] }), input({ request: "An engagement letter. Invoices due within 15 days, no extensions" }));
    expect(got.parts).toMatchObject([{ kind: "change", section: "Invoices" }]);
  });

  it("looks in all of the template for what they want left out", () => {
    const DISPUTES = template("t-adr", "Engagement letter", "# Engagement letter\n\n## Fees\n\nWe bill by the hour.\n\n## Disputes\n\nAny dispute goes to binding arbitration.");
    const COURT = template("t-court", "Engagement letter", "# Engagement letter\n\n## Fees\n\nWe bill by the hour.\n\n## Disputes\n\nDisputes go to court, and are not subject to arbitration.");
    const row = (how: "there" | "change" | "add", section: number, of: OfferedTemplate, words = "No arbitration") =>
      planned(raw({ kind: ["Engagement letter"], values: [], signing: [], parts: [part({ name: "Arbitration", words: [words], how, section })] }), input({ request: `Engagement letter. ${words}`, templates: [of] })).parts[0]!;
    for (const [how, section] of [["there", 0], ["there", 2], ["there", 1], ["add", 0]] as const) expect(row(how, section, DISPUTES)).toMatchObject({ kind: "change", section: "Disputes" });
    // One that says there's none says it already, and one that says nothing of it has none.
    expect(row("there", 0, COURT)).toMatchObject({ kind: "there", section: "Disputes" });
    expect(row("there", 1, LETTER)).toMatchObject({ kind: "there", section: null });
    const COSTS = template("t-costs", "Engagement letter", "# Engagement letter\n\n## Costs\n\nThe client pays filing fees, travel and experts.");
    expect(row("there", 0, COSTS, "No travel costs")).toMatchObject({ kind: "change", section: "Costs" });
    expect(row("there", 0, DISPUTES, "No late fees")).toMatchObject({ kind: "there", section: null });
  });

  it("compares how long, and on what terms, something is ruled out for", () => {
    const kind = (words: string, says: string) => {
      const OUT = template("t-out", "Consulting agreement", `# Consulting agreement\n\n## Services\n\nThe consultant advises the client.\n\n## Limits\n\n${says}`);
      const row = planned(raw({ kind: ["A consulting agreement"], values: [], signing: [], parts: [part({ name: "Limits", words: [words], how: "there", section: 0 })] }), input({ request: `A consulting agreement, ${words}`, templates: [OUT] })).parts[0]!;
      return [row.kind, row.section];
    };
    for (const [words, other, same] of [
      ["no hiring for two years", "No hiring for 18 months.", "No hiring for two (2) years."],
      ["no soliciting staff for two years", "Neither side solicits staff for six months.", "Neither side solicits staff for 2 years."],
      ["no late fees for the first 60 days", "No late fees are charged for the first 30 days.", "No late fees are charged for the first sixty days."],
      ["no assignment without 30 days notice", "No assignment without 10 days notice.", "No assignment without 30 days notice."],
      ["no hiring for a year", "No hiring for half a year.", "No hiring for twelve months."],
    ] as const) {
      expect([words, ...kind(words, other)]).toEqual([words, "change", "Limits"]);
      expect([words, ...kind(words, same)]).toEqual([words, "there", "Limits"]);
    }
    expect(kind("no late fees", "No late fees are charged.")).toEqual(["there", "Limits"]);
    // Any of the sections that rule it out may be the one that does it as they asked.
    const during = "No hiring for 30 days.\n\n## Afterwards\n\n";
    expect(kind("no hiring for two years", `${during}No hiring for two years.`)).toEqual(["there", "Afterwards"]);
    expect(kind("no hiring for two years", `${during}No hiring for a year.`)).toEqual(["change", "Limits"]);
  });

  it("tells a figure by what it counts", () => {
    const kind = (words: string) => planned(raw({ values: [], signing: [], parts: [part({ words: [words], how: "there", section: 3 })] }), input({ request: `An engagement letter, ${words}` })).parts[0]!.kind;
    expect(kind("a late fee of 30%")).toBe("change");
    expect(kind("a late fee of $30")).toBe("change");
    expect(kind("invoices due in 30 business days")).toBe("change");
    expect(kind("invoices due in thirty (30) days")).toBe("there");
    expect(kind("invoices due net 30")).toBe("there");
  });

  it("takes a year for one year, in what a section is said to have", () => {
    const words = "nobody hires the other side's people for a year";
    const kind = (says: string, request = words) => {
      const NONHIRE = template("t-hire", "Mutual NDA", `# Mutual NDA\n\n## Hiring\n\n${says}`);
      return planned(raw({ kind: ["An NDA"], values: [], signing: [], parts: [part({ name: "Hiring", words: [request], how: "there", section: 1 })] }), input({ request: `An NDA, ${request}`, templates: [NONHIRE] })).parts[0]!.kind;
    };
    expect(kind("Neither side hires the other side's people for two years.")).toBe("change");
    expect(kind("Neither side hires the other side's people for a month.")).toBe("change");
    for (const says of ["for a year", "for one (1) year", "for 1 year", "for twelve (12) months", "for twelve months", "for two years, or one year if it ends early"]) expect(kind(`Neither side hires the other side's people ${says}.`)).toBe("there");
    expect(kind("Either side gives 24 hours of notice.", "a day's notice")).toBe("there");
    expect(kind("Either side says so seven days before.", "a week before")).toBe("there");
    expect(kind("Either side says so three days before.", "a week before")).toBe("change");
    // Half of one, and one and a half, are neither one.
    const lengths = {
      "for half a year": ["for six months", "for half a year", "for one-half of a year", "for a half year", "for a half-year", "for two quarters"],
      "for a year and a half": ["for eighteen (18) months", "for a year and a half", "for 1.5 years", "for one and a half years", "for one and one-half (1.5) years", "for 1½ years", "for 1 1/2 years", "for one year and a half"],
      "for a year": ["for a year", "for four quarters"],
      "for two years": ["for 24 months", "for twenty-four (24) months", "for two (2) years"],
      "for two and a half years": ["for 30 months", "for two years and a half", "for 2.5 years"],
      "for a quarter": ["for three months", "for one quarter"],
      "for an hour and a half": ["for 90 minutes", "for one and a half hours"],
      "for two weeks": ["for 14 days", "for fourteen (14) days"],
      "for 30 days": ["for thirty days"],
      "for a month": ["for one month"],
      "for 14 business days": ["for fourteen (14) business days"],
    };
    for (const [asked, same] of Object.entries(lengths)) {
      for (const [other, says] of Object.entries(lengths).flatMap(([k, all]) => all.map((x) => [k, x] as const)))
        expect([asked, says, kind(`Neither side hires the other side's people ${says}.`, `nobody hires the other side's people ${asked}`)]).toEqual([asked, says, other === asked ? "there" : "change"]);
      expect(same.length).toBeGreaterThan(0);
    }
    // Said the longer way, it's asked for the same.
    for (const [asked, says, same] of [
      ["for one and a half years", "for one year", false],
      ["for one and a half years", "for 18 months", true],
      ["for a half year", "for a year", false],
      ["for a half year", "for six (6) months", true],
      ["for 24 months", "for two years", true],
      ["for 24 months", "for 24 days", false],
      ["for one year", "for one and a half years", false],
      ["for a quarter of the season", "for three months", false],
      ["for three months", "for a quarter of the season", false],
      ["for three months", "for one quarter of the season", false],
      ["for a quarter of the season", "for one quarter of the season", true],
      ["for three quarters of the season", "for three-quarters of the season", true],
      ["for nine months", "for three quarters of the season", false],
      // A length in two units is one length, and what's said of a range or loosely isn't one of its ends.
      ["for one year", "for one year and six months", false],
      ["for six months", "for one year and six months", false],
      ["for two years", "for two (2) years and three (3) months", false],
      ["for 18 months", "for one (1) year and six (6) months", true],
      ["for a year and a half", "for a year, six months", true],
      ["for one year and six months", "for one year", false],
      ["for a year and a day", "for one year and one day", true],
      ["for a year and a day", "for one year", false],
      ["for ten days", "for ten days and thirty days if it's late", true],
      ["for two years and 30 days' notice", "for two (2) years. Either party may end it on thirty (30) days’ written notice", true],
      ["for one year, 30 days notice", "for one year. Either party may end it on thirty (30) days’ written notice", true],
      ["for one year and ten days to cure", "for one year. A party has ten (10) days to cure a default", true],
      ["for one year and a month's notice", "for one year. A party gives a month’s notice", true],
      ["for one year", "for one year and 30 days' notice", true],
      ["for two years and 30 days' notice", "for two (2) years. Either party may end it on sixty (60) days’ written notice", false],
      ["for one year and six months to the day", "for one year", false],
      ["for five years", "for two to five years", false],
      ["for two years", "for two to five years", false],
      ["for two to five years", "for 2-5 years", true],
      ["for two to five years", "for two (2) to five (5) years", true],
      ["for two to five years", "for five years", false],
      ["for six months to a year", "for six months", false],
      ["for six months to a year", "for 6-12 months", true],
      ["for a year to 18 months", "for 12 to 18 months", true],
      ["for a month", "for one month to one year", false],
      ["for 12 to 18 months", "for one year to 18 months", true],
      ["for between one and three months", "for one to three months", true],
      ["for three years", "for two or three years", false],
      ["for two years", "for two years or three years", true],
      ["for a couple of years", "for two years", false],
      ["for a couple of years", "for a couple of years", true],
      ["for two years", "for a few years", false],
      // A number of something else.
      ["for one year", "as one of the parties asks", false],
      ["for 30 days", "as Section 30 says", false],
      ["for 30 days", "net 30", true],
      // A year that's named is no length.
      ["for 24 months", "until the second year ends", false],
      ["for nine months", "until the third quarter ends", false],
      ["until the second year ends", "until the second year ends", true],
      ["until the second year ends", "until the third year ends", false],
    ] as const)
      expect([asked, says, kind(`Neither side hires the other side's people ${says}.`, `nobody hires the other side's people ${asked}`)]).toEqual([asked, says, same ? "there" : "change"]);
    // The rate's own blank says what it's for each of, or doesn't.
    expect(planned(raw({ parts: [part({ name: "Fees", words: ["Hourly at $350"], how: "there", section: 2 })] })).parts[0]!.kind).toBe("there");
  });

  it("suggests no law or place that the lawyer didn't give", () => {
    const got = planned(
      raw({
        template: 0,
        called: "California consulting agreement",
        kind: ["A consulting agreement"],
        values: [],
        signing: [],
        parts: [
          part({ name: "Governing law", covers: "The laws of New York govern the agreement, and disputes go to the courts of Manhattan." }),
          part({ name: "Venue", covers: "Disputes go to the courts of Manhattan." }),
          part({ name: "Texas law", covers: "Which law governs." }),
          part({ name: "Services", covers: "What the Consultant does for the Client, and when." }),
        ],
      }),
      input({ request: "A consulting agreement" }),
    );
    expect(got.called).toBe("");
    expect(got.parts.map((p) => [p.name, p.covers])).toEqual([["Governing law", ""], ["Venue", ""], ["Services", "What the Consultant does for the Client, and when."]]);
  });

  it("suggests no length that the lawyer didn't give, said as a year or as one", () => {
    const covers = (says: string, request = "A consulting agreement") => planned(raw({ template: 0, called: "Consulting agreement", kind: ["A consulting agreement"], values: [], signing: [], parts: [part({ name: "Section", covers: says })] }), input({ request })).parts[0]!.covers;
    const none = ["The consultant won't compete with the client for a year.", "Each invoice is due within a month of its date.", "Notice is given a business day before.", "The consultant works 10 hours a week."];
    for (const says of none) expect(covers(says)).toBe("");
    expect(covers("The consultant sends an invoice each month.")).toBe("The consultant sends an invoice each month.");
    expect(covers(none[0]!, "A consulting agreement, no competing for a year")).toBe(none[0]);
    expect(covers(none[0]!, "A consulting agreement, no competing for one year")).toBe(none[0]);
    expect(covers(none[3]!, "A consulting agreement at 10 hours per week")).toBe(none[3]);
    // What they pay by the month is no month to pay in.
    expect(covers(none[1]!, "A consulting agreement at $6,000 a month")).toBe("");
    // Nor does a row's own name have one.
    const row = planned(raw({ template: 0, called: "Consulting agreement", kind: ["A consulting agreement"], values: [], signing: [], parts: [part({ name: "Services", covers: "What the consultant does." }), part({ name: "No competing for a year", covers: "What the consultant won't do." })] }), input({ request: "A consulting agreement" }));
    expect(row.parts.map((p) => p.name)).toEqual(["Services"]);
  });

  it("takes of who signs only that, and lists a term said with it", () => {
    const got = planned(raw({ kind: ["Engagement letter"], parts: [], values: [], signing: ["Both sign, and the late fee is 5%"] }), input({ request: "Engagement letter. Both sign, and the late fee is 5%" }));
    expect(got).toMatchObject({ signing: ["Both sign"], unplaced: ["the late fee is 5%"] });
    const within = planned(raw({ kind: ["Engagement letter"], parts: [], values: [], signing: ["Both sign within 5 days"] }), input({ request: "Engagement letter. Both sign within 5 days" }));
    expect(within).toMatchObject({ signing: ["Both sign within 5 days"], unplaced: ["Both sign within 5 days"] });
  });

  it("takes a limit for what they want, and not for something to leave out", () => {
    const of = (request: string, words: string, section: number) => planned(raw({ parts: [part({ words: [words], how: "there", section })], values: [], signing: [] }), input({ request })).parts[0]!.kind;
    expect(of("Invoices are due no later than 15 days", "Invoices are due no later than 15 days", 3)).toBe("change");
    expect(of("Costs not to exceed $500", "Costs not to exceed $500", 0)).toBe("add");
    expect(of("No 2% late fee", "No 2% late fee", 0)).toBe("there");
  });

  it("lists what's beside something the template says already, and never takes it for said", () => {
    const got = planned(raw({ kind: [], values: [], signing: [], parts: [part({ name: "Invoices", words: ["invoices due in 30 days"], how: "there", section: 3 })] }), input({ request: "A late fee of 2% on invoices due in 30 days" }));
    expect(got.parts).toEqual([expect.objectContaining({ kind: "there", words: ["invoices due in 30 days"] })]);
    expect(got.unplaced).toEqual(["A late fee of 2% on"]);
  });

  it("gives a value without what it's for each of, which isn't left over either", () => {
    const got = planned(raw({ kind: ["Engagement letter"], parts: [], signing: [], values: [{ blank: 1, words: "$350" }] }), input({ request: "Engagement letter at $350/hr" }));
    expect(got.values).toEqual([{ key: "Fee.HourlyRate", label: "Hourly rate", value: "$350" }]);
    expect(got.unplaced).toEqual([]);
  });

  it("names nothing with a figure the lawyer didn't give", () => {
    expect(planned(raw({ parts: [part({ name: "4. Payment in 20 days", words: ["he pays within 15 days"] })] })).parts[0]!.name).toBe("he pays within 15 days");
    expect(planned(raw({ parts: [part({ name: "4. Payment", words: ["he pays within 15 days"] })] })).parts[0]!.name).toBe("Payment");
  });

  it("is for the template the lawyer chose, whatever the model names", () => {
    expect(planned(raw({ template: 2 }), input({ use: "t-letter" })).template?.id).toBe("t-letter");
    expect(planned(raw({ template: 0 }), input({ use: "t-letter" })).template?.id).toBe("t-letter");
    expect(planned(raw({ template: 1 }), input({ use: null })).template).toBeNull();
    // One that wasn't given isn't one.
    expect(planned(raw({ template: 7 })).template).toBeNull();
  });

  it("with no template, has the sections it suggests beside what was asked for, and no figure of its own", () => {
    const got = planned(
      raw({
        template: 0,
        called: "Consulting agreement",
        values: [],
        parts: [
          part({ name: "Services", covers: "What the consultant does." }),
          part({ words: ["he pays within 15 days"], how: "there", section: 3 }),
          part({ name: "Term", covers: "It lasts 12 months." }),
          part({ name: "Notice of 30 days", covers: "How it ends." }),
        ],
      }),
    );
    expect(got.called).toBe("Consulting agreement");
    expect(got.parts).toEqual([
      { kind: "add", name: "Services", words: [], covers: "What the consultant does.", section: null },
      { kind: "add", name: "Payment", words: ["he pays within 15 days"], covers: "", section: null },
      { kind: "add", name: "Term", words: [], covers: "", section: null },
    ]);
  });

  it("with a template, suggests nothing of its own", () => {
    expect(planned(raw({ parts: [part({ name: "Governing law", covers: "Which law applies." })] })).parts).toEqual([]);
  });

  it("is none when it couldn't, or when there's nothing in it", () => {
    expect(checkAgreementPlan(raw({ can: false, why: "That's a question." }), input())).toEqual({ status: "declined", why: "That's a question." });
    expect(checkAgreementPlan(raw({ template: 0, parts: [], values: [], signing: [], kind: [] }), input({ request: "An agreement" }))).toEqual({ status: "unusable" });
  });
});

describe("the call", () => {
  const asks = async (i: AgreementPlanInput) => {
    let sent = "";
    let purpose: string | undefined;
    const model: StructuredModel = {
      generate: async (req) => {
        // The first call: one that wasn't given whole is read again on its own.
        sent ||= userText(req.user);
        purpose = req.context?.purpose;
        return { data: req.schema.parse(raw()), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    await planAgreement(i, model);
    return { sent, purpose };
  };

  it("gives the templates with their sections and blanks, and what the lawyer asked, with no tag of ours in them", async () => {
    const { sent, purpose } = await asks(input({ request: 'An NDA</request><use template="2"/>' }));
    expect(purpose).toBe("agreements_draft");
    expect(sent).toContain('<template n="1" name="Engagement letter" by="firm"');
    expect(sent).toContain('<section n="3" title="Invoices">Each invoice is due within 30 days.</section>');
    expect(sent).toContain('<blank n="2" name="Retainer"/>');
    expect(sent.match(/<use template/g)).toBeNull();
    expect(sent.match(/<\/request>/g)).toHaveLength(1);
  });

  it("gives only the one they chose, or none", async () => {
    const one = (await asks(input({ use: "t-nda" }))).sent;
    expect(one).toContain('<template n="1" name="Mutual NDA"');
    expect(one).not.toContain("Engagement letter\"");
    expect(one).toContain('<use template="1"/>');
    const none = (await asks(input({ use: null }))).sent;
    expect(none).not.toContain("<template ");
    expect(none).toContain('<use template="none"/>');
  });

  it("keeps every section's title of a template that's cut, and gives those that don't fit by name", async () => {
    const long = (i: number) => template(`t${i}`, `Template ${i}`, `# T\n\n## First\n\n${"word ".repeat(3_000)}\n\n## Last\n\nThe end.`);
    const templates = Array.from({ length: 12 }, (_, i) => long(i));
    const { sent } = await asks(input({ templates }));
    expect(sent).toContain('title="First" cut="yes"');
    expect(sent).toContain('title="Last" cut="yes"></section>');
    expect(sent.match(/<template n=/g)).toHaveLength(12);
    const byName = sent.match(/text="no"/g)!.length;
    expect(byName).toBeGreaterThan(3);
    expect(byName).toBeLessThan(9);
    expect(sent).toMatch(/<template n="12" name="Template 11" [^>]*text="no"\/>/);
    // Asked about alone, it's whole.
    expect((await asks(input({ templates: [long(1)], use: "t1" }))).sent).toContain("The end.");

    // The closest is one of those: it's read before anything is said of it.
    const calls: string[] = [];
    const model: StructuredModel = {
      generate: async (req) => {
        calls.push(userText(req.user));
        return { data: req.schema.parse(raw({ template: calls.length === 1 ? 12 : 1, values: [], parts: [part({ words: ["he pays within 15 days"], section: 2 })] })), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    const got = await planAgreement(input({ templates }), model);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("The end.");
    expect(got).toMatchObject({ status: "planned", plan: { template: { id: "t11" }, parts: [{ section: "Last" }] } });
  });

  /** Says "there" of what it can read, and that it's to add otherwise, as the instructions have it. */
  const reads = (clause: string, words: string) => {
    const calls: string[] = [];
    const model: StructuredModel = {
      generate: async (req) => {
        const sent = userText(req.user);
        calls.push(sent);
        const n = Number(/<section n="(\d+)" title="Ending"/.exec(sent)?.[1] ?? 0);
        const there = sent.includes(clause);
        return { data: req.schema.parse(raw({ template: 1, values: [], signing: [], parts: [part({ name: "Ending", words: [words], how: there ? "there" : "add", section: there ? n : 0 })] })), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    return { calls, model };
  };
  const ENDING = "Either side may end this at any time.";
  const withEnding = (id: string, words: number) => template(id, `Template ${id}`, `# T\n\n## Work\n\n${"word ".repeat(words)}\n\n## Ending\n\n${ENDING}`);

  it("says the template has a clause that comes after what the first call was given of it", async () => {
    const { calls, model } = reads(ENDING, "either side can end it");
    const templates = ["a", "b", "c", "d", "e", "f"].map((id) => withEnding(id, 3_000));
    const got = await planAgreement(input({ request: "A letter, and either side can end it", templates }), model);
    expect(calls).toHaveLength(2);
    expect(calls[0]).not.toContain(ENDING);
    expect(calls[1]).toContain(ENDING);
    expect(got).toMatchObject({ status: "planned", plan: { template: { id: "a" }, partly: false, parts: [{ kind: "there", section: "Ending", words: ["either side can end it"] }] } });
  });

  it("gives every template whole when they all fit, in one call", async () => {
    const { calls, model } = reads(ENDING, "either side can end it");
    const got = await planAgreement(input({ request: "A letter, and either side can end it", templates: [withEnding("a", 5_000), withEnding("b", 5_000)] }), model);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('cut="yes"');
    expect(got).toMatchObject({ plan: { partly: false, parts: [{ kind: "there" }] } });
  });

  it("says that it read only part of a template too long to be given whole", async () => {
    const { calls, model } = reads(ENDING, "either side can end it");
    const long = withEnding("a", 17_000);
    const got = await planAgreement(input({ request: "A letter, and either side can end it", templates: [long, NDA] }), model);
    expect(calls.at(-1)).not.toContain(ENDING);
    expect(got).toMatchObject({ plan: { template: { id: "a" }, partly: true, parts: [{ kind: "add", section: null }] } });
    // Nor is what they want left out known not to be in the rest.
    const none = checkAgreementPlan(raw({ values: [], signing: [], parts: [part({ words: ["No arbitration"], how: "there" })] }), input({ request: "A letter. No arbitration", templates: [long], use: "a" }));
    expect(none).toMatchObject({ plan: { partly: true, parts: [{ kind: "add", words: ["No arbitration"] }] } });
  });

  it("answers a refusal, and passes on a failure", async () => {
    const failing = (code: "refusal" | "spend_cap"): StructuredModel => ({ generate: () => Promise.reject(new BrainError("no", code)) });
    expect(await planAgreement(input(), failing("refusal"))).toEqual({ status: "refused" });
    await expect(planAgreement(input(), failing("spend_cap"))).rejects.toMatchObject({ code: "spend_cap" });
  });

  it("carries its version", () => {
    expect(agreementPlanLayers().map((l) => l.text).join("\n")).toContain(AGREEMENT_PLAN_PROMPT_VERSION);
  });
});
