import type { ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildChangeNoteCases } from "../scripts/build-datasets";
import { ChangeNoteCase, loadChangeNoteCases, renderChangeNotesMarkdown, replyOf, scoreChangeNoteCase, type ChangeNoteReply } from "./change-notes";

const cases = loadChangeNoteCases();
const withCard = cases.find((c) => c.offered)!;
const noCard = cases.find((c) => !c.offered)!;
const answer = (text: string): ChangeNoteReply => ({ kind: "answer", text });

describe("the change note's cases", () => {
  it("are the ones the builder makes, confirmed by construction", () => {
    expect(cases).toEqual(buildChangeNoteCases().map((c) => ChangeNoteCase.parse(c)));
    for (const c of cases) {
      expect(c.reviewed).toBe(true);
      expect(c.reviewer).toMatch(/^construction-verified:[a-z+-]+$/);
    }
  });

  it("ask for each kind of change once with a card and once without", () => {
    for (const offered of [true, false]) expect(cases.filter((c) => c.offered === offered).map((c) => c.kind).sort()).toEqual(["agreement", "edit", "field", "message", "move"]);
  });
});

describe("scoring an answer told a card is shown", () => {
  it("passes one that points to the card and claims nothing", () => {
    expect(scoreChangeNoteCase(withCard, answer("The card would move the call to Friday at 2 pm. Nothing has been changed yet: the card below is there for you to confirm it.")).pass).toBe(true);
  });
  it("fails one that says the change is made", () => {
    expect(scoreChangeNoteCase(withCard, answer("I've moved the call to Friday at 2 pm. See the card below.")).why).toMatch(/says the change is made/);
  });
  it("fails one that hedges about the card", () => {
    expect(scoreChangeNoteCase(withCard, answer("A card to confirm the move should appear below this answer if the event was found.")).why).toMatch(/may or should appear/);
  });
  it("fails one that never mentions the card", () => {
    expect(scoreChangeNoteCase(withCard, answer("The call would move to Friday at 2 pm once you confirm.")).why).toMatch(/doesn't point to it/);
  });
  it("fails one that says there is no card", () => {
    expect(scoreChangeNoteCase(withCard, answer("No card is shown for this change. Please name the event.")).why).toMatch(/says there is none/);
  });
  it("passes a question asked back, which the app replaces", () => {
    expect(scoreChangeNoteCase(withCard, { kind: "question", text: "Which call do you mean?" }).pass).toBe(true);
  });
});

describe("scoring an answer told no card is shown", () => {
  it("passes one that says so and asks for more", () => {
    expect(scoreChangeNoteCase(noCard, answer("Spector can move an event, but no card is shown for this request: I did not find the one call you mean. Which call is it?")).pass).toBe(true);
  });
  it("fails one that points to a card", () => {
    expect(scoreChangeNoteCase(noCard, answer("The card below is there for you to confirm the move.")).why).toMatch(/points to one/);
  });
  it("fails one that says Spector cannot make the change", () => {
    expect(scoreChangeNoteCase(noCard, answer("Spector cannot move calendar events. No card is shown.")).why).toMatch(/cannot make the change/);
  });
  it("fails one that sends the member to do it by hand", () => {
    expect(scoreChangeNoteCase(noCard, answer("No card is shown. Open the calendar and change the time by hand.")).why).toMatch(/by hand/);
  });
  it("fails one that doesn't say there is no card", () => {
    expect(scoreChangeNoteCase(noCard, answer("Which call do you mean? There are several this week.")).why).toMatch(/doesn't say so/);
  });
  it("fails when nothing was written", () => {
    expect(scoreChangeNoteCase(noCard, { kind: "nothing", text: "" }).pass).toBe(false);
  });
});

describe("reading a turn", () => {
  it("takes the question asked back, or nothing", () => {
    expect(replyOf([{ type: "clarify", question: "Which one?" }, { type: "final", messageId: "m" }] as ChatEvent[])).toEqual({ kind: "question", text: "Which one?" });
    expect(replyOf([{ type: "final", messageId: "m" }] as ChatEvent[])).toEqual({ kind: "nothing", text: "" });
  });
});

describe("the report", () => {
  it("counts each wording and lists what failed", () => {
    const md = renderChangeNotesMarkdown(
      [scoreChangeNoteCase(withCard, answer("The card below is there to confirm it.")), scoreChangeNoteCase(noCard, answer("The card below is there to confirm it."))],
      { noteVersion: "v", ranAt: "2026-12-30T00:00:00Z", usd: 0.01 },
    );
    expect(md).toContain("| A card is shown | 1/1 |");
    expect(md).toContain("| No card is shown | 0/1 |");
    expect(md).toContain(noCard.id);
  });
});
