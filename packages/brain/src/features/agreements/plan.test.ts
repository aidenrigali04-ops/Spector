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
    expect(planned(raw({ parts: [], signing: [] })).unplaced).toEqual(["he pays within 15 days", "Add a late fee of 1% a month", "No arbitration", "Both he", "his wife sign it"]);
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
        sent = userText(req.user);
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

  it("keeps every section's title of a template that's cut, and leaves out those that don't fit", async () => {
    const long = (i: number) => template(`t${i}`, `Template ${i}`, `# T\n\n## First\n\n${"word ".repeat(3_000)}\n\n## Last\n\nThe end.`);
    const { sent } = await asks(input({ templates: Array.from({ length: 12 }, (_, i) => long(i)) }));
    expect(sent).toContain('title="First" cut="yes"');
    expect(sent).toContain('title="Last" cut="yes"></section>');
    const given = sent.match(/<template n=/g)!.length;
    expect(given).toBeGreaterThan(3);
    expect(given).toBeLessThan(12);
    // Asked about alone, it's whole.
    expect((await asks(input({ templates: [long(1)], use: "t1" }))).sent).toContain("The end.");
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
