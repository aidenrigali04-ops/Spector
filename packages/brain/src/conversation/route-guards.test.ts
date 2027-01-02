import { describe, expect, it } from "vitest";
import { guardRoute, routeMessage, type RouteDecision } from "./route";
import { asksForWork, asksLegalEffect, namesJurisdiction, pastedMaterial, refersToDocument } from "./route-guards";
import { SAMPLE_PROMPTS as P } from "./sample-prompts.test-data";
import { context, matterContext, recordingModel } from "./test-support";

const ASKED_FOR_DOCUMENT: RouteDecision = { intent: "document_question", missing: null };
const ASKED_FOR_JURISDICTION: RouteDecision = { intent: "case_law_question", missing: "jurisdiction" };
const GENERAL: RouteDecision = { intent: "general", missing: null };

describe("the owner's sample prompts (2026-12-08), as the router routed them in production", () => {
  const pastedInMessage = [P.crossExam, P.deposition, P.leaseVersions, P.redactedFacts];
  it("text pasted in the message is the document: answered general, never \"Which document?\"", async () => {
    for (const text of pastedInMessage) {
      expect(pastedMaterial(text), text.slice(0, 40)).toBe(true);
      const { model } = recordingModel(() => ASKED_FOR_DOCUMENT);
      expect(await routeMessage(text, context(), model), text.slice(0, 40)).toEqual(GENERAL);
      // Also when the router said a document is missing.
      expect(guardRoute({ intent: "document_question", missing: "document" }, text, context())).toEqual(GENERAL);
    }
  });

  it("a stated jurisdiction is never asked for: \"New York\" in the indemnification review", async () => {
    expect(namesJurisdiction(P.indemnity)).toBe(true);
    const { model } = recordingModel(() => ASKED_FOR_JURISDICTION);
    expect(await routeMessage(P.indemnity, context(), model)).toEqual({ ...GENERAL, law: true });
  });

  it("strategy on facts in the message is answered, not blocked on a jurisdiction (owner: answer with a label)", async () => {
    expect(namesJurisdiction(P.opposingCounsel)).toBe(false);
    const { model } = recordingModel(() => ASKED_FOR_JURISDICTION);
    expect(await routeMessage(P.opposingCounsel, context(), model)).toEqual({ ...GENERAL, law: true });
  });

  it("the drafting prompts that worked still route general, with nothing missing", () => {
    for (const text of [P.nda, P.redline, P.forceMajeure, P.clientEmail, P.demandLetter]) {
      expect(guardRoute(GENERAL, text, context()), text.slice(0, 40)).toEqual(GENERAL);
    }
  });

  it("all eleven are covered", () => {
    expect(Object.keys(P)).toHaveLength(11);
  });
});

describe("guardRoute keeps what still needs asking", () => {
  it("asks for a document when a document question has nothing to read and nothing pasted", () => {
    expect(guardRoute(ASKED_FOR_DOCUMENT, "What does clause 4 say?", context())).toEqual({ intent: "document_question", missing: "document" });
    expect(guardRoute(ASKED_FOR_DOCUMENT, "Summarize this contract for me.", context())).toEqual({ intent: "document_question", missing: "document" });
  });

  it("asks for a jurisdiction only when the question can't be answered without one and none is named", () => {
    expect(guardRoute(ASKED_FOR_JURISDICTION, "How long do I have to sue for fraud?", matterContext())).toEqual(ASKED_FOR_JURISDICTION);
    expect(guardRoute(ASKED_FOR_JURISDICTION, "How long do I have to sue for fraud in Texas?", matterContext()).missing).toBeNull();
    expect(guardRoute(ASKED_FOR_JURISDICTION, "What is the limit under California law?", matterContext()).missing).toBeNull();
    expect(guardRoute(ASKED_FOR_JURISDICTION, "Is that the rule in the Ninth Circuit?", matterContext()).missing).toBeNull();
    expect(guardRoute(ASKED_FOR_JURISDICTION, "Can I appeal this in federal court?", matterContext()).missing).toBeNull();
    // Named in the member's earlier message.
    const history = { summary: null, turns: [{ role: "user" as const, text: "I practise in Illinois." }, { role: "assistant" as const, text: "Noted." }] };
    expect(guardRoute(ASKED_FOR_JURISDICTION, "How long do I have to sue for fraud?", matterContext({ history })).missing).toBeNull();
  });

  it("a case-law question that names its jurisdiction, with nothing pasted, stays on the case-law path", () => {
    expect(guardRoute(ASKED_FOR_JURISDICTION, "What is the statute of limitations for fraud in New York?", matterContext())).toEqual({
      intent: "case_law_question",
      missing: null,
    });
  });

  it("a message sent with a document stays on the document path, pasted text or not", () => {
    const docs = [{ name: "lease.pdf", text: "The term ends on 31 March 2027." }];
    expect(guardRoute(GENERAL, P.leaseVersions, context({ documents: docs }))).toEqual({ intent: "document_question", missing: null });
    expect(guardRoute(ASKED_FOR_JURISDICTION, P.indemnity, context({ documents: docs })).intent).toBe("case_law_question");
  });

  it("a matter chat's document question about its facts keeps the document path", () => {
    const facts = [{ id: "f1", label: "Buyer", value: "Acme" }];
    expect(guardRoute(ASKED_FOR_DOCUMENT, P.opposingCounsel, context({ facts }))).toEqual(ASKED_FOR_DOCUMENT);
  });
});

describe("the detectors", () => {
  it("pastedMaterial: short questions and a short quoted term are not material", () => {
    for (const text of [
      "What does res judicata mean?",
      'What does "time is of the essence" mean in a contract?',
      "Summarize this contract.",
      "Draft a thank-you note to opposing counsel.",
      "Is this clause enforceable in Texas?",
    ]) {
      expect(pastedMaterial(text), text).toBe(false);
    }
  });

  it("pastedMaterial: an unclosed quotation running to the end counts", () => {
    expect(pastedMaterial('Proofread this: "The parties agree that the Seller will deliver the goods no later than thirty days after the order date and')).toBe(true);
  });

  it("namesJurisdiction: states, D.C., courts and circuits; not a lower-case word or a person's title", () => {
    for (const text of ["in New York", "under Texas law", "S.D.N.Y.", "the 2d Cir. held", "the Fifth Circuit", "federal court", "Washington, D.C.", "U.S. Supreme Court"]) {
      expect(namesJurisdiction(text), text).toBe(true);
    }
    for (const text of ["a new york minute", "What is a statute of limitations?", "the court held"]) {
      expect(namesJurisdiction(text), text).toBe(false);
    }
  });

  it("asksForWork: drafting, review, strategy and roles", () => {
    expect(asksForWork("Draft a demand letter")).toBe(true);
    expect(asksForWork("What are the strongest arguments for the buyer?")).toBe(true);
    expect(asksForWork("Act as opposing counsel")).toBe(true);
    expect(asksForWork("How long do I have to sue for fraud?")).toBe(false);
  });
});

describe("a follow-up on an earlier answer in the same chat (owner, 2026-12-08)", () => {
  const draftChat = () => {
    const ctx = context();
    ctx.history.turns.push(
      { role: "user", text: "Draft a mutual NDA for two software companies." },
      { role: "assistant", text: "MUTUAL NONDISCLOSURE AGREEMENT\n1. Definitions ...", general: true },
    );
    return ctx;
  };

  it("a next-prompt chip about \"the contract\" works on the draft in the chat: never \"Which document?\"", async () => {
    const chip = "Add a late fee or interest term from the contract";
    for (const decision of [ASKED_FOR_DOCUMENT, { intent: "document_question", missing: "document" } as RouteDecision]) {
      const { model } = recordingModel(() => decision);
      expect(await routeMessage(chip, draftChat(), model)).toEqual(GENERAL);
    }
  });

  it("a chat with only a summary of earlier turns counts too", () => {
    const ctx = context();
    ctx.history.summary = "The member had Spector draft a lease.";
    expect(guardRoute({ intent: "document_question", missing: "document" }, "Shorten the rent clause", ctx)).toEqual(GENERAL);
  });

  it("a brand-new chat with nothing pasted or attached still asks which document", () => {
    expect(guardRoute({ intent: "document_question", missing: null }, "Summarize the contract", context())).toEqual({
      intent: "document_question",
      missing: "document",
    });
  });
});

it("a case-law question later in a chat stays on the sourced case-law path", () => {
  const ctx = matterContext();
  ctx.history.turns.push({ role: "assistant", text: "Earlier answer.", general: true });
  const caseLaw: RouteDecision = { intent: "case_law_question", missing: null };
  expect(guardRoute(caseLaw, "Is a non-compete enforceable in California?", ctx)).toEqual(caseLaw);
});

describe("\"Which document?\" only when the message points at one (owner, 2026-12-09)", () => {
  const ASKED: RouteDecision = { intent: "document_question", missing: "document" };
  it("a statement of facts or a question about the member's matter is answered, never asked for a document", () => {
    for (const text of [
      "For this matter: my client is Zephyr Holdings and the deal is worth $4.2 million. Just confirm you have it.",
      "What is my client's name and the deal value?",
    ]) {
      expect(refersToDocument(text), text).toBe(false);
      expect(guardRoute(ASKED, text, context()), text).toEqual(GENERAL);
    }
  });

  it("a message about a document with nothing attached still asks which one", () => {
    for (const text of ["Summarize the contract I'm working on", "What does section 4 say?", "Review the attached lease"]) {
      expect(refersToDocument(text), text).toBe(true);
      expect(guardRoute(ASKED, text, context()), text).toEqual(ASKED);
    }
  });

});

describe("a case-law question with nothing to read (owner, 2026-12-09)", () => {
  it("gets the labelled general answer, never an empty sourced one or a blocking question", () => {
    for (const text of [
      "What's the statute of limitations for breach of a written contract in Texas?",
      "Is a non-compete agreement enforceable against an employee in California?",
      "What notice is needed to end a month-to-month residential lease?",
    ]) {
      expect(guardRoute({ intent: "case_law_question", missing: null }, text, context()), text).toEqual({ ...GENERAL, law: true });
      expect(guardRoute(ASKED_FOR_JURISDICTION, text, context()), text).toEqual({ ...GENERAL, law: true });
    }
  });
});

describe("asksLegalEffect", () => {
  it.each(["Under Texas law, can the tenant use this clause to withhold rent?", "Is the noncompete in here any good in California?", "is this liquidated damages clause enforceable", "Would a court enforce clause 4?", "Can the landlord legally do this?"])("looks the law up: %s", (q) => expect(asksLegalEffect(q)).toBe(true));
  it.each(["What law does this say applies?", "Does the lease say New York law governs?", "Who pays for repairs under this lease?", "When can the tenant leave early under this?", "Summarize the California addendum.", "Which party is in Texas?", "Pull out the names and dates."])("the paper answers it: %s", (q) => expect(asksLegalEffect(q)).toBe(false));
  it("marks the document question, which is still answered from the document", () => {
    const d = guardRoute({ intent: "document_question", missing: null, recall: null }, "Under Texas law, can the tenant use this clause to withhold rent?", context({ documents: [{ name: "Lease.pdf", text: "Rent." }] }));
    expect(d).toMatchObject({ intent: "document_question", law: true });
  });
});
