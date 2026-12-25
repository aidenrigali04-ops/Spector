// @vitest-environment jsdom
import { textBody, type MessageRow } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { newEventFrom, titleFrom } from "./from-message";
import type { Place } from "./use-messages";

const message = (text: string) => ({ id: "m1", channelId: "c1", body: textBody(text), bodyText: text }) as MessageRow;
const where = (more: Partial<Place>): Place => ({ id: "c1", kind: "open", title: "#vendor-nda", canPost: true, ...more });
const asked = (m: MessageRow, place: Partial<Place>) => {
  const href = newEventFrom(m, where(place))!;
  expect(href.startsWith("/calendar/event/new?")).toBe(true);
  return Object.fromEntries(new URLSearchParams(href.slice(href.indexOf("?") + 1)));
};
const LINK = `${location.origin}/messages/c1?m=m1`;

describe("an event from a message", () => {
  it("is called by its first line, leads back to it, and is on its channel's matter", () => {
    const m = message("  Call with Bell's counsel & the clerk\nThursday works");
    expect(asked(m, {})).toEqual({ title: "Call with Bell's counsel & the clerk", description: `From a message in #vendor-nda: ${LINK}` });
    expect(asked(m, { kind: "matter", title: "#bell-dispute", matterId: "matter-1" })).toEqual({ title: "Call with Bell's counsel & the clerk", description: `From a message in #bell-dispute: ${LINK}`, matter: "matter-1" });
  });

  it("has no words from where fewer people read than see the calendar", () => {
    const m = message("We're letting Morgan go");
    for (const kind of ["private", "client"] as const) expect(asked(m, { kind, title: "#partners" })).toEqual({ description: `From a message: ${LINK}` });
  });

  it("isn't made from a direct message", () => {
    expect([newEventFrom(message("Lunch?"), where({ kind: "dm" })), newEventFrom(message("Lunch?"), where({ kind: "group_dm" })), newEventFrom(message("Lunch?"), undefined)]).toEqual([null, null, null]);
  });
});

it("a title is a message's first line, cut where a title has to end", () => {
  expect(titleFrom("\n\nFile the answer\nby Friday")).toBe("File the answer");
  expect(titleFrom("x".repeat(400))).toHaveLength(300);
  expect(titleFrom("")).toBe("");
});
