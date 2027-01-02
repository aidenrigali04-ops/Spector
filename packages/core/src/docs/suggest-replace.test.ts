import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { editFits, editLines, placesInDocument, suggestReplace, timesInDocument } from "./suggest-replace";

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

describe("an edit of several paragraphs", () => {
  const before = doc(p(t("Fees. Payment is due within 30 days.")), p(t("Costs are billed monthly.")), p(t("Interest runs at 1% a month.")));

  it("is one suggestion over each paragraph's own words, a line of find to a line of replace", () => {
    const after = suggestReplace(before, "within 30 days\nat 1% a month", "within 45 days\nat 2% a month", who);
    expect(after).toEqual(
      doc(
        p(t("Fees. Payment is due "), t("within 30 days", mark("deletion")), t("within 45 days", mark("insertion")), t(".")),
        p(t("Costs are billed monthly.")),
        p(t("Interest runs "), t("at 1% a month", mark("deletion")), t("at 2% a month", mark("insertion")), t(".")),
      ),
    );
  });

  it("takes every paragraph's words out with an empty replace, and leaves alone a line that says the same", () => {
    const out = suggestReplace(before, "Costs are billed monthly.\nInterest runs at 1% a month.", "", who)!;
    expect(out.content![1]).toEqual(p(t("Costs are billed monthly.", mark("deletion"))));
    expect(out.content![2]).toEqual(p(t("Interest runs at 1% a month.", mark("deletion"))));
    expect(editLines("a\nb", "a\nc")).toEqual([{ find: "b", replace: "c" }]);
    expect(editLines("a\n\nb", "x\n\ny")).toEqual([{ find: "a", replace: "x" }, { find: "b", replace: "y" }]);
  });

  it("is nothing when the lines don't pair up, a line isn't there once, or nothing changes: no paragraph is added or taken away", () => {
    expect(editLines("a\nb", "x")).toBeNull();
    expect(editLines("a", "x\ny")).toBeNull();
    expect(editLines("a\nb", "a\nb")).toBeNull();
    expect(editLines("a\na", "x\ny")).toBeNull();
    expect(editFits(before, "within 30 days\nat 1% a month", "within 45 days\nat 2% a month")).toBe(true);
    expect(editFits(before, "within 30 days\nnot in it", "within 45 days\nx")).toBe(false);
    expect(suggestReplace(before, "within 30 days\nnot in it", "within 45 days\nx", who)).toBeNull();
    // A second line whose words the first line's new words also hold is still marked in its own paragraph.
    const twice = suggestReplace(doc(p(t("Due in 30 days.")), p(t("Late after 45 days."))), "30 days\n45 days", "45 days\n60 days", who);
    expect(twice).toEqual(
      doc(p(t("Due in "), t("30 days", mark("deletion")), t("45 days", mark("insertion")), t(".")), p(t("Late after "), t("45 days", mark("deletion")), t("60 days", mark("insertion")), t("."))),
    );
  });
});

describe("a word changed everywhere it stands", () => {
  const nda = doc(p(t("The Discloser shares it, and the Recipient tells the Discloser.")), p(t("The Discloser's information stays with the "), t("Discloser", { type: "bold" }), t(". Disclosers are not named.")));

  it("is one suggestion over every place the word stands by itself, a possessive included and a longer word left alone", () => {
    expect(placesInDocument(nda, "Discloser", "Disclosing Party")).toBe(4);
    expect(editFits(nda, "Discloser", "Disclosing Party", true)).toBe(true);
    const after = suggestReplace(nda, "Discloser", "Disclosing Party", who, true)!;
    const [del, ins] = [mark("deletion"), mark("insertion")];
    expect(after.content![0]).toEqual(p(t("The "), t("Discloser", del), t("Disclosing Party", ins), t(" shares it, and the Recipient tells the "), t("Discloser", del), t("Disclosing Party", ins), t(".")));
    const bold = { type: "bold" };
    expect(after.content![1]).toEqual(p(t("The "), t("Discloser", del), t("Disclosing Party", ins), t("'s information stays with the "), t("Discloser", bold, del), t("Disclosing Party", bold, ins), t(". Disclosers are not named.")));
  });

  it("skips a place a suggestion already holds, and is nothing with no place left, the same words or more than a line", () => {
    const waiting = doc(p(t("The "), t("Discloser", mark("deletion")), t("Owner", mark("insertion")), t(" tells the Discloser.")));
    expect(placesInDocument(waiting, "Discloser", "Disclosing Party")).toBe(1);
    expect(suggestReplace(waiting, "Discloser", "Disclosing Party", who, true)!.content![0]!.content!.map((n) => n.text)).toEqual(["The ", "Discloser", "Owner", " tells the ", "Discloser", "Disclosing Party", "."]);
    expect(suggestReplace(nda, "Owner", "Holder", who, true)).toBeNull();
    expect(suggestReplace(nda, "Discloser", "Discloser", who, true)).toBeNull();
    expect(editFits(nda, "The Discloser\nThe Discloser's", "A\nB", true)).toBe(false);
  });

  it("changes each place once when the new words hold the old", () => {
    const after = suggestReplace(doc(p(t("Party A and Party B."))), "Party", "Disclosing Party", who, true)!;
    expect(after.content![0]!.content!.map((n) => n.text)).toEqual(["Party", "Disclosing Party", " A and ", "Party", "Disclosing Party", " B."]);
  });
});
