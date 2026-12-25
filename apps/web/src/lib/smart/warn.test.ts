import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence } from "./chips";
import { buildNames, type NameEntry } from "./names";
import { chipFor } from "./recognize";
import { warningsOf, type WarnReading } from "./warn";

const MARK: NameEntry = { kind: "person", id: "mark", name: "Mark Whitfield", detail: null, opposed: { role: "Opposing counsel", matter: "Bellhaven contract dispute" } };
const SAM: NameEntry = { kind: "person", id: "sam", name: "Sam Reyes", detail: null, member: true };
const MEMO: NameEntry = { kind: "document", id: "memo", name: "Research memo", detail: null, privileged: true };
const LETTER: NameEntry = { kind: "document", id: "letter", name: "Demand letter", detail: null };
const s = (scan: string, ...chips: ReturnType<typeof chipOf>[]): Sentence => {
  let n = 0;
  return { scan, chips: [...scan].flatMap((c, at) => (c === OBJ ? [{ at, chip: chips[n++]! }] : [])) };
};
const read = (over: Partial<WarnReading> = {}): WarnReading => ({ fn: "message", names: buildNames([MARK, SAM, MEMO, LETTER]), now: { date: "2026-12-23", time: "10:00" }, kept: [], cases: new Map(), day: new Map(), ...over });
const at = (date: string, time: string | null) => chipOf({ kind: "date", label: "then", date, time });

describe("warnings", () => {
  it("stops a privileged document on its way to the other side", () => {
    expect(warningsOf(s(`Send ${OBJ} to ${OBJ}`, chipFor(MEMO), chipFor(MARK)), read())).toEqual([
      { at: 5, tone: "problem", text: "Research memo is marked privileged, and Mark Whitfield is opposing counsel in Bellhaven contract dispute.",
        short: "Marked privileged", fixes: [{ do: "remove", at: 5, label: "Leave it out" }] },
    ]);
    // Anything else to them is only pointed out, and to our own side nothing is said.
    expect(warningsOf(s(`Send ${OBJ} to ${OBJ}`, chipFor(LETTER), chipFor(MARK)), read())).toMatchObject([{ at: 10, tone: "warn", fixes: [] }]);
    expect(warningsOf(s(`Send ${OBJ} to ${OBJ}`, chipFor(MEMO), chipFor(SAM)), read())).toEqual([]);
    expect(warningsOf(s(`What does ${OBJ} say about ${OBJ}?`, chipFor(MEMO), chipFor(MARK)), read({ fn: "ask" }))).toEqual([]);
    // A letter to them is written from it just the same.
    expect(warningsOf(s(`Draft a letter to ${OBJ} from ${OBJ}`, chipFor(MARK), chipFor(MEMO)), read({ fn: "draft" }))).toMatchObject([{ at: 25, short: "Marked privileged" }]);
    expect(warningsOf(s(`Draft a letter to ${OBJ}`, chipFor(MARK)), read({ fn: "draft" }))).toEqual([]);
  });

  it("stops one kept from the last question too, once, and lets go of it", () => {
    const memo = { id: "memo", name: "Research memo, Notice", part: "Notice" };
    const letter = { id: "letter", name: "Demand letter", part: null };
    const to = s(`Tell ${OBJ} we accept`, chipFor(MARK));
    expect(warningsOf(to, read({ kept: [letter, memo] }))).toEqual([
      { at: null, tone: "problem", text: "Research memo, Notice is marked privileged, and Mark Whitfield is opposing counsel in Bellhaven contract dispute.",
        short: "Marked privileged", fixes: [{ do: "drop", read: memo, label: "Leave it out" }] },
    ]);
    // Named as well, it's said where it's named.
    expect(warningsOf(s(`Send ${OBJ} to ${OBJ}`, chipFor(MEMO), chipFor(MARK)), read({ kept: [memo] })).map((w) => w.at)).toEqual([5]);
    expect(warningsOf(to, read({ kept: [letter] }))).toMatchObject([{ at: 5, short: "To the other side" }]);
    expect(warningsOf(to, read({ fn: "ask", kept: [memo] }))).toEqual([]);
  });

  it("says when someone is busy, and offers times that would do", () => {
    const day = new Map([["2026-12-25 10:00", { busy: { name: "Sam Reyes", until: "11:00" }, free: ["11:00", "09:00", "14:00"] }]]);
    const call = s(`Call ${OBJ} ${OBJ}`, chipFor(SAM), at("2026-12-25", "10:00"));
    expect(warningsOf(call, read({ fn: "event", day }))).toEqual([
      {
        at: 7,
        tone: "warn",
        text: "Sam is busy until 11 AM.",
        short: "Sam is busy then",
        fixes: [
          { do: "time", at: 7, date: "2026-12-25", time: "11:00", label: "11 AM" },
          { do: "time", at: 7, date: "2026-12-25", time: "09:00", label: "9 AM" },
        ],
      },
    ]);
    expect(warningsOf(call, read({ fn: "event" }))).toEqual([]);
    const none = new Map([["2026-12-25 10:00", { busy: { name: "You", until: "17:00" }, free: [] }]]);
    expect(warningsOf(call, read({ fn: "event", day: none }))[0]!.text).toBe("You're busy until 5 PM. There's no free time left that day.");
    const away = new Map([["2026-12-25 10:00", { busy: { name: "Sam Reyes", until: null, away: true }, free: [] }]]);
    expect(warningsOf(call, read({ fn: "event", day: away }))[0]).toMatchObject({ short: "Sam is away then", text: "Sam is out of office then. There's no free time left that day." });
    const long = new Map([["2026-12-25 10:00", { busy: { name: "Sam Reyes", until: null }, free: ["09:00"] }]]);
    expect(warningsOf(call, read({ fn: "event", day: long }))[0]!.text).toBe("Sam is busy for the rest of that day.");
  });

  it("notices a day that has gone by, for a meeting", () => {
    expect(warningsOf(s(`Meet ${OBJ}`, at("2026-12-21", "10:00")), read({ fn: "event" }))[0]!.text).toBe("Mon, Dec 21, 10 AM has gone by.");
    expect(warningsOf(s(`Meet ${OBJ}`, at("2026-12-23", "09:00")), read({ fn: "event" }))).toHaveLength(1);
    expect(warningsOf(s(`Meet ${OBJ}`, at("2026-12-23", null)), read({ fn: "event" }))).toEqual([]);
    expect(warningsOf(s(`Tell them what happened ${OBJ}`, at("2026-12-21", null)), read())).toEqual([]);
  });

  it("says what the book prints where a citation points", () => {
    const cite = chipOf({ kind: "case", label: "Varghese v. China S. Airlines Co., 925 F.3d 1339" });
    const cases = new Map([[cite.label, { state: "problem" as const, said: "Page 1339 is inside Miami-Dade County v. Tanis, pages 1328 to 1341.", note: "Varghese isn’t on it.", link: { href: "https://www.courtlistener.com/c/F.3d/925/1339/", label: "Open it on CourtListener" } }]]);
    expect(warningsOf(s(`Is ${OBJ} good law?`, cite), read({ fn: "ask", cases }))).toMatchObject([{ at: 3, tone: "problem", fixes: [{ do: "open" }] }]);
    expect(warningsOf(s(`Is ${OBJ} good law?`, cite), read({ fn: "ask" }))).toEqual([]);
  });
});
