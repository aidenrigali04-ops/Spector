import type { ChatEvent, ChatFocus } from "@spector/core";
import { describe, expect, it } from "vitest";
import { FIXED_ROLES } from "../profiles";
import { userText } from "../providers/types";
import { answerSystemLayers } from "./compose";
import { converse } from "./converse";
import { FixtureChatModel } from "./fixture";
import { fixtureCheckDeps } from "../../test/conversation-sources";
import { generalRequest } from "./general";
import { answerUserTurn, focusRequest, generalUserTurn } from "./prompt";
import { context, matterContext, recordingModel } from "./test-support";

const RESEARCH: ChatFocus = { kind: "research", jurisdiction: "New York" };
const STRATEGY: ChatFocus = { kind: "strategy", side: "plaintiff", stage: "pre_trial" };

describe("Research and Strategy (the composer's tabs)", () => {
  it("asks for the chosen kind of answer in code's words, outside every data tag", () => {
    const user = userText(answerUserTurn("Is the covenant enforceable?", context({ focus: RESEARCH }), "2026-12-14"));
    expect(user.indexOf(focusRequest(RESEARCH))).toBeGreaterThan(user.indexOf("</question>"));
    // The general answer too, and a continued one is asked for the same thing.
    for (const partial of [undefined, "So far"]) {
      const general = generalUserTurn("How should we proceed?", context({ focus: STRATEGY }), "2026-12-14", partial);
      expect(general.indexOf(focusRequest(STRATEGY))).toBeGreaterThan(general.indexOf("</question>"));
    }
  });

  it("names the side and the stage when they are chosen, and neither when they aren't", () => {
    expect(focusRequest(STRATEGY)).toContain("They act for the plaintiff. Where the matter is: pre-trial.");
    const bare = focusRequest({ kind: "strategy", side: null, stage: null });
    expect(bare).not.toMatch(/act for|Where the matter is/);
  });

  it("leaves a plain question's turn exactly as it was", () => {
    const plain = userText(answerUserTurn("When does it end?", context(), "2026-12-14"));
    expect(userText(answerUserTurn("When does it end?", context({ focus: null }), "2026-12-14"))).toBe(plain);
    expect(plain).not.toMatch(/The member chose/);
    expect(generalRequest("Hello", context(), "quick").user).not.toMatch(/The member chose/);
  });

  it("uses Research's jurisdiction for the turn, in place of the member's default", async () => {
    const { model, requests } = recordingModel((req) =>
      req.binding === FIXED_ROLES.router
        ? { intent: "case_law_question", missing: null, recall: null }
        : req.binding === FIXED_ROLES.extractor
          ? { suggestions: [] }
          : { bottomLine: "Yes.", why: [], missing: [], nextStep: "", notInRecord: false },
    );
    const ctx = matterContext({ jurisdiction: "Texas" });
    const events: ChatEvent[] = [];
    for await (const e of converse(
      { text: "Is a 2-year non-solicit enforceable?", slash: null, mode: "thorough", ctx, messageId: "m", focus: RESEARCH },
      { model, check: fixtureCheckDeps() },
    ))
      events.push(e);
    expect(events.some((e) => e.type === "error")).toBe(false);
    const composed = requests.find((r) => r.context?.purpose === "compose")!;
    const layers = JSON.stringify(composed.system);
    expect(layers).toContain("New York");
    expect(layers).not.toContain("Texas");
    expect(userText(composed.user)).toContain("The member chose Research");
    // The caller's context is never changed.
    expect(ctx.jurisdiction).toBe("Texas");
    expect(JSON.stringify(answerSystemLayers(ctx, "thorough"))).toContain("Texas");
  });

  it("keeps the member's jurisdiction when Research names none, and answers a recorded question as before", async () => {
    const events: ChatEvent[] = [];
    for await (const e of converse(
      {
        text: "Is a grantor who keeps control of a short-term trust taxed on its income?",
        slash: null,
        mode: "thorough",
        ctx: matterContext({ jurisdiction: "Texas" }),
        messageId: "m",
        focus: { kind: "research", jurisdiction: null },
      },
      { model: new FixtureChatModel(), check: fixtureCheckDeps() },
    ))
      events.push(e);
    expect(events.map((e) => e.type)).toContain("final");
    expect(events[0]).toEqual({ type: "routed", intent: "case_law_question" });
  });
});
