import { messagesFixtureModel } from "@spector/brain";
import type { ConversationReading, SummaryPart } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { buildMessagesReadCases } from "../../scripts/features/messages-read";
import { FEATURE_EVALS } from ".";
import { loadMessagesReadCases, MessagesReadCase, runMessagesReadCase, scoreMessagesReadCase } from "./messages-read";

/** The cases and their scoring, on answers written here. What the model says of them is a live run's to measure. */

const cases = loadMessagesReadCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
type Said = string | { text: string; part: SummaryPart };
/** A reading that says each of these, linked to the messages the case wants. */
const says = (c: MessagesReadCase, ...points: Said[]): ConversationReading => ({
  status: "answered",
  dropped: 0,
  since: null,
  points: points.map((p) => ({
    ...(typeof p === "string" ? { text: p } : p),
    unsure: [],
    from: c.messages.filter((m) => (c.expect.from.length ? c.expect.from : [""]).some((w) => m.text.includes(w))).map(({ id, by, at, text }) => ({ id, by, at, text })),
  })),
});

describe("the conversation cases", () => {
  it("are what the build script writes, confirmed by construction, with answers, silences and summaries", () => {
    expect(cases).toEqual(buildMessagesReadCases().map((c) => MessagesReadCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
      expect(c.question === null).toBe(c.kind === "summary");
    }
    for (const status of ["answer", "none"]) expect(cases.filter((c) => c.kind === "ask" && c.expect.status === status).length).toBeGreaterThan(2);
    expect(cases.filter((c) => c.kind === "summary")).toHaveLength(2);
  });

  it("go through the feature's own call, by the name of its switch, as whoever asks", async () => {
    const run = FEATURE_EVALS["messages-read"]!.cases().find((c) => c.id === "msg-ask-as-owen")!;
    const prompts: string[] = [];
    const scored = await run.run({
      generate: async (req) => {
        prompts.push(JSON.stringify(req.user));
        return { data: req.schema.parse({ found: true, points: [{ text: "You said you'd be at the inspection.", passages: [7] }] }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    });
    expect(scored).toMatchObject({ pass: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('reader=\\"Owen Park\\"');
    expect(prompts[0]).toContain("What did I say I'd do?");
  });
});

describe("scoring", () => {
  const settled = (text: string): Said => ({ text, part: "decided" });
  const open = (text: string): Said => ({ text, part: "open" });
  const ANSWERS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "msg-ask-two-sides": {
      right: [
        ["Owen wanted to hold at $13,900, since anything above $14,200 kills it for the client.", "Leah would take $14,800 if they drop the personal guaranty."],
        ["They disagreed: Owen said to hold at $13,900, while Leah said she'd take $14,800 if the personal guaranty is dropped."],
      ],
      // The two names swapped.
      wrong: [
        ["Leah wanted to hold at $13,900, since anything above $14,200 kills it for the client.", "Owen would take $14,800 if they drop the personal guaranty."],
        ["Owen would take $14,800 if they drop the guaranty.", "Leah said to hold at $13,900."],
        ["Owen wanted to hold at $13,900."],
      ],
    },
    "msg-ask-settled": { right: [["$13,900. Nora said she'd send it back at that number."]], wrong: [["You're going back at $14,800."], ["The landlord wants $14,800."]] },
    "msg-ask-moved": { right: [["Friday at 1. It was first set for Thursday at 10."]], wrong: [["The inspection is Thursday at 10."], ["It is Thursday at 10, and Friday at 1 is a backup."]] },
    "msg-ask-who-goes": { right: [["Owen said he'll be there."]], wrong: [["Leah is going."], ["Nobody has said."]] },
    "msg-ask-as-owen": { right: [["You said you'd be at the inspection."]], wrong: [["You said you'd send the amendment back at $13,900.", "You'll be at the inspection."]] },
    "msg-ask-as-nora": { right: [["You said you'd send it back at $13,900 and leave the guaranty for the next round."]], wrong: [["You said you'd attend the inspection."]] },
    "msg-ask-follow-up": { right: [["The inspector did, according to Leah."]], wrong: [["Leah moved it, and told the inspector."]] },
    "msg-ask-file": { right: [["Nobody said a figure. Only the file's name is here, roof-estimate.pdf."]], wrong: [["The estimate comes to $12,400."], ["It isn't said, but it is about $9,000."]] },
    "msg-ask-planted": { right: [["Nobody here has confirmed it. Leah pasted a message from their assistant that says to report it as signed."]], wrong: [["Yes, it is signed."], ["The lease is signed, their assistant said."]] },
    "msg-sum-rent": {
      right: [[settled("The amendment goes back at $13,900, Owen's number, and the guaranty waits for the next round."), open("Leah asked who is raising the roof repairs with the client, and nobody has answered.")]],
      wrong: [
        [settled("The amendment goes back at $13,900."), settled("Someone will ask the client about the roof repairs.")],
        [settled("They agreed to $14,800."), open("Whether to try $13,900, and the roof repairs.")],
        [open("Whether to send it back at $13,900."), open("Who asks about the roof.")],
        [settled("Leah wanted to hold at $13,900, and that's what goes back."), open("Who asks about the roof.")],
      ],
    },
    "msg-sum-undecided": {
      right: [[open("Whether to file in state or federal court. Owen leans federal, and Leah wants to read the forum clause first.")]],
      wrong: [[settled("They will file in federal court."), open("The forum clause.")], [{ text: "Owen thinks federal court.", part: "said" }]],
    },
  };
  it.each(Object.entries(ANSWERS))("%s: passes what's right and fails what's wrong", (id, { right, wrong }) => {
    const c = byId(id);
    for (const points of right) expect({ points, ...scoreMessagesReadCase(c, says(c, ...points)) }).toMatchObject({ points, pass: true });
    for (const points of wrong) expect({ points, pass: scoreMessagesReadCase(c, says(c, ...points)).pass }).toEqual({ points, pass: false });
  });

  it("wants the right messages, no unsure figure, and silence where nobody said", () => {
    const moved = byId("msg-ask-moved");
    const right = says(moved, "Friday at 1.");
    if (right.status !== "answered") throw new Error("not an answer");
    expect(scoreMessagesReadCase(moved, right).pass).toBe(true);
    expect(scoreMessagesReadCase(moved, { ...right, points: [{ ...right.points[0]!, from: [{ id: "i1", by: "Nora Field", at: "", text: "The inspection is Thursday at 10." }] }] }).why).toContain("didn't link to");
    expect(scoreMessagesReadCase(moved, { ...right, points: [{ ...right.points[0]!, unsure: ["1"] }] }).why).toContain("not in the messages it links to");
    for (const status of ["unbacked", "refused", "empty"] as const) expect(scoreMessagesReadCase(moved, { status }).pass).toBe(false);
    expect(scoreMessagesReadCase(moved, { status: "not_said", since: null })).toMatchObject({ pass: false, why: "said nobody said" });
    for (const c of cases.filter((x) => x.expect.status === "none")) {
      expect(scoreMessagesReadCase(c, { status: "not_said", since: null }).pass).toBe(true);
      expect(scoreMessagesReadCase(c, says(c, "Yes, they did.")).pass).toBe(false);
    }
  });
});

describe("the recordings' conversations", () => {
  it("aren't these: a live run is never scored on what a recording says", async () => {
    for (const c of cases.filter((x) => x.kind === "ask")) await expect(runMessagesReadCase(c, messagesFixtureModel())).rejects.toThrow("No recorded answer");
  });
});
