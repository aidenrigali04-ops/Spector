import { describe, expect, it } from "vitest";
import { composerReducer, INITIAL_COMPOSER, type ComposerAction } from "@/lib/composer-state";
import { chipOf, OBJ, type SmartChip } from "@/lib/smart/chips";
import { buildNames, NO_NAMES } from "@/lib/smart/names";
import { initSmart, smartReducer, type SmartState } from "@/lib/smart/state";
import type { ComposerChat } from "../composer-parts";
import { chatStatusLine, chosenScope, CLIENT_PLACEHOLDER, DOCUMENT_PLACEHOLDER, DOCUMENTS_PLACEHOLDER, initWithChat, MATTER_PLACEHOLDER, offeredHere, PLACEHOLDER, placeholderFor, readsNamed, scopeFor, statusOf } from "./box-state";

/* What the member's box starts with, what it says about itself, and what a chat sent from it is about. */

const onAsk = async () => true;
const chat = (over: Partial<ComposerChat> = {}): ComposerChat => ({ onAsk, ...over });
const box = (...actions: ComposerAction[]) => actions.reduce(composerReducer, INITIAL_COMPOSER);
const MATTER: ComposerAction = { type: "setMatter", matter: { id: "m1", name: "Bellhaven contract dispute", locked: true, clientId: "k1" } };
const CLIENT: ComposerAction = { type: "setClient", client: { id: "k1", name: "Bellhaven", locked: false } };
const BRIEF: ComposerAction = { type: "attachDocument", document: { name: "brief.pdf", text: "See 550 U.S. 544." } };
const LEASE = chipOf({ kind: "document", id: "d1", label: "Lease amendment" });
const MEMO = chipOf({ kind: "document", id: "d2", label: "Notice memo" });
/** The last question read these: they stay. */
const kept = (...chips: SmartChip[]): ComposerAction => ({ type: "askSent", reads: chips.map((c) => ({ id: c.id!, name: c.label, part: c.part })) });
const RIDGEWAY = chipOf({ kind: "matter", id: "m3", label: "Ridgeway acquisition review" });
const NAMES = buildNames([
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: null, clientId: "k3", clientName: "Ridgeway Holdings LLC" },
  { kind: "document", id: "d1", name: "Lease amendment", detail: null },
]);
/** The box with a sentence in it: its words, then a chip. */
const saying = (from: SmartState, words: string, chip?: SmartChip) =>
  smartReducer(from, { type: "say", sentence: { scan: chip ? `${words}${OBJ}` : words, chips: chip ? [{ at: words.length, chip }] : [] } });
const smart = (...actions: ComposerAction[]) => initSmart(box(...actions));
const status = (state: SmartState, c: ComposerChat = chat()) => statusOf(state, NAMES, c);

describe("the empty box's words", () => {
  it("say what the next question is about, a document before its matter", () => {
    expect(placeholderFor(box(), "ask")).toBe(PLACEHOLDER);
    expect(placeholderFor(box(MATTER), "ask")).toBe(MATTER_PLACEHOLDER);
    expect(placeholderFor(box(CLIENT), "ask")).toBe(CLIENT_PLACEHOLDER);
    expect(placeholderFor(box(MATTER, BRIEF), "ask")).toBe(DOCUMENT_PLACEHOLDER);
    expect(placeholderFor(box(BRIEF), "citations")).toBe(DOCUMENT_PLACEHOLDER);
    expect(placeholderFor(box(kept(LEASE)), "ask")).toBe(DOCUMENT_PLACEHOLDER);
    expect(placeholderFor(box(BRIEF, kept(LEASE)), "ask")).toBe(DOCUMENTS_PLACEHOLDER);
  });

  it("say what a chosen function needs, whatever is attached", () => {
    expect(placeholderFor(box(MATTER, BRIEF), "research")).toBe("What should Spector research?");
    expect(placeholderFor(box(MATTER), "event")).toBe("Who with, and when?");
  });
});

describe("what is offered", () => {
  it("is only what works here: no invoices without billing, no agreement where none can start, no lookups without the firm's names", () => {
    const all = offeredHere({ services: true, invoices: true, agreements: true });
    expect(all.size).toBe(12);
    const plain = offeredHere({ services: false, invoices: false, agreements: false });
    expect([...all].filter((f) => !plain.has(f))).toEqual(["conflicts", "agreement", "invoice", "event"]);
  });
});

describe("the first state", () => {
  it("holds the chat's matter before its client, and the document it starts with", () => {
    const both = initWithChat("thorough", chat({ matter: { id: "m1", name: "Bellhaven contract dispute", locked: true, clientId: "k1" }, client: { id: "k9", name: "Other", locked: true }, initialDocument: { name: "brief.pdf", text: "x" }, storedDocument: { name: "old.pdf" } }), "Is it timely?");
    expect(both.chips.map((c) => [c.kind, c.name])).toEqual([["matter", "Bellhaven contract dispute"], ["paste", "brief.pdf"]]);
    expect(both).toMatchObject({ mode: "thorough", input: "Is it timely?", announcement: null, remember: false, agreements: false });
    expect(chosenScope(both)).toEqual({ kind: "matter", matter: { id: "m1", name: "Bellhaven contract dispute" }, clientId: "k1" });
  });

  it("keeps what the chat's last question read, and says nothing about it", () => {
    const opened = initWithChat("quick", chat({ reads: true, initialReads: [{ id: "d1", name: "Lease amendment", part: null }] }), "");
    expect(opened.chips).toMatchObject([{ kind: "record", name: "Lease amendment" }]);
    expect(opened.announcement).toBeNull();
  });

  it("offers /remember and /send-for-signature only where they work", () => {
    expect(initWithChat("quick", chat({ remember: true, onStartAgreement: () => {} }), "")).toMatchObject({ remember: true, agreements: true, checksOff: false });
    expect(initWithChat("quick", chat({ checksOff: true }), "")).toMatchObject({ checksOff: true });
  });
});

describe("what a question goes to", () => {
  it("is the box's own client or matter, whoever the words name", () => {
    expect(scopeFor(saying(smart(MATTER), "What is new in ", RIDGEWAY), NAMES, chat())).toMatchObject({ kind: "matter", matter: { id: "m1" } });
    expect(scopeFor(saying(smart(CLIENT), "What is new in ", RIDGEWAY), NAMES, chat())).toEqual({ kind: "client", client: { id: "k1", name: "Bellhaven" } });
  });

  it("is what the words name in a new chat, and nothing in one already begun", () => {
    const asked = saying(smart(), "What is new in ", RIDGEWAY);
    expect(scopeFor(asked, NAMES, chat())).toEqual({ kind: "matter", matter: { id: "m3", name: "Ridgeway acquisition review" }, clientId: "k3" });
    expect(scopeFor(asked, NAMES, chat({ reads: true }))).toEqual({ kind: "unfiled" });
    // Nothing to read the names with: nothing named.
    expect(scopeFor(asked, NO_NAMES, chat())).toEqual({ kind: "unfiled" });
  });
});

describe("the line under the box", () => {
  it("is out of sight on Home until there is something in it to see", () => {
    expect(status(smart())).toEqual({ text: "Nothing in context · Quick", quiet: true });
    expect(status(saying(smart(), "What is a lien?"))).toEqual({ text: "Nothing in context · Quick", quiet: true });
    expect(status(saying(smart(), "What does it say in ", LEASE))).toEqual({ text: "In context: Lease amendment · Quick", quiet: false });
    expect(status(smart(CLIENT))).toEqual({ text: "In context: Bellhaven · Quick", quiet: false });
  });

  it("names the matter a new chat is filed on, whose fact sheet it reads", () => {
    const asked = saying(smart(), "What is new in ", RIDGEWAY);
    expect(status(asked)).toEqual({ text: "In context: Ridgeway acquisition review · Quick", quiet: false });
    // Once begun, the chat is about what it was about; and the box's own matter is said once.
    expect(status(asked, chat({ reads: true })).text).not.toContain("Ridgeway");
    expect(status(saying(smart(MATTER), "What is new in ", RIDGEWAY))).toEqual({ text: "In context: Bellhaven contract dispute · Quick", quiet: false });
  });

  it("says in a chat what the next answer reads", () => {
    const reading = chat({ reads: true, filedChecks: 1, currentDocument: { name: "brief.pdf", text: "x" } });
    expect(status(saying(smart(MATTER), "Compare it with ", LEASE), reading)).toEqual({ text: chatStatusLine(box(MATTER), reading, ["Lease amendment"]), quiet: false });
    expect(chatStatusLine(box(MATTER), reading, ["Lease amendment"])).toMatch(/^Reads brief\.pdf, Lease amendment · Bellhaven contract dispute.*1 filed check · Quick$/);
  });

  it("says which of the firm's documents are read again, and which are read only for a check", () => {
    const begun = chat({ reads: true });
    expect(status(smart(kept(LEASE)), begun).text).toBe("Reads Lease amendment · Quick");
    expect(status(saying(smart(kept(LEASE)), "Compare it with ", MEMO), begun).text).toBe("Reads Lease amendment, Notice memo · Quick");
    // A check reads one document: the one attached.
    const checking = saying(smart(BRIEF, kept(LEASE)), "Check the citations in this");
    expect(checking.fn).toBe("citations");
    expect(readsNamed(checking)).toEqual([]);
  });

  it("a message, a letter or notes: names what it's written from, and says a matter's fact sheet isn't", () => {
    const line = (state: SmartState, c?: ComposerChat) => status(state, c).text;
    const message = saying(smart(), "Email Marcus about ", LEASE);
    expect(message.fn).toBe("message");
    expect(status(message)).toEqual({ text: "Writes from what you type and Lease amendment · Quick", quiet: false });
    expect(line(saying(smart(MATTER), "Email Marcus about ", LEASE), chat({ reads: true }))).toBe("Writes from what you type and Lease amendment. The fact sheet isn’t read yet · Quick");
    expect(line(saying(smart(), "Draft a letter to the landlord"))).toBe("Writes from what you type · Quick");
    expect(line(saying(smart(), "Email Marcus what we decided in ", chipOf({ kind: "chat", id: "c1", label: "Rent questions" })))).toBe("Writes from what you type and Rent questions · Quick");
    // What's attached, and what the last question read, too.
    expect(line(saying(smart(BRIEF), "Draft a letter to the landlord"))).toBe("Writes from what you type and brief.pdf · Quick");
    expect(line(saying(smart(kept(LEASE)), "Email Marcus about ", MEMO), chat({ reads: true }))).toBe("Writes from what you type, Lease amendment and Notice memo · Quick");
    expect(line(saying(smart(BRIEF, kept(LEASE)), "Write up my call with Marcus from ", MEMO))).toBe("Writes from what you type, brief.pdf, Lease amendment and 1 other · Quick");
    expect(line(saying(smart(kept(LEASE, MEMO, chipOf({ kind: "document", id: "d3", label: "Notice" }))), "Email Marcus about ", chipOf({ kind: "document", id: "d4", label: "Deed" })))).toBe("Writes from what you type, Lease amendment, Notice memo and 2 others · Quick");
  });

  it("says what Send opens where the answer isn't in the chat", () => {
    const all = offeredHere({ services: true, invoices: true, agreements: true });
    const state = saying(initSmart(box(), all), "Bill ", RIDGEWAY);
    expect(state.fn).toBe("invoice");
    expect(status(saying(initSmart(box(), all), "Check for conflicts with Coastline Freight")).text).toMatch(/^Looks through your clients, former clients and every party/);
    expect(status(state)).toEqual({ text: "Opens an invoice with their unbilled time. Nothing is sent until you send it.", quiet: false });
  });
});
