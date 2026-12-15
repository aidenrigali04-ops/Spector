import { describe, expect, it } from "vitest";
import { checkAgreementBody, findBlock, insertField, insertMarkup, MAX_BODY_BYTES } from "./body";
import { fieldsIn } from "./fields";
import { markupToDoc, type PMDoc } from "./markup";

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

  it("adds a passage after a block, or at the end", () => {
    const after = insertMarkup(base, "A retainer of {{Fee.Retainer}} is due.", "we bill hourly");
    expect(after.found).toBe(true);
    expect(after.doc.content[3]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "A retainer of " }, { type: "agreementVariable", attrs: { key: "Fee.Retainer" } }, { type: "text", text: " is due." }],
    });
    const end = insertMarkup(base, "## Notices");
    expect(end.doc.content.at(-1)).toMatchObject({ type: "heading" });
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
