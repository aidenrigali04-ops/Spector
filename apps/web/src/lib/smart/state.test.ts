import { describe, expect, it } from "vitest";
import { INITIAL_COMPOSER, submission } from "../composer-state";
import { chipOf, OBJ, type Sentence } from "./chips";
import { FUNCTIONS } from "./functions";
import { ALWAYS_OFFERED, initSmart, smartReducer, type SmartAction, type SmartState } from "./state";

const s = (scan: string): Sentence => ({ scan, chips: [] });
const run = (state: SmartState, ...actions: SmartAction[]) => actions.reduce(smartReducer, state);
const say = (scan: string): SmartAction => ({ type: "say", sentence: s(scan) });
const start = () => initSmart(INITIAL_COMPOSER);
const DANA = chipOf({ kind: "person", id: "d", label: "Dana Ellis", raw: "Dana" });
const FILE = { type: "box", action: { type: "attachDocument", document: { name: "brief.docx", text: "See 550 U.S. 544." } } } as const;

describe("the box's state", () => {
  it("follows the words, and the composer's own options follow it", () => {
    expect(run(start(), say("Email Dana the lease")).fn).toBe("message");
    const research = run(start(), say("Research whether a non-solicit is enforceable"));
    expect(research).toMatchObject({ fn: "research", box: { tab: "research" } });
    expect(run(research, say("Research whether a non-solicit is enforceable"), say("What is a lien?"))).toMatchObject({ fn: "ask", box: { tab: "ask" } });
  });

  it("holds what the words said while the next one is typed, and lets go when they rest or send", () => {
    const typing = (scan: string): SmartAction => ({ type: "say", sentence: s(scan), typing: true });
    const bill = run(start(), typing("Email"), typing("Email h"));
    expect(bill).toMatchObject({ fn: "message", held: false });
    // "Meet" books something; "Meet S" says nothing until it's Sam.
    const meet = run(start(), typing("Meet"), typing("Meet S"));
    expect(meet).toMatchObject({ fn: "event", held: true });
    expect(run(meet, { type: "rest" })).toMatchObject({ fn: "ask", held: false });
    // Sent before they paused: read as it stands.
    expect(run(meet, say("Meet S")).fn).toBe("ask");
    expect(run(meet, typing("Meet S")).fn).toBe("event");
    // Something else asked for outright takes over at once, and nothing is held over a new start.
    expect(run(start(), typing("Review"), typing("Review t")).fn).toBe("review");
    expect(run(meet, typing("What is a lien?")).fn).toBe("ask");
    expect(run(meet, typing("")).fn).toBe("ask");
    // Nothing had been said: checking was for the file, and the first word typed is about it.
    expect(run(start(), FILE, typing("T"))).toMatchObject({ fn: "ask", held: false });
    // Within a verb that was chosen, only one of its own.
    const doing = run(start(), typing("Meet"), typing("Meet S"), { type: "pin", pin: { verb: "write" } }, typing("Meet Sa"));
    expect(doing.fn).toBe("draft");
  });

  it("reads a chip as its label wherever the words are read", () => {
    const state = run(start(), { type: "say", sentence: { scan: `Email ${OBJ} today`, chips: [{ at: 6, chip: DANA }] } });
    expect(state.box.input).toBe("Email Dana Ellis today");
    expect(submission(state.box, { chatOn: true })).toMatchObject({ kind: "ask", ask: { text: "Email Dana Ellis today" } });
  });

  it("keeps what the person chose while they write, and lets it go when they start over", () => {
    const pinned = run(start(), { type: "pin", pin: { fn: "message" } });
    expect(pinned.fn).toBe("message");
    const typed = run(pinned, say("T"), say("The hearing moved"));
    expect(typed).toMatchObject({ fn: "message", pin: { fn: "message" } });
    expect(run(typed, say(""))).toMatchObject({ fn: "ask", pin: null });
    // Written over: what was chosen was for other words.
    expect(run(typed, say("W"), say("What is a lien?"))).toMatchObject({ fn: "ask", pin: null });
    expect(run(typed, say("What is a lien?"))).toMatchObject({ fn: "ask", pin: null });
    // Changing the start or the end of it isn't starting over.
    expect(run(typed, say("The hearing moved to Friday")).pin).toEqual({ fn: "message" });
    expect(run(typed, say("So the hearing moved")).pin).toEqual({ fn: "message" });
  });

  it("chooses within a verb", () => {
    const write = run(start(), { type: "pin", pin: { verb: "write" } });
    expect(write.fn).toBe("draft");
    expect(run(write, say("Email Dana")).fn).toBe("message");
    expect(run(write, say("What is a lien?")).fn).toBe("draft");
  });

  it("offers only what works here", () => {
    expect(run(start(), say("Bill Bellhaven for March")).fn).toBe("ask");
    const all = run(start(), { type: "offer", offered: new Set(FUNCTIONS.map((f) => f.id)) }, say("Bill Bellhaven for March"));
    expect(all.fn).toBe("ask");
    expect(run(all, say("Invoice Bellhaven for March")).fn).toBe("invoice");
    expect(run(start(), { type: "pin", pin: { verb: "do" } }).fn).toBe("event");
    expect(ALWAYS_OFFERED.has("invoice")).toBe(false);
  });

  it("checks a document with nothing said, and a brief; a question with two cases in it is asked", () => {
    const attached = run(start(), FILE);
    expect(attached.fn).toBe("citations");
    expect(submission(attached.box, { chatOn: true }).kind).toBe("check");
    expect(run(attached, say("Who wrote this?")).fn).toBe("ask");
    const two = "Bell Atl. Corp. v. Twombly, 550 U.S. 544 (2007); Ashcroft v. Iqbal, 556 U.S. 662 (2009)";
    expect(run(start(), say(two)).fn).toBe("citations");
    const asked = run(start(), say(`Does ${two} still control?`));
    expect(asked.fn).toBe("ask");
    expect(submission(asked.box, { chatOn: true, asks: true }).kind).toBe("ask");
  });

  it("never turns to checking by itself where checks aren't open", () => {
    const shut = () => initSmart({ ...INITIAL_COMPOSER, checksOff: true });
    const attached = run(shut(), FILE);
    expect(attached.fn).toBe("review");
    expect(run(attached, say("Who wrote this?")).fn).toBe("ask");
    expect(run(shut(), say("Bell Atl. Corp. v. Twombly, 550 U.S. 544 (2007); Ashcroft v. Iqbal, 556 U.S. 662 (2009)")).fn).toBe("ask");
    // "Check" chosen is the first of its three that works, and asked for outright it still says so.
    expect(run(shut(), { type: "pin", pin: { verb: "check" } }).fn).toBe("review");
    expect(run(shut(), say("Check the citations in my brief")).fn).toBe("citations");
  });

  it("asks a question once it's told to do without what it can't, until it has it or is chosen again", () => {
    const review = run(start(), say("Review the indemnity terms"));
    expect(review.fn).toBe("review");
    const waved = run(review, { type: "wave", want: "file" });
    expect(waved.fn).toBe("ask");
    expect(run(waved, say("Review the indemnity terms for gaps")).fn).toBe("ask");
    expect(run(waved, FILE).fn).toBe("review");
    expect(run(waved, { type: "pin", pin: { fn: "review" } })).toMatchObject({ fn: "review", pin: { fn: "review" } });
    // What was chosen goes with it.
    expect(run(start(), say("The lease"), { type: "pin", pin: { fn: "review" } }, { type: "wave", want: "file" })).toMatchObject({ fn: "ask", pin: null });
    // Anything it can do without stays what it was.
    expect(run(start(), say("Write a message"), { type: "wave", want: "who" }).fn).toBe("message");
  });

  it("keeps a note in the chat, whatever was chosen and whatever it says", () => {
    const note = "/remember Bellhaven pays late. Email them on the 1st.";
    expect(run(start(), say(note)).fn).toBe("ask");
    expect(run(start(), { type: "pin", pin: { fn: "message" } }, say(note)).fn).toBe("ask");
    expect(run(start(), say("/remember Bell Atl. Corp. v. Twombly, 550 U.S. 544 (2007); Ashcroft v. Iqbal, 556 U.S. 662 (2009)")).fn).toBe("ask");
  });

  it("keeps what was pasted and what is only words, without reading the sentence again", () => {
    const typed = run(start(), say("Email Dana the lease"));
    const marked = run(typed, { type: "say", sentence: { ...s("Email Dana the lease"), plain: ["dana"] }, typing: true });
    expect(marked.sentence.plain).toEqual(["dana"]);
    expect(marked.box).toBe(typed.box);
    expect(run(marked, { type: "say", sentence: { ...s("Email Dana the lease"), plain: ["dana"] }, typing: true })).toBe(marked);
  });

  it("empties once sent, and Up brings the sentence back with its chips", () => {
    const typed = run(start(), { type: "pin", pin: { fn: "message" } }, { type: "say", sentence: { scan: `Email ${OBJ}`, chips: [{ at: 6, chip: DANA }] } });
    const sent = run(typed, { type: "box", action: { type: "askSent" } });
    expect(sent).toMatchObject({ sentence: { scan: "", chips: [] }, pin: null, fn: "ask", box: { input: "" } });
    const back = run(sent, { type: "box", action: { type: "restore" } });
    expect(back).toMatchObject({ sentence: typed.sentence, fn: "message", box: { input: "Email Dana Ellis" } });
    expect(back.sentence).not.toBe(typed.sentence);
    // Never over something being typed.
    const typing = run(sent, say("x"));
    expect(run(typing, { type: "box", action: { type: "restore" } })).toBe(typing);
  });

  it("forgets a wave with the sentence it was for", () => {
    const waved = run(start(), say("Email"), { type: "wave", want: "who" });
    expect([...waved.waved]).toEqual(["who"]);
    expect(run(waved, say("Email the")).waved.size).toBe(1);
    expect(run(waved, say("")).waved.size).toBe(0);
  });
});
