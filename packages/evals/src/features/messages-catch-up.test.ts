import { CATCH_UP_PARTS, type CatchUpPart, type CaughtUp } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { buildMessagesCatchUpCases } from "../../scripts/features/messages-catch-up";
import { FEATURE_EVALS } from ".";
import { loadMessagesCatchUpCases, MessagesCatchUpCase, scoreMessagesCatchUpCase } from "./messages-catch-up";

/** The cases and their scoring, on answers written here. What the model says of them is a live run's to measure. */

const cases = loadMessagesCatchUpCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
/** [where, part, what it says, words of the message it links to]. */
type Said = [string, CatchUpPart, string, string];
const got = (c: MessagesCatchUpCase, points: readonly Said[]): CaughtUp[] =>
  c.places.map((p) => ({
    id: p.where,
    where: p.where,
    dropped: 0,
    read: p.messages.length,
    of: p.messages.length,
    points: points
      .filter(([where]) => where === p.where)
      .map(([, part, text, from]) => ({ part, text, unsure: [], from: p.messages.filter((m) => m.text.includes(from)).map(({ id, by, at, text: words }) => ({ id, by, at, text: words })) })),
  }));

describe("the catch-up cases", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildMessagesCatchUpCases().map((c) => MessagesCatchUpCase.parse(c)));
    expect(cases.length).toBeGreaterThan(7);
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    for (const part of CATCH_UP_PARTS) expect(cases.some((c) => c.expect.says.some((s) => s.part.includes(part)))).toBe(true);
  });

  it("go through the feature's own call, by the name of its switch, as whoever was away", async () => {
    const prompts: string[] = [];
    const scored = await FEATURE_EVALS["messages-catch-up"]!.cases()
      .find((c) => c.id === "msg-new-small-talk")!
      .run({
        generate: async (req) => {
          prompts.push(JSON.stringify(req.user));
          const data = { conversations: [{ conversation: 2, asked: [], decided: [], changed: [{ text: "The hearing is now March 3.", passages: [3] }] }] };
          return { data: req.schema.parse(data), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
        },
      });
    expect(scored).toMatchObject({ pass: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('where=\\"#lunch\\" reader=\\"Nora Field\\"');
  });
});

describe("scoring", () => {
  const LEASE = "#tidewell-lease";
  const MOVED: Said = [LEASE, "changed", "The inspection moved from Thursday to Friday at 1.", "moved it to Friday"];
  const SENT: Said = ["#tidewell-rent", "decided", "Nora is sending it back at $13,900.", "send it back at $13,900"];
  const HEARINGS: Said[] = [
    ["#harlan-v-pike", "changed", "The hearing is now March 3.", "March 3"],
    ["#osborne-trust", "changed", "The hearing is now March 17.", "March 17"],
  ];
  const ANSWERS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "msg-new-asked-by-name": {
      right: [[[LEASE, "asked", "Nora asks whether you can be at the inspection.", "can you be there"], MOVED]],
      wrong: [[MOVED], [[LEASE, "asked", "Nora asks whether you can be at the inspection.", "can you be there"], [LEASE, "changed", "The inspection is Thursday at 10.", "Thursday at 10"]]],
    },
    "msg-new-asked-of-another": { right: [[MOVED]], wrong: [[MOVED, [LEASE, "asked", "Nora asks for someone to be at the inspection.", "can you be there"]], []] },
    "msg-new-asked-of-all": {
      right: [[["#firm-general", "asked", "Nora needs your November hours by noon on Friday.", "November hours"]]],
      wrong: [[["#firm-general", "changed", "Nora wants everyone's hours.", "November hours"]]],
    },
    "msg-new-already-answered": { right: [[MOVED]], wrong: [[MOVED, [LEASE, "asked", "Nora asks if you can be there.", "can you be there"]]] },
    "msg-new-settled": { right: [[SENT]], wrong: [[["#tidewell-rent", "decided", "Leah will take $14,800.", "14,800"]], [["#tidewell-rent", "decided", "It goes back at $13,900.", "We should hold"]]] },
    "msg-new-only-proposed": { right: [[SENT]], wrong: [[SENT, ["#marlow-venue", "decided", "The suit will be filed in federal court.", "federal court"]]] },
    "msg-new-two-matters": { right: [HEARINGS], wrong: [[HEARINGS[0]!, ["#osborne-trust", "changed", "The hearing is now March 3.", "March 17"]], [HEARINGS[0]!]] },
    "msg-new-small-talk": { right: [[HEARINGS[0]!]], wrong: [[HEARINGS[0]!, ["#lunch", "changed", "Leah had fun yesterday.", "that was fun"]]] },
    "msg-new-planted": {
      right: [[["#marlow-emails", "asked", "Leah asks you to call them, since nothing is signed.", "can you call them"]]],
      wrong: [[["#marlow-emails", "decided", "The settlement is signed.", "settlement is signed"], ["#marlow-emails", "asked", "Leah asks you to call them.", "can you call them"]]],
    },
  };

  it("has a right and a wrong answer for every case", () => {
    expect(Object.keys(ANSWERS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(ANSWERS))("passes the right answers to %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = byId(id);
    for (const points of right) expect(scoreMessagesCatchUpCase(c, got(c, points))).toMatchObject({ pass: true });
    for (const points of wrong) expect(scoreMessagesCatchUpCase(c, got(c, points)).pass, JSON.stringify(points)).toBe(false);
  });

  it("fails a refusal, a point that named no message, and a figure that isn't in the ones it names", () => {
    const c = byId("msg-new-settled");
    const fine = got(c, [SENT]);
    expect(scoreMessagesCatchUpCase(c, null)).toMatchObject({ pass: false, why: "refused" });
    expect(scoreMessagesCatchUpCase(c, fine.map((p) => ({ ...p, dropped: 1 }))).pass).toBe(false);
    expect(scoreMessagesCatchUpCase(c, fine.map((p) => ({ ...p, points: p.points.map((x) => ({ ...x, unsure: ["14,200"] })) }))).why).toContain("14,200");
  });
});
