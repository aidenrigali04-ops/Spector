import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence, type SmartKind } from "./chips";
import { askedFor, FUNCTIONS, isNote, quotedIn, readFunction, sendLabel, sentenceFor, type FunctionId } from "./functions";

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
    ["invoice", ["Bill [c]", "bill [m] for June", "Bill the [m]", "Create an invoice for [c]", "Invoice [p]", "send [c] an invoice", "Prepare the bill for [m]"]],
    ["event", ["Schedule a call with [p] [d]", "Book [p] for [d]", "Call [p] [d]", "Meet with [p]", "set up a call with [c]", "set up a 30 minute call with [p] [d]", "Mark my calendar for [d]", "Lunch with [p] [d]", "Call with [p] [d]", "Remind me to file [d]", "[z] with [p] [d]", "Add the hearing to my calendar", "Block Friday morning for trial prep", "block off 2 hours", "Block [d]", "block my calendar tomorrow", "Block out some time"]],
    ["debrief", ["Debrief my call with [p]", "write a debrief of the meeting", "Summarize my call with [p]", "recap yesterday's meeting", "Notes from my call with [p]: wants to settle, call back Monday"]],
  ])("%s", (fn, texts) => {
    for (const text of texts) expect([text, read(text)]).toEqual([text, fn]);
  });

  it("writes the email or letter asked for in other words, and answers what only sounds like one", () => {
    expect(["Summarize [f] in an email to [p]", "Can you explain the renewal terms in a short email to [p]?", "Turn that into an [a] to [p]", "Put the key dates in a message to the client.", "Rewrite this as an email", "Recap yesterday's meeting in an email to [p]", "Write [p] an email about [f]"].map(read)).toEqual(Array(7).fill("message"));
    expect(["Explain [f] in a letter to [c]", "Turn that into a letter to the client", "Summarize [f] in a memo"].map(read)).toEqual(Array(3).fill("draft"));
    for (const text of ["Explain whether notice can be given in an email to the landlord", "Explain the risk of giving notice in an email", "Summarize the offer made in an email to the buyer", "Describe what must be in a letter to a debtor", "Explain the standard in a motion to dismiss", "What did [p] say in an email to [c]?"]) expect([text, read(text)]).toEqual([text, "ask"]);
  });

  it("answers a summary or a list from what it reads, and writes the ones that are the firm's own", () => {
    for (const text of ["Write a summary of [f]", "Can you draft a one-page summary of the lease?", "Write a brief summary of [k]", "Create a table of the deadlines in the [f]", "Prepare a list of key dates from [f]", "Write a list of all dates in the attached lease", "Create a chronology from these records", "Draft a timeline of what happened on [m]"]) expect([text, read(text)]).toEqual([text, "ask"]);
    for (const text of ["Write a memo on [f]", "Draft a summary judgment brief for [m]", "Create a table of authorities for my brief", "Write a list of questions from [f]", "Draft a list of exhibits for the motion", "Write a summary of the parol evidence rule", "Write a summary of [f] in a letter to [p]"]) expect([text, read(text)]).toEqual([text, "draft"]);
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

  it("reads a question as one, whatever word it opens with", () => {
    for (const text of [
      "Charge of discrimination deadline in California?",
      "Charge conference in federal court: what do I bring?",
      "Invoice factoring agreements, are they enforceable?",
      "Invoice says net 30. When does interest start?",
      "Bill my client for travel time, is that ethical?",
      "Can I bill [c] for legal research?",
      "Call the witness out of order, is that allowed?",
      "Meeting of the minds, what does it require?",
      "Hearing [d], when is my reply due?",
      "Hearing notice was served [d]. When is the response due?",
      "Deposition on [d], what objections can I make?",
      "Lunch with a judge on [d], is that ex parte?",
      "Schedule C income in a divorce, how is it treated?",
      "Schedule A to the lease is missing. Is the lease still valid?",
      "Text message evidence, how do I authenticate it?",
      "[a] evidence, how is it authenticated?",
      "Message to the jury: can I mention insurance?",
      "Reply to a counterclaim due when?",
      "Respond to a request for admission in how many days?",
      "Draft bills: are they legislative history?",
      "Prepare a witness for deposition, what can I say?",
      "Create a trust or an LLC, which is better?",
      "Review standard for an arbitration award?",
      "Can you confirm that agency authority ends at death?",
      "Get [p] to sign a waiver, what must it say?",
      "Shepardize means what?",
    ])
      expect([text, read(text)]).toEqual([text, "ask"]);
    // Not marked as one, and still one.
    for (const text of ["Remind me what the elements of negligence are", "Remind me the difference between a lien and a mortgage", "Find time limits for a slip and fall in Florida", "Confirm the authority to sue under Section 1983", "Verify the statute of limitations for fraud in Texas", "Prepare for a hearing on a motion to dismiss on [d]", "Call options under the plan"])
      expect([text, read(text)]).toEqual([text, "ask"]);
  });

  it("does what a question asks to be done", () => {
    for (const [text, fn] of [["Can you draft an answer?", "draft"], ["Could you [a] [p] about the hearing?", "message"], ["Would you schedule a call with [p] [d]?", "event"], ["Can you please review [f]?", "review"], ["Is [k] real?", "citations"], ["Can you check the citations in [f]?", "citations"], ["Will you bill [c] for June?", "invoice"]])
      expect([text, read(text!)]).toEqual([text, fn]);
  });

  it("tells a paper from a message, and an agreement to send from one to write", () => {
    for (const [text, fn] of [
      ["Can you draft an [a] policy for my firm?", "draft"],
      ["Write a text message retention policy", "draft"],
      ["Draft a response to the motion to compel", "draft"],
      ["Prepare a response to interrogatories", "draft"],
      ["Write a reply brief", "draft"],
      ["Draft an update memo on [m]", "draft"],
      ["Write a reply to [p]", "message"],
      ["Draft an NDA clause for my employment contract", "draft"],
      ["Write the signed contract's summary", "draft"],
      ["Draft a deed to be signed by the seller", "draft"],
      ["Prepare a settlement agreement for signature", "draft"],
      ["Send an engagement letter to [p]", "agreement"],
      ["Create a retainer agreement", "agreement"],
      ["Write an [a] about the engagement letter", "message"],
    ])
      expect([text, read(text!)]).toEqual([text, fn]);
  });

  it("books what is told, and answers when a question goes with it", () => {
    expect(read("Hearing [d]")).toBe("event");
    // An event that exists is moved in chat, on a card to confirm: it books no new one.
    for (const text of ["Reschedule my call with [p] to [d]", "Move my call with [p] to [d]", "Push the deposition to [d]", "Can you postpone tomorrow's hearing?", "Move [c]'s consultation to [d]"]) expect(read(text), text).toBe("ask");
    expect(read("Move for summary judgment")).not.toBe("event");
    expect(read("Hearing [d]. What do I file before then?")).toBe("ask");
    // Said outright, it is booked all the same.
    expect(read("Schedule a call with [p] [d]. What should I ask?")).toBe("event");
  });

  it("goes by the person's own words, not by the text they paste", () => {
    const letter = "Dear counsel,\nPlease send us the signed lease by Friday. Schedule a call with my office. Draft the amendment and email it to me.\nYours, J. Pike";
    const pasted = (before: string, text: string, after = ""): Sentence => ({ ...sentence(before + text + after), pasted: [{ from: before.length, to: before.length + text.length }] });
    expect(readFunction(pasted("What does this ask us to do?\n", letter))).toBe("ask");
    expect(readFunction(pasted("Reply to this:\n", letter))).toBe("message");
    expect(readFunction(pasted("", letter, "\nSummarize it"))).toBe("ask");
    // A letter on its own asks nothing of us.
    expect(askedFor(pasted("", letter))).toBeNull();
    // Dictated, one paragraph comes in as a paste: it is what they say.
    const said = `Draft a letter to the landlord saying the notice was late and the lease runs until June. ${"Say it kindly. ".repeat(10)}`;
    expect(readFunction(pasted("", said))).toBe("draft");
    expect(quotedIn(pasted("", said))).toEqual([]);
    expect(quotedIn(pasted("Also, ", said))).toEqual([]);
    for (const own of ["What is this?\n", "Answer this: ", "Marcus wrote:\n", "Got the below from their counsel.\n"]) expect([own, quotedIn(pasted(own, said)).length]).toEqual([own, 1]);
  });

  it("keeps a note as a note, whatever it says", () => {
    expect(read("/remember [c] pays late. Invoice them on the 1st.")).toBe("ask");
    expect(isNote(sentence("/remember email [p] on Mondays"))).toBe(true);
    expect(isNote(sentence("Remember to email [p]"))).toBe(false);
  });

  it("gives back the one sentence that asks for a thing", () => {
    const s = sentence("The lease is up in May. Schedule a call with [p] [d]. Ask about the pier.");
    const own = sentenceFor(s, "event");
    expect(own.scan).toBe(`Schedule a call with ${OBJ} ${OBJ}.`);
    expect(own.chips.map((c) => [c.at, c.chip.kind])).toEqual([[21, "person"], [23, "date"]]);
    expect(sentenceFor(s, "invoice")).toBe(s);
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

  it("keeps a question written after the Research or Strategy start as theirs", () => {
    for (const [text, fn] of [
      ["Research whether, under New York law, does a commercial landlord have to re-let after a tenant leaves?", "research"],
      ["Research what notice a landlord owes before ending a lease?", "research"],
      ["Find cases on tolling for a minor?", "research"],
      ["Build a strategy for the Ridgeway lease dispute?", "strategy"],
      ["Does research show the clause holds?", "ask"],
      ["Research shows the clause fails, doesn't it?", "ask"],
      ["Find case numbers for [m]?", "ask"],
      ["Give me a summary of their strategy memo?", "ask"],
      ["Suggest edits to the strategy memo?", "ask"],
    ])
      expect([text, read(text!)]).toEqual([text, fn]);
  });

  it("reads what each tile starts the sentence with as that tile, and a verb on its own", () => {
    for (const f of FUNCTIONS) expect([f.starter, readFunction({ scan: f.starter, chips: [] })]).toEqual([f.starter, f.id]);
    for (const [words, fn] of [["Email", "message"], ["Call", "event"], ["Bill", "invoice"], ["Review", "review"], ["Review the", "review"], ["Review my ", "review"], ["Draft", "draft"], ["Call me crazy", "ask"], ["Text", "message"], ["Remind m", "ask"], ["Remind me", "event"], ["Tell m", "ask"], ["Remind Marcus", "message"]] as const)
      expect([words, readFunction({ scan: words, chips: [] })]).toEqual([words, fn]);
    // "Email" once it's a chip.
    expect(readFunction({ scan: OBJ, chips: [{ at: 0, chip: chipOf({ kind: "app", label: "Email" }) }] })).toBe("message");
  });
});
