import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence, type SmartKind } from "./chips";
import { askedFor, FUNCTIONS, readFunction, sendLabel, type FunctionId } from "./functions";

const KINDS: Record<string, SmartKind> = { p: "person", c: "client", m: "matter", f: "document", d: "date", k: "case", a: "app", z: "app" };
const LABELS: Record<string, string> = { a: "Gmail", z: "Zoom" };
/** "Email [p]" as the box holds it: [p] is a person's chip. */
function sentence(text: string): Sentence {
  const chips: Sentence["chips"][number][] = [];
  let scan = "";
  for (const piece of text.split(/(\[[a-z]\])/)) {
    const kind = /^\[([a-z])\]$/.exec(piece)?.[1];
    if (kind) {
      chips.push({ at: scan.length, chip: chipOf({ kind: KINDS[kind]!, label: LABELS[kind] ?? "It" }) });
      scan += OBJ;
    } else scan += piece;
  }
  return { scan, chips };
}
const read = (text: string) => readFunction(sentence(text));

describe("what a sentence asks for", () => {
  it.each<[FunctionId, string[]]>([
    ["ask", ["", "What is the notice period?", "Is a 2-year non-solicit enforceable?", "Can you explain the lease?", "Tell me about [m]", "Who is opposing counsel on [m]?", "Summarize [f]", "The client called.", "How do I write a letter?", "Will [p] testify?", "Do I need an invoice?", "what did we bill [c] last month?", "give me the deadlines on [m]", "When is my next hearing?", "[a] is down", "Read it back to me", "Review that argument", "Is [k] still good law?", "Is [k] good law?", "Was [k] overruled?", "Block quotes go in the brief", "Block the sale", "Notes from my call with [p]", "Mark the exhibit"]],
    ["research", ["Research whether the clause holds", "Do some research on notice and cure", "find case law on tolling", "Please research spoliation"]],
    ["strategy", ["Build a strategy for [m]", "What's our strategy on [m]?", "give me a litigation strategy"]],
    ["citations", ["Check the citations in [f]", "cite check this", "Verify [k]", "Is [k] real?", "Check whether [k] is still good law", "check the cites in my brief", "Shepardize [k]"]],
    ["review", ["Review [f]", "review the lease amendment", "Can you review my contract?", "Read through [f]", "redline the NDA", "Proofread this letter", "flag the risks in [f]", "Review this for deadlines", "Can you look over these and tell me what's missing?", "review it, please", "read this", "Find the deadlines in this"]],
    ["conflicts", ["Check for conflicts with [p]", "run a conflict check on Coastline Freight", "Do we have a conflict with Acme?", "Is there any conflict with [c]?"]],
    ["draft", ["Draft a demand letter to [p]", "write a motion to dismiss", "Prepare a memo on notice and cure", "make me a letter for the landlord", "Can you draft an answer?", "Send a follow-up letter to [p]"]],
    ["agreement", ["Prepare an engagement letter for [c]", "draft a fee agreement", "Send an NDA to [p]", "send [f] to [p] for signature", "I need to get the retainer signed"]],
    ["message", ["Email [p]", "Send an email to [p]", "Send an [a] to [p]", "[a] [p] about the hearing", "[a] a client to ask for documents", "tell [p] we settled", "Send [f] to [p]", "send [p] the [f]", "Write a short note to [c]", "message [p]", "Reply to [p]", "Let [p] know", "please email the client", "forward [f] to [p]", "Draft an email to [p] about [f]", "Text [p] that I'm late"]],
    ["invoice", ["Bill [c]", "bill [m] for June", "Create an invoice for [c]", "Invoice [p]", "send [c] an invoice", "Prepare the bill for [m]"]],
    ["event", ["Schedule a call with [p] [d]", "Book [p] for [d]", "Call [p] [d]", "Meet with [p]", "set up a call with [c]", "set up a 30 minute call with [p] [d]", "Mark my calendar for [d]", "Lunch with [p] [d]", "Call with [p] [d]", "Remind me to file [d]", "[z] with [p] [d]", "Add the hearing to my calendar", "Block Friday morning for trial prep", "block off 2 hours", "Block [d]", "block my calendar tomorrow", "Block out some time"]],
    ["debrief", ["Debrief my call with [p]", "write a debrief of the meeting", "Summarize my call with [p]", "recap yesterday's meeting", "Notes from my call with [p]: wants to settle, call back Monday"]],
  ])("%s", (fn, texts) => {
    for (const text of texts) expect([text, read(text)]).toEqual([text, fn]);
  });

  it("goes by the sentence that asks for something, wherever it stands", () => {
    expect(read("We met with [p] on Tuesday and he agreed to the terms. Draft a follow-up letter.")).toBe("draft");
    expect(read("What does [f] say about cure? Then email [p].")).toBe("message");
    expect(read(`${"The parties agreed to several things. ".repeat(20)}\nDraft a letter saying so.`)).toBe("draft");
  });

  it("tells words that say nothing from a question", () => {
    expect(askedFor(sentence("The client called."))).toBeNull();
    expect(askedFor(sentence("What did the client say?"))).toBe("ask");
    expect(askedFor(sentence("What about the lease?"), "write")).toBeNull();
  });

  it("stays with the verb the person chose", () => {
    expect(readFunction(sentence("[f]"), "check")).toBe("citations");
    expect(readFunction(sentence("review [f]"), "check")).toBe("review");
    expect(readFunction(sentence("What about the lease?"), "write")).toBe("draft");
    expect(readFunction(sentence("email [p]"), "write")).toBe("message");
    expect(readFunction(sentence("[p] [d]"), "do")).toBe("event");
  });

  it("says email on the button when it is one", () => {
    expect(sendLabel("message", sentence("Email [p]"))).toBe("Write email");
    expect(sendLabel("message", { scan: `Send an ${OBJ}`, chips: [{ at: 8, chip: chipOf({ kind: "app", label: "Gmail" }) }] })).toBe("Write email");
    expect(sendLabel("message", sentence("Tell [p]"))).toBe("Write message");
    expect(sendLabel("event", sentence("Meet [p]"))).toBe("Book it");
  });

  it("reads what each tile starts the sentence with as that tile, and a verb on its own", () => {
    for (const f of FUNCTIONS) expect([f.starter, readFunction({ scan: f.starter, chips: [] })]).toEqual([f.starter, f.id]);
    for (const [words, fn] of [["Email", "message"], ["Call", "event"], ["Bill", "invoice"], ["Review", "review"], ["Review the", "review"], ["Review my ", "review"], ["Draft", "draft"], ["Call me crazy", "ask"], ["Text", "message"], ["Remind m", "ask"], ["Remind me", "event"], ["Tell m", "ask"], ["Remind Marcus", "message"]] as const)
      expect([words, readFunction({ scan: words, chips: [] })]).toEqual([words, fn]);
    // "Email" once it's a chip.
    expect(readFunction({ scan: OBJ, chips: [{ at: 0, chip: chipOf({ kind: "app", label: "Email" }) }] })).toBe("message");
  });
});
