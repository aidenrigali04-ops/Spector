// @vitest-environment jsdom
import { composeMessage, textBody, type MessageRecord, type MessageRow } from "@spector/core/messages";
import { describe, expect, it } from "vitest";
import { newEventFrom, titleFrom } from "./from-message";
import type { Place } from "./use-messages";

const message = (text: string) => ({ id: "m1", channelId: "c1", body: textBody(text), bodyText: text }) as MessageRow;
const where = (more: Partial<Place>): Place => ({ id: "c1", kind: "open", title: "#vendor-nda", canPost: true, ...more });
const asked = (m: MessageRow, place: Partial<Place>) => {
  const href = newEventFrom(m, where(place));
  expect(href.startsWith("/calendar/event/new?")).toBe(true);
  return Object.fromEntries(new URLSearchParams(href.slice(href.indexOf("?") + 1)));
};
const LINK = `${location.origin}/messages/c1?m=m1`;

const hale: MessageRecord = { kind: "matter", id: "5eed0000-0000-4000-8000-00000000a771", title: "Hale v. Ortiz" };
const bell: MessageRecord = { kind: "matter", id: "5eed0000-0000-4000-8000-00000000a772", title: "Bell v. Coastline" };
const client: MessageRecord = { kind: "client", id: "5eed0000-0000-4000-8000-0000000c11e1", title: "Hale Properties" };
/** A message whose @names are these records. */
const naming = (text: string, ...records: MessageRecord[]) =>
  ({ ...message(text), ...composeMessage({ text, mentions: records.map(({ kind, id, title }) => ({ kind, id, label: title, name: title })) }), records }) as MessageRow;

describe("an event from a message", () => {
  it("is on the one matter the message names, and says so", () => {
    const m = naming("Call about @Hale v. Ortiz", hale);
    expect(asked(m, {})).toMatchObject({ title: "Call about Hale v. Ortiz", matter: hale.id });
    // Its channel's comes first, and with two there's no telling.
    expect(asked(m, { kind: "matter", matterId: "matter-1" })).toMatchObject({ title: "Call about …", matter: "matter-1" });
    expect(asked(naming("Compare @Hale v. Ortiz and @Bell v. Coastline", hale, bell), {})).toEqual({ title: "Compare … and …", description: `From a message in #vendor-nda: ${LINK}` });
    expect(asked(m, { kind: "private" })).toEqual({ description: `From a message: ${LINK}` });
  });

  it("is called by its first line, leads back to it, and is on its channel's matter", () => {
    const m = message("  Call with Bell's counsel & the clerk\nThursday works");
    expect(asked(m, {})).toEqual({ title: "Call with Bell's counsel & the clerk", description: `From a message in #vendor-nda: ${LINK}` });
    expect(asked(m, { kind: "matter", title: "#bell-dispute", matterId: "matter-1" })).toEqual({ title: "Call with Bell's counsel & the clerk", description: `From a message in #bell-dispute: ${LINK}`, matter: "matter-1" });
  });

  it("has no words from where fewer people read than see the calendar", () => {
    const m = message("We're letting Morgan go");
    for (const kind of ["private", "client"] as const) expect(asked(m, { kind, title: "#partners" })).toEqual({ description: `From a message: ${LINK}` });
  });
});

describe("a title from a message", () => {
  it("is its first line, cut where a title has to end", () => {
    expect(titleFrom(message("\n\nFile the answer\nby Friday"))).toBe("File the answer");
    expect(titleFrom(message("x".repeat(400)))).toHaveLength(300);
    expect(titleFrom(message(""))).toBe("");
  });

  it("leaves out the records it names, which whoever reads it may not be able to open", () => {
    expect(titleFrom(naming("Read @Hale v. Ortiz for @Hale Properties", hale, client))).toBe("Read … for …");
    expect(titleFrom(naming("Read @Hale v. Ortiz for @Hale Properties", hale, client), hale.id)).toBe("Read Hale v. Ortiz for …");
    expect(titleFrom(naming("@Hale v. Ortiz", hale))).toBe("");
  });
});
