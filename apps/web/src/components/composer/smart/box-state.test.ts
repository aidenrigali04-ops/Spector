import { describe, expect, it } from "vitest";
import { composerReducer, INITIAL_COMPOSER, type ComposerAction } from "@/lib/composer-state";
import { chipOf, OBJ, type SmartChip } from "@/lib/smart/chips";
import { buildNames, NO_NAMES } from "@/lib/smart/names";
import { initSmart, smartReducer, type SmartState } from "@/lib/smart/state";
import type { ComposerChat } from "../composer-parts";
import { chatStatusLine, chosenScope, CLIENT_PLACEHOLDER, DOCUMENT_PLACEHOLDER, initWithChat, MATTER_PLACEHOLDER, offeredHere, PLACEHOLDER, placeholderFor, scopeFor, statusOf } from "./box-state";

/* What the member's box starts with, what it says about itself, and what a chat sent from it is about. */

const onAsk = async () => true;
const chat = (over: Partial<ComposerChat> = {}): ComposerChat => ({ onAsk, ...over });
const box = (...actions: ComposerAction[]) => actions.reduce(composerReducer, INITIAL_COMPOSER);
const MATTER: ComposerAction = { type: "setMatter", matter: { id: "m1", name: "Bellhaven contract dispute", locked: true, clientId: "k1" } };
const CLIENT: ComposerAction = { type: "setClient", client: { id: "k1", name: "Bellhaven", locked: false } };
const BRIEF: ComposerAction = { type: "attachDocument", document: { name: "brief.pdf", text: "See 550 U.S. 544." } };
const LEASE = chipOf({ kind: "document", id: "d1", label: "Lease amendment" });
const RIDGEWAY = chipOf({ kind: "matter", id: "m3", label: "Ridgeway acquisition review" });
const NAMES = buildNames([
  { kind: "matter", id: "m3", name: "Ridgeway acquisition review", detail: null, clientId: "k3", clientName: "Ridgeway Holdings LLC" },
  { kind: "document", id: "d1", name: "Lease amendment", detail: null },
]);
/** The box with a sentence in it: its words, then a chip. */
const saying = (from: SmartState, words: string, chip?: SmartChip) =>
  smartReducer(from, { type: "say", sentence: { scan: chip ? `${words}${OBJ}` : words, chips: chip ? [{ at: words.length, chip }] : [] } });
const smart = (...actions: ComposerAction[]) => initSmart(box(...actions));

describe("the empty box's words", () => {
  it("say what the next question is about, a document before its matter", () => {
    expect(placeholderFor(box(), "ask")).toBe(PLACEHOLDER);
    expect(placeholderFor(box(MATTER), "ask")).toBe(MATTER_PLACEHOLDER);
    expect(placeholderFor(box(CLIENT), "ask")).toBe(CLIENT_PLACEHOLDER);
    expect(placeholderFor(box(MATTER, BRIEF), "ask")).toBe(DOCUMENT_PLACEHOLDER);
    expect(placeholderFor(box(BRIEF), "citations")).toBe(DOCUMENT_PLACEHOLDER);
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
    expect(statusOf(smart(), chat())).toEqual({ text: "Nothing in context · Quick", quiet: true });
    expect(statusOf(saying(smart(), "What is a lien?"), chat())).toEqual({ text: "Nothing in context · Quick", quiet: true });
    expect(statusOf(saying(smart(), "What does it say in ", LEASE), chat())).toEqual({ text: "In context: Lease amendment · Quick", quiet: false });
    expect(statusOf(smart(CLIENT), chat())).toEqual({ text: "In context: Bellhaven · Quick", quiet: false });
  });

  it("says in a chat what the next answer reads", () => {
    const reading = chat({ reads: true, filedChecks: 1, currentDocument: { name: "brief.pdf", text: "x" } });
    expect(statusOf(saying(smart(MATTER), "Compare it with ", LEASE), reading)).toEqual({ text: chatStatusLine(box(MATTER), reading, ["Lease amendment"]), quiet: false });
    expect(chatStatusLine(box(MATTER), reading, ["Lease amendment"])).toMatch(/^Reads brief\.pdf, Lease amendment · Bellhaven contract dispute.*1 filed check · Quick$/);
  });

  it("says what Send opens where the answer isn't in the chat", () => {
    const all = offeredHere({ services: true, invoices: true, agreements: true });
    const state = saying(initSmart(box(), all), "Bill ", RIDGEWAY);
    expect(state.fn).toBe("invoice");
    expect(statusOf(state, chat())).toEqual({ text: "Opens an invoice with their unbilled time. Nothing is sent until you send it.", quiet: false });
  });
});
