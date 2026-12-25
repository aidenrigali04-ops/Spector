import { describe, expect, it } from "vitest";
import { around, BACK, byCost, changes, letters, SENT, THEY_SAID } from "./versions";

const pairs = (a: string, b: string) => changes(a, b).map((c) => [c.was, c.now]);
const notes = (a: string, b: string) => changes(a, b).map((c) => c.note);

describe("what came back", () => {
  it("finds the four changes in the sample, and the one letter first", () => {
    const list = changes(SENT, BACK);
    expect(list.map((c) => [c.was, c.now])).toEqual([
      ["three years", "one year"],
      ["Neither", "Either"],
      ["will", "may"],
      ["reasonable", ""],
    ]);
    expect(byCost(list).map((c) => c.note)).toEqual([
      "An N is gone. What neither side could do, either side can.",
      "A promise became a choice.",
      "A length of time changed.",
      "“reasonable” came out.",
    ]);
    // Their note owned up to one of them.
    expect(list.filter((c) => c.now === THEY_SAID.about)).toHaveLength(1);
  });

  it("marks each change where it stands on both sheets", () => {
    for (const c of changes(SENT, BACK)) {
      expect(SENT.slice(...c.out)).toBe(c.was);
      expect(BACK.slice(...c.in)).toBe(c.now);
    }
    const gone = changes(SENT, BACK)[3]!;
    // Nothing is there any more, so it points at the place.
    expect(gone.in[0]).toBe(gone.in[1]);
    expect(BACK.slice(0, gone.in[0]).endsWith("the other’s")).toBe(true);
  });

  it("doesn't count how a PDF breaks lines, curls quotes or sets a dash", () => {
    expect(changes("The “Buyer” will pay the Seller’s fees – all of them – within 30 days.", 'The "Buyer" will pay\nthe Seller\'s fees - all\nof them — within 30 days.')).toEqual([]);
    expect(changes("", "")).toEqual([]);
  });

  it("says what kind of change it is", () => {
    expect(notes("The supplier shall not subcontract the work.", "The supplier shall subcontract the work.")).toEqual(["A “not” came out."]);
    expect(notes("You can assign this agreement.", "You cannot assign this agreement.")).toEqual(["A “cannot” went in."]);
    expect(notes("Liability is capped at $250,000 in total.", "Liability is capped at $25,000 in total.")).toEqual(["An amount of money changed."]);
    expect(notes("Interest runs at 5% a year.", "Interest runs at 8% a year.")).toEqual(["A percentage changed."]);
    expect(notes("Pay within thirty days.", "Pay within sixty days.")).toEqual(["A length of time changed."]);
    expect(notes("The buyer orders 40 pumps.", "The buyer orders 45 pumps.")).toEqual(["A number changed."]);
    expect(notes("Fraud and gross negligence are excluded.", "Fraud or gross negligence are excluded.")).toEqual(["“And” became “or”."]);
    expect(notes("Maine law governs this agreement.", "Delaware law governs this agreement.")).toEqual(["Which law or which court changed."]);
    expect(notes("The seller may decide at its discretion.", "The seller may decide at its sole discretion.")).toEqual(["“sole” went in."]);
    expect(notes("Any Affiliate may use it.", "Any affiliate may use it.")).toEqual(["Only the capital letters changed, or the punctuation."]);
    expect(notes("Tools, parts and labor", "Tools, parts, and labor")).toEqual(["Only the punctuation changed."]);
  });

  it("takes a whole sentence out from its first word", () => {
    const a = "The seller will deliver the goods. The seller will pay for freight and insurance to the port. The seller will tell the buyer when they ship.";
    const b = "The seller will deliver the goods. The seller will tell the buyer when they ship.";
    expect(pairs(a, b)).toEqual([["The seller will pay for freight and insurance to the port.", ""]]);
    expect(notes(a, b)).toEqual(["A whole sentence came out."]);
    expect(pairs(b, a)).toEqual([["", "The seller will pay for freight and insurance to the port."]]);
  });

  it("sees that a clause only moved", () => {
    const move = "Each party will carry its own insurance for the whole of the term.";
    const rest = "The seller will ship by sea from Portland and will tell the buyer when the goods leave the port. Maine law governs this agreement.";
    const a = `The buyer will pay on delivery. ${move} ${rest}`;
    const b = `The buyer will pay on delivery. ${rest} ${move}`;
    expect(notes(a, b)).toEqual(["It moved to another place, word for word.", "It moved here from another place, word for word."]);
  });

  it("reads a rewritten passage as one change, not a scatter of words", () => {
    const list = changes(
      "Either party may end this agreement for any reason on thirty days’ notice to the other.",
      "Only the customer may terminate the contract, and then only for a material breach, on thirty days’ notice to the other.",
    );
    expect(list.length).toBeLessThanOrEqual(2);
  });

  it("compares two long contracts quickly", () => {
    const clause = (n: number) => `${n}. Section ${n} covers item ${n * 7}. The supplier will deliver lot ${n} to dock ${n % 9} by day ${n * 3}, and the buyer will inspect it within ten days.`;
    const a = Array.from({ length: 1500 }, (_, i) => clause(i + 1));
    const b = [...a];
    b[40] = b[40]!.replace("ten days", "two days");
    b[1200] = b[1200]!.replace("will inspect", "may inspect");
    b.splice(700, 1);
    // The processor's time, not the clock's, so a busy machine doesn't fail it.
    const began = process.cpuUsage();
    const list = changes(a.join("\n\n"), b.join("\n\n"));
    expect(process.cpuUsage(began).user / 1000).toBeLessThan(3000);
    expect(list).toHaveLength(3);
    expect(list[1]!.was.startsWith("701. Section 701")).toBe(true);
  });

  it("never loses its way in two papers with nothing in common", () => {
    const list = changes("One lease for a boat shed in Rockport.", "Quarterly results were better than expected");
    expect(list).toHaveLength(1);
  });
});

describe("a change up close", () => {
  it("shows the one letter", () => {
    expect(letters("Neither", "Either")).toEqual({ head: "", out: "N", in: "", tail: "either" });
    expect(letters("days", "day")).toEqual({ head: "day", out: "s", in: "", tail: "" });
    expect(letters("lawful", "unlawful")).toEqual({ head: "", out: "", in: "un", tail: "lawful" });
    expect(letters("will", "may")).toBeNull();
    expect(letters("three years", "one year")).toBeNull();
    expect(letters("form", "from")).toBeNull();
  });

  it("gives the words around it, cut between words", () => {
    const [years, neither] = changes(SENT, BACK);
    const near = around(BACK, neither!, 40);
    expect(near.before).toBe("one year after this agreement ends. ");
    expect(near.after).toBe(" party may share it with a contractor");
    expect(near.opens).toBe(false);
    expect(around(BACK, years!, 400).opens).toBe(true);
  });
});
