import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence, type SmartKind } from "./chips";
import { readFunction } from "./functions";
import { conflictName } from "./needs";

const CHIPS: Record<string, [SmartKind, string]> = {
  p: ["person", "Marcus Hale"],
  c: ["client", "Bellhaven Marine Supply Inc."],
  r: ["client", "Ridgeway Holdings LLC"],
  m: ["matter", "Bellhaven contract dispute"],
  f: ["document", "Lease amendment"],
  d: ["date", "Fri, Dec 25"],
};
/** "Check for conflicts with [p]" as the box holds it: [p] is Marcus Hale's chip. */
function sentence(text: string): Sentence {
  const chips: Sentence["chips"][number][] = [];
  let scan = "";
  for (const piece of text.split(/(\[[a-z]\])/)) {
    const [kind, label] = CHIPS[/^\[([a-z])\]$/.exec(piece)?.[1] ?? ""] ?? [];
    if (kind && label) chips.push({ at: scan.length, chip: chipOf({ kind, label }) });
    scan += kind ? OBJ : piece;
  }
  return { scan, chips };
}
/** What Send looks up, or null when the sentence isn't a conflict check at all. */
const looksUp = (text: string) => (readFunction(sentence(text)) === "conflicts" ? conflictName(sentence(text)) : null);

describe("what a conflict check looks up", () => {
  it.each([
    // Everyone named, chips or not: a search for one of two would say all clear for both.
    ["Check for conflicts with John Smith and [p]", "John Smith and Marcus Hale"],
    ["Check for conflicts with [p] and John Smith", "Marcus Hale and John Smith"],
    ["Check for conflicts with [p], [r] and Coastline Freight LLC", "Marcus Hale, Ridgeway Holdings LLC and Coastline Freight LLC"],
    ["Check conflicts: Jane Doe, Bob Roe, Acme Inc.", "Jane Doe, Bob Roe, Acme Inc"],
    ["Start a conflict check for Jane Doe against [c]", "Jane Doe against Bellhaven Marine Supply Inc"],
    // Who it's for is the client already.
    ["Check for conflicts with Coastline Freight for [c]", "Coastline Freight"],
    ["Run a conflict check on Coastline Freight.", "Coastline Freight"],
    ["Run a conflicts check for our new client John Smith", "John Smith"],
    ["Run a conflict check on the seller, Pier 4 Holdings", "Pier 4 Holdings"],
    ["Conflict check: Jordan Pike before Friday, please", "Jordan Pike"],
    ["Check for conflicts with [p] [d]", "Marcus Hale"],
    ["Check Jordan Pike for conflicts", "Jordan Pike"],
    ["Run a conflict check on John Smith. Then email [p].", "John Smith"],
    ["Conflict check for St. Mary's Hospital", "St. Mary's Hospital"],
    ["Run a conflict check on Smith & Sons, Inc. and its owner Robert Smith", "Smith & Sons, Inc. and its owner Robert Smith"],
    // Typed in a hurry.
    ["conflict check jordan pike", "jordan pike"],
    ["Please check for conflicts with acme corp", "acme corp"],
    ["run a conflict check on the smith family trust", "smith family trust"],
    // Asked as a question.
    ["Is there a conflict with Acme?", "Acme"],
    ["Do we have a conflict with our new client John Smith?", "John Smith"],
    ["Is Acme Corp. a conflict for us?", "Acme Corp"],
    ["Any conflicts with Jane Doe?", "Jane Doe"],
    ["Make sure we don't have a conflict with Jane Doe", "Jane Doe"],
    // The name is beside it.
    ["Can we act for [p]? Check conflicts.", "Marcus Hale"],
  ])("%s", (text, name) => expect(looksUp(text)).toBe(name));

  it("asks for a name when it's told none, and never takes a word for one", () => {
    for (const text of ["Run a conflict check", "Can you run a conflict check?", "Check for conflicts with", "Conflicts?", "Run a conflict check on the seller", "Run a conflicts check for a new client", "Run a conflict check on them", "Run a conflict check on this matter", "Conflict check came back clear"]) {
      expect([text, looksUp(text)]).toEqual([text, ""]);
    }
    // One letter finds nothing, and "nothing found" must never be said of it.
    expect(looksUp("Check for conflicts with J")).toBe("");
  });

  it("leaves every other conflict to the chat", () => {
    for (const text of [
      "Is there a conflict between the FAA and California law?",
      "Is there a conflict between state and federal law on overtime?",
      "Is there a conflict of laws issue if the contract was signed in Ohio?",
      "Is there a conflict of interest if I represent both the buyer and the seller?",
      "Is there a conflict with Rule 26?",
      "Is there a conflict with the Fair Housing Act?",
      "Is there a conflict with Judge Brown's order?",
      "Is there a scheduling conflict on [d]?",
      "Is a verbal agreement a conflict of interest?",
      "Do we have a conflict waiver on file?",
      "Do we have a conflict if my partner represented the seller in 2019?",
      "Would we have a conflict representing both spouses in the divorce?",
      "Can I run a conflict of interest past the client by email?",
      "Are there any conflicts between the circuits on this?",
      "Look for conflicts between the two affidavits",
      "Check the contract for conflicts with the statute",
      "Check [f] for conflicts with the statute",
      "Check for conflicts with my schedule",
      "Conflict with opposing counsel over the schedule",
      "There's a conflict in the testimony",
      "How do I run a conflict check?",
      "Our conflict check came back clear. What next?",
    ]) {
      expect([text, looksUp(text)]).toEqual([text, null]);
    }
  });

  it("takes the whole sentence as the name once Conflicts was chosen", () => {
    expect(conflictName(sentence("john smith"))).toBe("john smith");
    expect(conflictName(sentence("[p] and Jane Doe"))).toBe("Marcus Hale and Jane Doe");
    expect(conflictName(sentence("conflicts with acme"))).toBe("acme");
    expect(conflictName(sentence("check john smith"))).toBe("john smith");
  });

  it("looks nobody up out of a text pasted in to be read", () => {
    const letter = "Dear counsel, please run a conflict check on Vantage Partners before we go on. ".repeat(12);
    const words = "What is this letter asking for?\n";
    const s = { ...sentence(words + letter), pasted: [{ from: words.length, to: words.length + letter.length }] };
    expect(readFunction(s)).toBe("ask");
    const own = "Run a conflict check on Jane Doe.\n";
    expect(conflictName({ ...sentence(own + letter), pasted: [{ from: own.length, to: own.length + letter.length }] })).toBe("Jane Doe");
  });
});
