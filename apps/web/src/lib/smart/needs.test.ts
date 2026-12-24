import { describe, expect, it } from "vitest";
import { chipOf, OBJ, type Sentence, type SmartKind } from "./chips";
import { conflictName, needOf, type NeedReading, type Want } from "./needs";
import type { FunctionId } from "./functions";

let app = "Email";
const s = (scan: string, ...kinds: SmartKind[]): Sentence => {
  let n = 0;
  const chips = [...scan].flatMap((c, at) => (c === OBJ ? [{ at, chip: chipOf({ kind: kinds[n]!, label: kinds[n++] === "app" ? app : "It" }) }] : []));
  return { scan, chips };
};
const need = (fn: FunctionId, of: Sentence, over: Partial<NeedReading> = {}) => {
  const n = needOf(of, { fn, attached: false, scoped: false, begun: false, waved: new Set(), ...over });
  return n && `${n.lead ? `${n.lead} ` : ""}${n.label}${n.must ? " must" : ""}`;
};

describe("what a sentence still needs", () => {
  it("asks who, with the word that belongs before it", () => {
    expect(need("message", s("Email"))).toBe("who?");
    expect(need("message", s("Write a message "))).toBe("to who?");
    expect(need("message", s("Write a message to "))).toBe("who?");
    expect(need("message", s(`Send ${OBJ}`, "document"))).toBe("to who?");
    expect(need("message", s(`Email ${OBJ}`, "person"))).toBeNull();
    expect(need("invoice", s("Create an invoice"))).toBe("for which client?");
    expect(need("invoice", s("Bill"))).toBe("which client?");
    expect(need("agreement", s("Prepare an engagement letter"))).toBe("for who?");
    expect(need("debrief", s("Debrief my call"))).toBe("with who?");
  });

  it("asks a debrief for its notes, until they're there", () => {
    expect(need("debrief", s(`Debrief my call with ${OBJ}`, "person"))).toBe("from your notes?");
    expect(need("debrief", s(`Debrief my call with ${OBJ} from `, "person"))).toBe("your notes?");
    expect(need("debrief", s(`Debrief my call with ${OBJ}`, "person"), { attached: true })).toBeNull();
    expect(need("debrief", s(`Debrief ${OBJ} from ${OBJ}`, "person", "document"))).toBeNull();
    expect(need("debrief", s(`Debrief ${OBJ}: wants to settle, will send the ledger by Friday, asked what a stay costs, call back Monday`, "person"))).toBeNull();
  });

  it("asks who, then when, for a meeting", () => {
    expect(need("event", s("Schedule a call"))).toBe("with who?");
    expect(need("event", s(`Schedule a call with ${OBJ}`, "person"))).toBe("when?");
    expect(need("event", s(`Schedule a call with ${OBJ} ${OBJ}`, "person", "date"))).toBeNull();
    // Nobody goes with these.
    expect(need("event", s("Schedule the hearing"))).toBe("when?");
    for (const said of [`Schedule the hearing for ${OBJ}`, `Block ${OBJ}`, `Calendar the deadline ${OBJ}`]) expect([said, need("event", s(said, "date"))]).toEqual([said, null]);
  });

  it("can't do without a file to read or a name to look up", () => {
    expect(need("review", s("Review"))).toBe("which file? must");
    expect(need("review", s("Review the"))).toBe("which file? must");
    expect(need("review", s("Review this"), { attached: true })).toBeNull();
    // In a chat it may be about what was just said, so it can go.
    expect(need("review", s("Review this for deadlines"), { begun: true })).toBe("which file?");
    expect(need("citations", s("Check the citations"))).toBe("in which file? must");
    expect(need("citations", s(`Is ${OBJ} real`, "case"))).toBeNull();
    expect(need("conflicts", s("Check for conflicts"))).toBe("with which name? must");
    expect(need("conflicts", s("Check for conflicts with Coastline Freight"))).toBeNull();
  });

  it("asks who a letter is to, once the words get there", () => {
    expect(need("draft", s("Draft a demand letter"))).toBeNull();
    expect(need("draft", s("Draft a demand letter to "))).toBe("who?");
    expect(need("draft", s(`Draft a demand letter to ${OBJ}`, "person"))).toBeNull();
    expect(need("draft", s("Draft a motion to"))).toBeNull();
  });

  it("lets a stranger be somebody, a chat's client be the client, and a wave be a wave", () => {
    expect(need("message", s("Email the clerk"))).toBeNull();
    expect(need("event", s("Call with Jordan"))).toBe("when?");
    expect(need("invoice", s("Create an invoice"), { scoped: true })).toBeNull();
    expect(need("strategy", s("Build a strategy"), { scoped: true })).toBeNull();
    expect(need("strategy", s("Build a strategy for a tenant whose landlord changed the locks"))).toBeNull();
    expect(need("message", s("Email"), { waved: new Set<Want>(["who"]) })).toBeNull();
    expect(need("event", s(`Meet ${OBJ}`, "person"), { waved: new Set<Want>(["time"]) })).toBeNull();
    expect(need("ask", s("What is"))).toBeNull();
    expect(need("message", s(""))).toBeNull();
  });

  it("reads an app's chip as the word it stands for: in the box, Email is a chip too", () => {
    app = "Email";
    for (const said of [`${OBJ} the clerk`, `${OBJ} John Smith about the hearing`, `Please ${OBJ} opposing counsel`, `Send an ${OBJ} to the clerk`]) expect([said, need("message", s(said, "app"))]).toEqual([said, null]);
    for (const said of [OBJ, `Please ${OBJ}`]) expect([said, need("message", s(said, "app"))]).toEqual([said, "who?"]);
    for (const said of [`${OBJ} about the lease`, `Send an ${OBJ}`, `Write a short ${OBJ} saying we accept`]) expect([said, need("message", s(said, "app"))]).toEqual([said, "to who?"]);
    app = "Zoom";
    expect(need("event", s(OBJ, "app"))).toBe("with who?");
    expect(need("event", s(`${OBJ} John Smith`, "app"))).toBe("when?");
  });

  it("finds the name to look up", () => {
    expect(conflictName(s("Run a conflict check on Coastline Freight."))).toBe("Coastline Freight");
    expect(conflictName(s("check Jordan Pike for conflicts"))).toBe("Jordan Pike");
    expect(conflictName(s(`Check for conflicts with ${OBJ}`, "client"))).toBe("It");
    expect(conflictName(s("Check for conflicts with "))).toBe("");
  });
});
