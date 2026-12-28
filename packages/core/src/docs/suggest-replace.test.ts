import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { suggestReplace, timesInDocument } from "./suggest-replace";

const who = { id: "s1abc", by: "u1", name: "Spector for Dana" };
const mark = (type: string) => ({ type, attrs: who });
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const t = (text: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]): DocJSON => ({ type: "text", text, ...(marks.length ? { marks } : {}) });
const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });

describe("a replacement written as a suggestion", () => {
  it("keeps the old words struck out and puts the new ones after them, and leaves the document given alone", () => {
    const before = doc(p(t("The retainer is $5,000, due on signing.")));
    const after = suggestReplace(before, "$5,000", "$7,500", who);
    expect(after).toEqual(doc(p(t("The retainer is "), t("$5,000", mark("deletion")), t("$7,500", mark("insertion")), t(", due on signing."))));
    expect(before).toEqual(doc(p(t("The retainer is $5,000, due on signing."))));
  });

  it("finds words that run across bold and plain text, and keeps each piece's own look", () => {
    const bold = { type: "bold" };
    const after = suggestReplace(doc(p(t("Due "), t("within 30", bold), t(" days of notice."))), "within 30 days", "within 45 days", who);
    expect(after).toEqual(
      doc(p(t("Due "), t("within 30", bold, mark("deletion")), t(" days", mark("deletion")), t("within 45 days", mark("insertion")), t(" of notice."))),
    );
  });

  it("takes words out with nothing put in, inside a list or a table as well", () => {
    const nested = doc({ type: "bulletList", content: [{ type: "listItem", content: [p(t("Client pays all costs promptly."))] }] });
    const after = suggestReplace(nested, " promptly", "", who)!;
    expect(after.content![0]!.content![0]!.content![0]).toEqual(p(t("Client pays all costs"), t(" promptly", mark("deletion")), t(".")));
  });

  it("refuses words that aren't there exactly once, that are the same, or that span two paragraphs", () => {
    const twice = doc(p(t("Tenant shall pay.")), p(t("Tenant shall leave.")));
    expect(timesInDocument(twice, "Tenant shall")).toBe(2);
    expect(suggestReplace(twice, "Tenant shall", "Tenant must", who)).toBeNull();
    expect(suggestReplace(twice, "Landlord", "Owner", who)).toBeNull();
    expect(suggestReplace(twice, "pay", "pay", who)).toBeNull();
    expect(suggestReplace(twice, "", "x", who)).toBeNull();
    expect(suggestReplace(twice, "pay.Tenant", "x", who)).toBeNull();
  });

  it("doesn't count words a suggestion already struck out, and refuses to change words a suggestion put in", () => {
    const struck = doc(p(t("Pay "), t("monthly", mark("deletion")), t("weekly", mark("insertion")), t(" in advance.")));
    expect(timesInDocument(struck, "monthly")).toBe(0);
    expect(suggestReplace(struck, "weekly", "daily", who)).toBeNull();
    expect(suggestReplace(struck, "in advance", "in arrears", who)).not.toBeNull();
  });
});
