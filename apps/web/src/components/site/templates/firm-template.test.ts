import { AGREEMENT_ACTIONS, fieldsIn, markupToDoc, VARIABLE_KEY, variablesIn, walk } from "@spector/core/agreements";
import { describe, expect, it } from "vitest";
import { exampleOf, findTemplate, sheetOf, signable, TEMPLATES } from "./catalog";
import { firmTemplate } from "./firm-template";

/** What the editor would show, one line a block, with fields and variables as they're written. */
const shown = (markup: string) =>
  markupToDoc(markup)
    .content.map((b) => [...walk(b)].map((n) => (n.type === "text" ? n.text : n.type === "agreementVariable" ? `{{${String(n.attrs?.key)}}}` : n.type === "agreementField" ? `[${String(n.attrs?.kind)} ${String(n.attrs?.role)}]` : n.type === "hardBreak" ? " / " : "")).join(""))
    .join("\n");

const SENT = TEMPLATES.filter((t) => signable(t, sheetOf(t)));

describe("a template carried into the firm's agreements", () => {
  it.each(SENT.map((t) => [t.slug, t] as const))("%s: everyone who signs has a place to", (_, t) => {
    for (const values of [{}, exampleOf(sheetOf(t))]) {
      const made = firmTemplate(t, values);
      const read = AGREEMENT_ACTIONS.create_agreement_template.input.safeParse(made);
      expect(read.success, JSON.stringify(read.error?.issues)).toBe(true);
      const doc = markupToDoc(made.markup);
      const fields = fieldsIn(doc);
      const roles = made.roles.map((r) => r.key);
      expect([...new Set(fields.map((f) => f.role))].filter((r) => !roles.includes(r))).toEqual([]);
      for (const r of roles) expect(fields.filter((f) => f.role === r).map((f) => f.kind), r).toEqual(expect.arrayContaining(["signature", "date"]));
      expect(variablesIn(doc).filter((v) => !VARIABLE_KEY.test(v))).toEqual([]);
      // Nothing left over that should have been a mark, a field or a variable.
      const words = [...walk(doc)].flatMap((n) => (n.type === "text" ? [n.text ?? ""] : []));
      expect(words.filter((w) => /\*\*|\[\[|\]\]|\{\{|\}\}|^#{1,3} /.test(w))).toEqual([]);
      if (Object.keys(values).length) expect(variablesIn(doc)).toEqual([]);
    }
  });

  it("keeps the answers, and asks for what was left empty", () => {
    const t = findTemplate("mutual-nda")!;
    const { markup, roles, category } = firmTemplate(t, { a: "Harbor & Pine LLC" });
    expect(category).toBe("confidentiality");
    expect(roles).toEqual([
      { key: "first_side", label: "First side", kind: "signer" },
      { key: "second_side", label: "Second side", kind: "signer" },
    ]);
    expect(shown(markup)).toContain("It is between Harbor & Pine LLC,");
    expect(markup).toContain("{{Terms.StartDate}}");
    expect(markup).toContain("**Harbor & Pine LLC**\n\n[[signature:first_side]]\n\nName: [[name:first_side]]");
  });

  it("fills a law office's own paperwork from the client's record", () => {
    const { markup } = firmTemplate(findTemplate("engagement-letter-hourly")!, {});
    for (const key of ["Client.Name", "Client.Address", "Firm.Name", "Lawyer.Name", "Agreement.Date"]) expect(markup).toContain(`{{${key}}}`);
  });

  it("doesn't let what someone typed turn into markup", () => {
    const { markup, roles } = firmTemplate(findTemplate("mutual-nda")!, { a: "**Bold** [[signature:thief]] {{Client.Name}}", b: "# One\n\n\n- two" });
    const doc = markupToDoc(markup);
    expect(fieldsIn(doc).every((f) => roles.some((r) => r.key === f.role))).toBe(true);
    expect(variablesIn(doc)).not.toContain("Client.Name");
    expect(doc.content.filter((b) => b.type === "heading" && b.attrs?.level === 1)).toHaveLength(1);
  });
});
