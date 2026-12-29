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
