import { describe, expect, it } from "vitest";
import { checkAgreementBody, findBlock, insertField, insertMarkup, MAX_BODY_BYTES, replaceInBody, timesInBody } from "./body";
import { cleanChoices, DEFAULT_CHOICES, fieldsIn, MAX_CHOICES, newFieldAttrs } from "./fields";
import { docToMarkup, markupToDoc, type PMDoc } from "./markup";

const doc = (markup: string): PMDoc => markupToDoc(markup);

describe("checking a body", () => {
  it("keeps what the page draws, and only each node's own attributes and marks", () => {
    const r = checkAgreementBody({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 9, id: "x" }, content: [{ type: "text", text: "Title" }] },
        {
          type: "paragraph",
          attrs: { textAlign: "center" },
          content: [
            { type: "text", text: "Hello ", marks: [{ type: "bold" }, { type: "link", attrs: { href: "javascript:alert(1)" } }] },
            { type: "agreementVariable", attrs: { key: "Client.Name", onclick: "x" } },
            { type: "text", text: "" },
          ],
        },
      ],
    });
    expect(r).toEqual({
      ok: true,
      doc: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Hello ", marks: [{ type: "bold" }] },
              { type: "agreementVariable", attrs: { key: "Client.Name" } },
            ],
          },
        ],
      },
    });
  });

  it("refuses what an agreement can't hold, in words", () => {
    expect(checkAgreementBody({ type: "doc", content: [{ type: "image", attrs: { src: "x" } }] })).toEqual({
      ok: false,
      reason: "An agreement can't hold a image.",
    });
    expect(checkAgreementBody({ type: "doc", content: [{ type: "paragraph", content: [{ type: "agreementVariable", attrs: { key: "nope" } }] }] }))
      .toMatchObject({ ok: false });
    expect(checkAgreementBody({ type: "doc", content: [{ type: "paragraph", content: [{ type: "agreementField", attrs: { kind: "stamp", role: "client" } }] }] }))
      .toMatchObject({ ok: false, reason: '"stamp" isn\'t a kind of field.' });
    expect(checkAgreementBody({ type: "doc", content: [{ type: "paragraph", content: [{ type: "agreementField", attrs: { kind: "date", role: "Client!" } }] }] }))
      .toMatchObject({ ok: false });
    expect(checkAgreementBody("hello")).toMatchObject({ ok: false });
    expect(checkAgreementBody({ type: "paragraph" })).toMatchObject({ ok: false });
    expect(checkAgreementBody({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(MAX_BODY_BYTES) }] }] })).toEqual({
      ok: false,
      reason: "The agreement is too long.",
    });
  });

  it("gives a pasted or new field its own id, and keeps one that's already unique", () => {
    const field = (id: string | null) => ({ type: "agreementField", attrs: { id, kind: "signature", role: "client" } });
    const r = checkAgreementBody({ type: "doc", content: [{ type: "paragraph", content: [field("sig-a"), field("sig-a"), field(null), field("Bad Id!")] }] });
    expect(r.ok).toBe(true);
    const ids = fieldsIn((r as { doc: PMDoc }).doc).map((f) => f.id);
    expect(ids[0]).toBe("sig-a");
    expect(new Set(ids).size).toBe(4);
    expect(ids.slice(1)).toEqual(["signature-client-1", "signature-client-2", "signature-client-3"]);
  });

  it("an empty document is one empty paragraph", () => {
    expect(checkAgreementBody({ type: "doc", content: [] })).toEqual({ ok: true, doc: { type: "doc", content: [{ type: "paragraph" }] } });
  });

  it("a starter's body passes as it is", () => {
    const d = doc("# Engagement letter\n\nDear {{Contact.Name}},\n\n- One\n- Two\n\n[[signature:client]] [[date:client]]");
    expect(checkAgreementBody(d)).toEqual({ ok: true, doc: d });
  });
});

describe("changing a body the chat's way", () => {
  const base = doc("# Letter\n\n## Fees\n\nWe bill hourly.\n\n## Signatures\n\n[[signature:client]]");

  it("finds a block by its words, case ignored", () => {
    expect(findBlock(base, "we BILL")).toBe(2);
    expect(findBlock(base, "nothing like it")).toBe(-1);
  });

  it("adds a passage after a block, or after the last words", () => {
    const after = insertMarkup(base, "A retainer of {{Fee.Retainer}} is due.", "we bill hourly");
    expect(after.found).toBe(true);
    expect(after.doc.content[3]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "A retainer of " }, { type: "agreementVariable", attrs: { key: "Fee.Retainer" } }, { type: "text", text: " is due." }],
    });
    // With nowhere named, before the signatures; another signature goes after them.
    const end = insertMarkup(base, "## Notices");
    expect(end.doc.content.map((b) => findBlock({ type: "doc", content: [b] }, "Notices") === 0)).toEqual([false, false, false, true, false, false]);
    expect(insertMarkup(base, "Firm: [[signature:firm]]").doc.content.slice(0, -1)).toEqual(base.content);
    expect(insertMarkup(base, "x", "missing")).toEqual({ doc: base, found: false });
  });

  it("places a field on its own line with the next id for its party", () => {
    const r = insertField(base, { kind: "signature", role: "client", label: "Client" });
    expect(r.found).toBe(true);
    const fields = fieldsIn(r.doc);
    expect(fields.map((f) => f.id)).toEqual(["signature-client-1", "signature-client-2"]);
    expect(r.doc.content.at(-1)!.content![0]).toEqual({ type: "text", text: "Client: " });
    const dated = insertField(base, { kind: "date", role: "firm" }, "signatures");
    expect(fieldsIn(dated.doc).map((f) => [f.kind, f.role])).toEqual([
      ["date", "firm"],
      ["signature", "client"],
    ]);
  });
});

describe("a dropdown's choices", () => {
  it("are tidied: one line each, trimmed, each once whatever its case, at most 25, and none is null", () => {
    expect(cleanChoices(["  Monthly ", "Quarterly", "monthly", "", "   ", 7, "Twice\n a  year"])).toEqual(["Monthly", "Quarterly", "Twice a year"]);
    expect(cleanChoices(["x".repeat(100)])).toEqual(["x".repeat(80)]);
    // Cut by characters: an emoji at the edge stays whole, never half a character the database would refuse.
    expect(cleanChoices([`${"x".repeat(79)}😀 more`])).toEqual([`${"x".repeat(79)}😀`]);
    expect(cleanChoices(Array.from({ length: 40 }, (_, n) => `Choice ${n}`))).toHaveLength(MAX_CHOICES);
    expect(cleanChoices([])).toBeNull();
    expect(cleanChoices(["", " "])).toBeNull();
    expect(cleanChoices("Monthly")).toBeNull();
  });

  it("a new dropdown starts with two to rename; no other kind has any", () => {
    expect(newFieldAttrs("dropdown", "client", "d-1")).toEqual({ id: "d-1", kind: "dropdown", role: "client", required: true, label: null, choices: ["Option 1", "Option 2"] });
    expect(newFieldAttrs("checkbox", "firm", null)).toEqual({ id: null, kind: "checkbox", role: "firm", required: false, label: null, choices: null });
    // Each new field gets its own list, so renaming one dropdown's choices leaves the defaults alone.
    newFieldAttrs("dropdown", "client", "d-2").choices!.push("Option 3");
    expect(DEFAULT_CHOICES).toEqual(["Option 1", "Option 2"]);
  });

  it("are written in markup after = and split by |, and read back as they were", () => {
    const d = doc("[[dropdown:client:Billing=Monthly|Quarterly| Annually ]] [[dropdown?:firm:=Yes|No]] [[dropdown:client:Notes]]");
    expect(fieldsIn(d).map((f) => [f.label, f.choices, f.required])).toEqual([
      ["Billing", ["Monthly", "Quarterly", "Annually"], true],
      [null, ["Yes", "No"], false],
      ["Notes", null, true],
    ]);
    expect(docToMarkup(d)).toBe("[[dropdown:client:Billing=Monthly|Quarterly|Annually]] [[dropdown?:firm:=Yes|No]] [[dropdown:client:Notes]]");
    // A label's = or a choice's | or ] would end it early: they're written as -, / and ).
    const odd = checkAgreementBody({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "agreementField", attrs: { id: "d", kind: "dropdown", role: "client", label: "Split=", choices: ["A|B", "C]"] } }] }],
    });
    expect(odd.ok && docToMarkup(odd.doc)).toBe("[[dropdown:client:Split-=A/B|C)]]");
    // A dropdown with no choices whose label has an = keeps it a label, not a choice.
    const typed = checkAgreementBody({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "agreementField", attrs: { id: "r", kind: "dropdown", role: "client", label: "Rate=hourly" } }] }],
    });
    const back = typed.ok ? fieldsIn(doc(docToMarkup(typed.doc)))[0] : null;
    expect(back).toMatchObject({ label: "Rate-hourly", choices: null });
    // Only a dropdown reads =: a text field's label keeps it.
    expect(fieldsIn(doc("[[text:client:Rate=hourly]]"))[0]).toMatchObject({ label: "Rate=hourly", choices: null });
    // Twenty-five long choices still make one field.
    const many = Array.from({ length: 25 }, (_, n) => `${"Choice ".repeat(10)}${n}`);
    expect(fieldsIn(doc(`[[dropdown:client:Pick=${many.join("|")}]]`))[0]!.choices).toEqual(many.map((c) => c.slice(0, 80).trim()));
  });

  it("a long label is cut by characters, so an emoji at the edge stays whole", () => {
    const r = checkAgreementBody({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "agreementField", attrs: { id: "l", kind: "text", role: "client", label: `${"y".repeat(79)}🙂 and more` } }] }],
    });
    expect(r.ok && r.doc.content[0]!.content![0]!.attrs!.label).toBe(`${"y".repeat(79)}🙂`);
  });

  it("are kept on a dropdown by the check, tidied, and dropped from any other kind", () => {
    const r = checkAgreementBody({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "agreementField", attrs: { id: "a", kind: "dropdown", role: "client", choices: [" Yes", "yes", "No"] } },
            { type: "agreementField", attrs: { id: "b", kind: "text", role: "client", choices: ["Yes"] } },
            { type: "agreementField", attrs: { id: "c", kind: "dropdown", role: "client", choices: [] } },
          ],
        },
      ],
    });
    expect(r.ok).toBe(true);
    const attrs = r.ok ? r.doc.content[0]!.content!.map((n) => n.attrs) : [];
    expect(attrs[0]).toMatchObject({ kind: "dropdown", choices: ["Yes", "No"] });
    expect(attrs[1]).not.toHaveProperty("choices");
    expect(attrs[2]).toMatchObject({ kind: "dropdown", choices: null });
  });

  it("the chat's dropdown gets the choices it gives, or the two a new one starts with", () => {
    const base = doc("# Fees");
    const given = insertField(base, { kind: "dropdown", role: "client", label: "Billing", choices: ["Monthly", "Quarterly"] });
    expect(fieldsIn(given.doc)[0]).toMatchObject({ label: "Billing", choices: ["Monthly", "Quarterly"] });
    const bare = insertField(base, { kind: "dropdown", role: "client" });
    expect(fieldsIn(bare.doc)[0]!.choices).toEqual(["Option 1", "Option 2"]);
    expect(fieldsIn(insertField(base, { kind: "date", role: "client" }).doc)[0]!.choices).toBeNull();
  });
});

describe("replacing words in a body", () => {
  const body = doc("## Fees\n\n{{Client.Name}} pays **monthly**, within 30 days of each invoice.\n\nEither of us may end this in writing. Notice is given in writing.");

  it("changes the words where one run of text holds them once, and keeps the rest as it was", () => {
    expect(timesInBody(body, "within 30 days")).toBe(1);
    const next = replaceInBody(body, "within 30 days", "within 45 days")!;
    expect(docToMarkup(next)).toBe(docToMarkup(body).replace("within 30 days", "within 45 days"));
    // Taken out when nothing replaces them.
    expect(docToMarkup(replaceInBody(body, ", within 30 days of each invoice", "")!)).toContain("pays **monthly**.");
  });

  it("changes nothing when the words are there twice, aren't there, or run across a variable or a change of formatting", () => {
    expect(timesInBody(body, "in writing")).toBe(2);
    expect(replaceInBody(body, "in writing", "by email")).toBeNull();
    expect(replaceInBody(body, "by post", "by email")).toBeNull();
    expect(replaceInBody(body, "pays monthly", "pays quarterly")).toBeNull();
    expect(replaceInBody(body, "", "x")).toBeNull();
  });
});
