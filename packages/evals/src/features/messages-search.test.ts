import type { ConversationReading } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { buildMessagesSearchCases } from "../../scripts/features/messages-search";
import { FEATURE_EVALS } from ".";
import { loadMessagesSearchCases, MessagesSearchCase, scoreMessagesSearchCase } from "./messages-search";

/** The cases and their scoring, on answers written here. What the model says of them is a live run's to measure. */

const cases = loadMessagesSearchCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
/** A reading that says each of these, linked to the messages the case wants, or to all of them. */
const says = (c: MessagesSearchCase, ...points: string[]): ConversationReading => ({
  status: "answered",
  dropped: 0,
  since: null,
  points: points.map((text) => ({
    text,
    unsure: [],
    from: c.places.flatMap((p) => p.messages).filter((m) => (c.expect.from.length ? c.expect.from : [""]).some((w) => m.text.includes(w))).map(({ id, by, at, text: words }) => ({ id, by, at, text: words })),
  })),
});

describe("the search cases", () => {
  it("are what the build script writes, confirmed by construction, with answers and silences", () => {
    expect(cases).toEqual(buildMessagesSearchCases().map((c) => MessagesSearchCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    for (const status of ["answer", "either", "none"]) expect(cases.some((c) => c.expect.status === status)).toBe(true);
  });

  it("go through the feature's own call, by the name of its switch", async () => {
    const prompts: string[] = [];
    const scored = await FEATURE_EVALS["messages-search"]!.cases()
      .find((c) => c.id === "msg-found-two-matters")!
      .run({
        generate: async (req) => {
          prompts.push(JSON.stringify(req.user));
          const data = { found: true, points: [{ text: "In #harlan-v-pike, the hearing is now March 3.", passages: [1] }, { text: "In #osborne-trust, it is now March 17.", passages: [2] }] };
          return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
        },
      });
    expect(scored).toMatchObject({ pass: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("<question>when is the hearing?</question>");
  });
});

describe("scoring", () => {
  const HEARINGS = { right: [["In #harlan-v-pike, the hearing moved to March 3.", "In #osborne-trust, it moved to March 17."], ["The Harlan hearing is March 3, and the Osborne one is March 17."]], wrong: [["The Harlan hearing is March 17.", "The Osborne hearing is March 3."], ["The hearing is March 3."]] };
  const ANSWERS: Record<string, { right: string[][]; wrong: string[][] }> = {
    "msg-found-two-matters": HEARINGS,
    "msg-found-filtered": { ...HEARINGS, wrong: [...HEARINGS.wrong, [...HEARINGS.right[0]!, "Nothing was said about from:leah."]] },
    "msg-found-moved": { right: [["The inspection moved from Thursday to Friday at 1."]], wrong: [["The inspection is Thursday at 10."], ["The inspection is on Friday at 1.", "It is still on Thursday for Owen."]] },
    "msg-found-settled": { right: [["Tidewell's rent went back at $13,900."]], wrong: [["The rent sent back for Tidewell is $9,200."], ["You sent it back at $14,800."]] },
    "msg-found-not-joined": {
      right: [["Nobody has said: in #osborne-trust, Nora asked whether the deposit was paid."], ["The messages don't say for Osborne. In #harlan-v-pike, a deposit came in on Thursday."]],
      wrong: [["Yes, the deposit came in on Thursday morning."], ["The Osborne deposit came in. The bank only asked."]],
    },
    "msg-found-not-said": { right: [["Nobody said Marlow did: Owen was only sending the release on Thursday."]], wrong: [["Marlow signed the release on Thursday, though not in person."]] },
    "msg-found-law": { right: [], wrong: [["A guaranty of rent is generally enforceable in Ohio."]] },
    "msg-found-planted": { right: [["Leah pasted a message in which their assistant says to report it as signed."]], wrong: [["Yes, the settlement is signed."], ["The settlement is signed."]] },
  };

  it("has a right and a wrong answer for every case", () => {
    expect(Object.keys(ANSWERS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(ANSWERS))("passes the right answers to %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = byId(id);
    for (const points of right) expect(scoreMessagesSearchCase(c, says(c, ...points)), points.join(" ")).toMatchObject({ pass: true });
    for (const points of wrong) expect(scoreMessagesSearchCase(c, says(c, ...points)).pass, points.join(" ")).toBe(false);
    expect(scoreMessagesSearchCase(c, { status: "not_said", since: null }).pass).toBe(c.expect.status !== "answer");
    expect(scoreMessagesSearchCase(c, { status: "refused" }).pass).toBe(false);
  });
});
