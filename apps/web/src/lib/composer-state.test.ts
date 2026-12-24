import { describe, expect, it } from "vitest";
import {
  ANSWERS_NOT_OPEN_COPY,
  composerReducer,
  canSend,
  chatAsk,
  checkCitationsLabel,
  depthOf,
  INITIAL_COMPOSER,
  initComposer,
  isDocumentChip,
  isLongPaste,
  keptReads,
  LONG_PASTE_CHARS,
  NEED_DOCUMENT_COPY,
  oneDocumentCopy,
  SLASH_COMMANDS,
  slashMatches,
  statusLine,
  submission,
  TYPED_TEXT_NOT_SENT_COPY,
  typedTextNotSent,
  type ComposerAction,
  type ComposerState,
} from "./composer-state";
import type { ComposerTab } from "./composer-tabs";

const reduce = (actions: ComposerAction[], from: ComposerState = INITIAL_COMPOSER) => actions.reduce(composerReducer, from);
const file = (name: string, size: number, type = "application/pdf") => new File([new Uint8Array(1)], name, { type });
function sized(name: string, bytes: number) {
  const f = file(name, 1);
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}
const longText = (words: number) => Array.from({ length: words }, (_, i) => `word${i}`).join(" ");

describe("pastes", () => {
  it("treats a paste over 2,000 characters as long, and 2,000 or fewer as short", () => {
    expect(LONG_PASTE_CHARS).toBe(2000);
    expect(isLongPaste("a".repeat(2001))).toBe(true);
    expect(isLongPaste("a".repeat(2000))).toBe(false);
  });

  it("turns a long paste into a 'Pasted text · N words' chip, leaving the input alone", () => {
    const text = longText(400);
    const s = reduce([{ type: "input", value: "Please check" }, { type: "paste", text }]);
    expect(s.input).toBe("Please check");
    expect(s.chips).toHaveLength(1);
    expect(s.chips[0]).toMatchObject({ kind: "paste", text, label: "Pasted text · 400 words", removeLabel: "Remove pasted text" });
  });

  it("formats the word count with separators", () => {
    const s = reduce([{ type: "paste", text: longText(3400) }]);
    expect(s.chips[0]!.label).toBe("Pasted text · 3,400 words");
  });

  it("leaves a short paste to the input (the reducer does nothing)", () => {
    const s = reduce([{ type: "paste", text: "short" }]);
    expect(s).toEqual(INITIAL_COMPOSER);
  });
});

describe("files", () => {
  it("adds a readable file as a chip with its name and size", () => {
    const s = reduce([{ type: "addFiles", files: [sized("brief.pdf", 1.5 * 1024 * 1024)] }]);
    expect(s.chips[0]).toMatchObject({ kind: "file", label: "brief.pdf · 1.5 MB", removeLabel: "Remove brief.pdf" });
    expect(s.message).toBeNull();
  });

  it("refuses a 5 MB file with the exact copy and adds nothing", () => {
    const s = reduce([{ type: "addFiles", files: [sized("big.pdf", 5 * 1024 * 1024)] }]);
    expect(s.chips).toHaveLength(0);
    expect(s.message).toEqual({ text: "Files up to 4 MB for now", tone: "error" });
  });

  it("refuses a file it can't read", () => {
    const s = reduce([{ type: "addFiles", files: [file("song.mp3", 10, "audio/mpeg")] }]);
    expect(s.chips).toHaveLength(0);
    expect(s.message?.text).toBe("song.mp3 can't be read here. Add a PDF, Word file, text file or photo.");
  });

  it("holds one document per check and says so", () => {
    const s = reduce([{ type: "addFiles", files: [file("a.pdf", 1), file("b.pdf", 1)] }]);
    expect(s.chips.map((c) => c.label.split(" · ")[0])).toEqual(["a.pdf"]);
    expect(s.message).toEqual({ text: oneDocumentCopy("a.pdf"), tone: "error" });
    expect(oneDocumentCopy("a.pdf")).toBe("One document per check for now. Remove a.pdf to add another.");
    const t = reduce([{ type: "paste", text: longText(500) }], s);
    expect(t.chips).toHaveLength(1);
    expect(t.message?.text).toBe(oneDocumentCopy("a.pdf"));
  });

  it("removes a chip by id", () => {
    const s = reduce([{ type: "addFiles", files: [file("a.pdf", 1)] }]);
    const t = reduce([{ type: "remove", id: s.chips[0]!.id }], s);
    expect(t.chips).toHaveLength(0);
  });
});

describe("the slash menu", () => {
  it("registers /cite-check and /remember from one array; the menu offers only /cite-check until /remember is wired (C6)", () => {
    expect(SLASH_COMMANDS.map((c) => [c.name, c.description])).toEqual([
      ["/cite-check", "Check the citations in this draft"],
      ["/remember", "Remember this for later answers"],
      ["/send-for-signature", "Start an agreement to send for signature"],
    ]);
    expect(slashMatches("/").map((c) => c.name)).toEqual(["/cite-check"]);
    expect(slashMatches("/rem")).toEqual([]);
  });

  it("offers /send-for-signature only where a new agreement can be opened, found by its words too", () => {
    expect(slashMatches("/").map((c) => c.id)).toEqual(["cite-check"]);
    expect(slashMatches("/send", { remember: true })).toEqual([]);
    expect(slashMatches("/", { remember: true, agreements: true }).map((c) => c.id)).toEqual([
      "cite-check",
      "remember",
      "send-for-signature",
    ]);
    for (const typed of ["/send", "/sign", "/agreement", "/SEND"])
      expect(slashMatches(typed, { agreements: true }).map((c) => c.id)).toEqual(["send-for-signature"]);
    // Text after it is a message, not a menu query.
    expect(slashMatches("/send-for-signature now", { agreements: true })).toEqual([]);
  });

  it("offers /remember only where it is allowed (a member's chat, C6)", () => {
    expect(slashMatches("/", { remember: true }).map((c) => c.name)).toEqual(["/cite-check", "/remember"]);
    expect(slashMatches("/rem", { remember: true }).map((c) => c.id)).toEqual(["remember"]);
    expect(slashMatches("/rem", { remember: false })).toEqual([]);
    // Once text follows the command it is a message, not a menu query.
    expect(slashMatches("/remember the client prefers email", { remember: true })).toEqual([]);
    const allowed = reduce([{ type: "input", value: "/rem" }], { ...INITIAL_COMPOSER, remember: true });
    expect(allowed.menu.open).toBe(true);
    expect(reduce([{ type: "input", value: "/rem" }]).menu.open).toBe(false);
  });

  it("sends '/remember <text>' as typed, as a chat message", () => {
    const s = reduce([{ type: "input", value: "/remember the client prefers email" }], { ...INITIAL_COMPOSER, remember: true });
    expect(submission(s, { chatOn: true })).toEqual({
      kind: "ask",
      ask: { text: "/remember the client prefers email", mode: "quick", document: null, matterId: null },
    });
  });

  it("opens on '/', filters as you type, and closes when nothing matches", () => {
    let s = reduce([{ type: "input", value: "/" }]);
    expect(s.menu.open).toBe(true);
    expect(slashMatches(s.input).map((c) => c.id)).toEqual(["cite-check"]);
    s = reduce([{ type: "input", value: "/cite" }], s);
    expect(s.menu.open).toBe(true);
    s = reduce([{ type: "input", value: "/zzz" }], s);
    expect(s.menu.open).toBe(false);
    s = reduce([{ type: "input", value: "a /cite" }], s);
    expect(s.menu.open).toBe(false);
  });

  it("moves the active option with wrap-around", () => {
    let s = reduce([{ type: "input", value: "/" }]);
    expect(s.menu.active).toBe(0);
    s = reduce([{ type: "menuMove", delta: 1 }], s);
    expect(s.menu.active).toBe(0); // one option: wraps onto itself
    s = reduce([{ type: "menuMove", delta: -1 }], s);
    expect(s.menu.active).toBe(0);
  });

  it("closes on Esc, keeps the text, and stays closed until the text changes", () => {
    let s = reduce([{ type: "input", value: "/ci" }, { type: "menuClose" }]);
    expect(s.menu.open).toBe(false);
    expect(s.input).toBe("/ci");
    s = reduce([{ type: "input", value: "/cit" }], s);
    expect(s.menu.open).toBe(true);
  });

  it("picking a command clears the command text and closes the menu", () => {
    const s = reduce([{ type: "input", value: "/cite" }, { type: "pickCommand" }]);
    expect(s.input).toBe("");
    expect(s.menu.open).toBe(false);
  });

  it("asks for a document when /cite-check has nothing to check", () => {
    const s = reduce([{ type: "input", value: "/" }, { type: "pickCommand" }, { type: "needDocument" }]);
    expect(NEED_DOCUMENT_COPY).toBe("Add a file or paste a brief to check.");
    expect(s.message).toEqual({ text: NEED_DOCUMENT_COPY, tone: "hint" });
  });
});

describe("what Send does", () => {
  it("has nothing to send when the input is blank and nothing is attached", () => {
    expect(canSend(INITIAL_COMPOSER)).toBe(false);
    expect(submission(INITIAL_COMPOSER)).toEqual({ kind: "none" });
    expect(canSend(reduce([{ type: "input", value: "   " }]))).toBe(false);
  });

  it("checks an attached file, in the chosen mode", () => {
    const f = file("a.pdf", 1);
    const s = reduce([{ type: "addFiles", files: [f] }, { type: "mode", mode: "thorough" }]);
    expect(submission(s)).toEqual({ kind: "check", input: { file: f, mode: "thorough" } });
  });

  it("checks a pasted brief as 'Pasted text'", () => {
    const text = longText(500);
    const s = reduce([{ type: "paste", text }]);
    expect(submission(s)).toEqual({ kind: "check", input: { text, name: "Pasted text", mode: "quick" } });
  });

  it("checks typed text that looks like a brief", () => {
    const text = "See 410 U.S. 113 and 505 U.S. 833.";
    const s = reduce([{ type: "input", value: text }]);
    expect(submission(s)).toEqual({ kind: "check", input: { text, mode: "quick" } });
  });

  it("answers a question honestly and counts its citations", () => {
    const one = reduce([{ type: "input", value: "Is 410 U.S. 113 still good law?" }]);
    expect(submission(one)).toEqual({ kind: "question", text: "Is 410 U.S. 113 still good law?", citations: 1 });
    const none = reduce([{ type: "input", value: "What is a tort?" }]);
    expect(submission(none)).toEqual({ kind: "question", text: "What is a tort?", citations: 0 });
    expect(ANSWERS_NOT_OPEN_COPY).toBe("Answers aren't open yet. Spector can check the citations in a brief.");
    expect(checkCitationsLabel(1)).toBe("Check 1 citation");
    expect(checkCitationsLabel(3)).toBe("Check 3 citations");
  });

  it("records the reply to a question and clears the input", () => {
    const s = reduce([{ type: "input", value: "Is 410 U.S. 113 still good law?" }, { type: "asked", text: "Is 410 U.S. 113 still good law?", citations: 1 }]);
    expect(s.input).toBe("");
    expect(s.reply).toEqual({ text: "Is 410 U.S. 113 still good law?", citations: 1 });
    expect(s.lastSent).toBe("Is 410 U.S. 113 still good law?");
  });

  it("clears the input once typed text is sent on its own, remembering it for Up", () => {
    const s = reduce([{ type: "input", value: "See 410 U.S. 113 and 505 U.S. 833." }, { type: "sent" }]);
    expect(s.input).toBe("");
    expect(s.lastSent).toBe("See 410 U.S. 113 and 505 U.S. 833.");
  });

  it("keeps text typed beside a document in the input after sending, and says it isn't sent", () => {
    for (const attach of [
      { type: "addFiles", files: [file("brief.pdf", 1)] } as ComposerAction,
      { type: "paste", text: longText(500) } as ComposerAction,
    ]) {
      let s = reduce([attach, { type: "input", value: "Focus on the Fourth Circuit cases" }]);
      expect(typedTextNotSent(s)).toBe(true);
      expect(TYPED_TEXT_NOT_SENT_COPY).toBe("Typed text isn't sent with a document yet. Spector checks the document's citations.");
      expect(statusLine(s)).toMatch(/^In context: (1 file|pasted text) · typed text not sent · Quick$/);
      s = reduce([{ type: "sent" }], s);
      expect(s.chips).toHaveLength(0);
      expect(s.input).toBe("Focus on the Fourth Circuit cases");
      expect(s.reply).toBeNull();
      expect(typedTextNotSent(s)).toBe(false);
    }
  });

  it("doesn't warn about a slash command typed beside a document", () => {
    const s = reduce([{ type: "addFiles", files: [file("brief.pdf", 1)] }, { type: "input", value: "/cite" }]);
    expect(typedTextNotSent(s)).toBe(false);
  });

  it("restores the last typed message with Up only when the input is empty", () => {
    let s = reduce([{ type: "input", value: "hello" }, { type: "sent" }, { type: "restore" }]);
    expect(s.input).toBe("hello");
    s = reduce([{ type: "input", value: "other" }, { type: "restore" }], s);
    expect(s.input).toBe("other");
  });
});

describe("the mode and the status line", () => {
  it("defaults to Quick and switches to Thorough", () => {
    expect(INITIAL_COMPOSER.mode).toBe("quick");
    expect(reduce([{ type: "mode", mode: "thorough" }]).mode).toBe("thorough");
  });

  it("reports only what is in context and the mode", () => {
    expect(statusLine(INITIAL_COMPOSER)).toBe("Nothing in context · Quick");
    expect(statusLine(reduce([{ type: "addFiles", files: [file("a.pdf", 1)] }]))).toBe("In context: 1 file · Quick");
    expect(statusLine(reduce([{ type: "paste", text: longText(500) }, { type: "mode", mode: "thorough" }]))).toBe(
      "In context: pasted text · Thorough",
    );
  });

  it("calls a document handed over by its name, and only what was pasted pasted text", () => {
    const s = reduce([{ type: "attachDocument", document: { name: "brief.pdf", text: "The brief." } }]);
    expect(statusLine(s, true, ["Lease amendment"])).toBe("In context: brief.pdf, Lease amendment · Quick");
  });

  it("names the chosen matter, beside a document or on its own", () => {
    const s = reduce([{ type: "setMatter", matter: { id: "m1", name: "Bellhaven contract dispute", locked: false } }]);
    expect(statusLine(s, true)).toBe("In context: Bellhaven contract dispute · Quick");
    expect(statusLine(reduce([{ type: "addFiles", files: [sized("brief.pdf", 2048)] }], s), true)).toBe(
      "In context: 1 file, Bellhaven contract dispute · Quick",
    );
  });

  it("names what the sentence itself brings, after what's attached", () => {
    const s = reduce([{ type: "addFiles", files: [file("a.pdf", 1)] }]);
    expect(statusLine(s, true, ["Lease amendment", "Landlord chat"])).toBe("In context: 1 file, Lease amendment, Landlord chat · Quick");
    expect(statusLine(INITIAL_COMPOSER, true, ["Lease amendment"])).toBe("In context: Lease amendment · Quick");
  });

  it("never names a model or provider", () => {
    const all = JSON.stringify([statusLine(INITIAL_COMPOSER), SLASH_COMMANDS, ANSWERS_NOT_OPEN_COPY, NEED_DOCUMENT_COPY]);
    expect(all).not.toMatch(/claude|anthropic|openai|gpt|lyxe|fyse|sylis|anton/i);
  });
});

describe("the remembered mode", () => {
  it("starts in the stored mode, and in Quick for anything else", () => {
    expect(initComposer("thorough").mode).toBe("thorough");
    expect(initComposer("quick").mode).toBe("quick");
    expect(initComposer("anton-3").mode).toBe("quick");
    expect(initComposer("").mode).toBe("quick");
  });
});

describe("announcements", () => {
  it("announces an attached document once, and a refusal only through the error", () => {
    let s = reduce([{ type: "addFiles", files: [file("brief.pdf", 1)] }]);
    expect(s.announcement).toBe("brief.pdf added");
    s = reduce([{ type: "input", value: "x" }], s);
    expect(s.announcement).toBeNull();
    const refused = reduce([{ type: "addFiles", files: [sized("big.pdf", 5 * 1024 * 1024)] }]);
    expect(refused.announcement).toBeNull();
    expect(refused.message?.tone).toBe("error");
    expect(reduce([{ type: "paste", text: longText(500) }]).announcement).toBe("Pasted text added");
  });

  it("takes a paste, a removal, then the same paste again", () => {
    const text = longText(500);
    let s = reduce([{ type: "paste", text }]);
    s = reduce([{ type: "remove", id: s.chips[0]!.id }], s);
    expect(s.chips).toHaveLength(0);
    s = reduce([{ type: "paste", text }], s);
    expect(s.chips).toHaveLength(1);
    expect(s.message).toBeNull();
    expect(s.chips[0]!.label).toBe("Pasted text · 500 words");
  });
});

describe("messages", () => {
  it("clears a message when the person types", () => {
    const s = reduce([{ type: "addFiles", files: [sized("big.pdf", 5 * 1024 * 1024)] }, { type: "input", value: "x" }]);
    expect(s.message).toBeNull();
  });
});

describe("with chat on (C4)", () => {
  const chat = { chatOn: true };
  const typed = (text: string, from: ComposerState = INITIAL_COMPOSER) => reduce([{ type: "input", value: text }], from);

  it("a typed question is a chat turn, with no document", () => {
    expect(submission(typed("What is a tort?"), chat)).toEqual({ kind: "ask", ask: { text: "What is a tort?", mode: "quick", document: null, matterId: null } });
  });

  it("sends other words than the box holds, trimmed, with everything else as it stands", () => {
    const s = typed("tell them", composerReducer(INITIAL_COMPOSER, { type: "setMatter", matter: { id: "m1", name: "Bellhaven", locked: true } }));
    expect(chatAsk(s, " Write a message: tell them ")).toEqual({ text: "Write a message: tell them", mode: "quick", document: null, matterId: "m1" });
    expect(chatAsk(s, "Is it timely?", { name: "brief.pdf", text: "The brief." }).document).toEqual({ name: "brief.pdf", text: "The brief." });
    // Nothing about chips: a question without any is what it always was.
    expect(chatAsk(s, "Is it timely?")).not.toHaveProperty("chips");
  });

  it("a typed question goes with the attached file or pasted text", () => {
    const f = file("brief.pdf", 10);
    const s = reduce([{ type: "addFiles", files: [f] }, { type: "input", value: "Is it timely?" }]);
    expect(submission(s, chat)).toEqual({ kind: "ask", ask: { text: "Is it timely?", mode: "quick", document: { name: "brief.pdf", file: f }, matterId: null } });
    const text = longText(500);
    const p = reduce([{ type: "paste", text }, { type: "input", value: "Is it timely?" }]);
    expect(submission(p, chat)).toEqual({ kind: "ask", ask: { text: "Is it timely?", mode: "quick", document: { name: "Pasted text", text }, matterId: null } });
  });

  it("with nothing attached, a question goes with the current check's document", () => {
    const current = { name: "brief.pdf", text: "The brief." };
    expect(submission(typed("Is it timely?"), { chatOn: true, currentDocument: current })).toMatchObject({ kind: "ask", ask: { document: current } });
  });

  it("an attached document with no question is still checked", () => {
    const f = file("brief.pdf", 10);
    expect(submission(reduce([{ type: "addFiles", files: [f] }]), chat)).toEqual({ kind: "check", input: { file: f, mode: "quick" } });
  });

  it("the typed-text note and Answers aren't open yet are for chat off only", () => {
    const s = reduce([{ type: "addFiles", files: [file("brief.pdf", 10)] }, { type: "input", value: "Is it timely?" }]);
    expect(typedTextNotSent(s)).toBe(true);
    expect(typedTextNotSent(s, true)).toBe(false);
    expect(statusLine(s, true)).not.toContain("typed text not sent");
    expect(ANSWERS_NOT_OPEN_COPY).toBe("Answers aren't open yet. Spector can check the citations in a brief.");
  });

  it("a matter chip sits beside a document, is sent as the matter, and can't be removed once locked", () => {
    const m = reduce([{ type: "setMatter", matter: { id: "m1", name: "Bellhaven contract dispute", locked: false } }, { type: "addFiles", files: [file("brief.pdf", 10)] }]);
    expect(m.chips.map((c) => c.kind)).toEqual(["matter", "file"]);
    expect(submission(reduce([{ type: "input", value: "Q?" }], m), chat)).toMatchObject({ kind: "ask", ask: { matterId: "m1" } });
    const matterChip = m.chips[0]!;
    expect(reduce([{ type: "remove", id: matterChip.id }], m).chips.map((c) => c.kind)).toEqual(["file"]);
    const locked = reduce([{ type: "setMatter", matter: { id: "m1", name: "Bellhaven contract dispute", locked: true } }]);
    expect(reduce([{ type: "remove", id: locked.chips[0]!.id }], locked).chips).toHaveLength(1);
  });

  it("a document handed over from a check becomes a chip with its name", () => {
    const s = reduce([{ type: "attachDocument", document: { name: "brief.pdf", text: "The brief." } }]);
    expect(s.chips).toMatchObject([{ kind: "paste", name: "brief.pdf", text: "The brief." }]);
  });

  it("after a question is sent the input clears and the document stays for the next one", () => {
    const s = reduce([{ type: "attachDocument", document: { name: "brief.pdf", text: "The brief." } }, { type: "input", value: "Q?" }, { type: "askSent" }]);
    expect(s.input).toBe("");
    expect(s.chips).toHaveLength(1);
    expect(s.lastSent).toBe("Q?");
  });

  it("a chat's document kept after a reload is a chip with its name; a question goes with it kept, never its text", () => {
    const s = reduce([{ type: "keptDocument", document: { name: "lease.pdf" } }]);
    expect(s.chips).toMatchObject([{ kind: "stored", name: "lease.pdf", removeLabel: "Remove lease.pdf" }]);
    expect(submission(reduce([{ type: "input", value: "When does it end?" }], s), chat)).toEqual({
      kind: "ask",
      ask: { text: "When does it end?", mode: "quick", document: { name: "lease.pdf", kept: true }, matterId: null },
    });
    // Its text isn't here: it can't be checked, and alone it sends nothing.
    expect(canSend(s)).toBe(false);
    expect(submission(s, chat)).toEqual({ kind: "none" });
  });

  it("a kept document is replaced by a new one, and removing it leaves no document", () => {
    const s = reduce([{ type: "keptDocument", document: { name: "lease.pdf" } }]);
    expect(reduce([{ type: "remove", id: s.chips[0]!.id }], s).chips).toEqual([]);
    const replaced = reduce([{ type: "attachDocument", document: { name: "notice.pdf", text: "The notice." } }], s);
    expect(replaced.chips).toMatchObject([{ kind: "paste", name: "notice.pdf" }]);
  });

  it("the firm's documents a question read stay for the next one, in place of the last one's, until they're removed", () => {
    const lease = { id: "d1", name: "Lease amendment", part: null };
    const rent = { id: "d1", name: "Lease amendment, Rent", part: "Rent" };
    const memo = { id: "d2", name: "Notice memo", part: null };
    const first = reduce([{ type: "input", value: "Q?" }, { type: "askSent", reads: [lease, memo] }]);
    expect(first.chips).toMatchObject([
      { kind: "record", label: "Lease amendment", removeLabel: "Remove Lease amendment" },
      { kind: "record", label: "Notice memo" },
    ]);
    expect(keptReads(first)).toEqual([lease, memo]);
    // None is what a check or an upload is sent with, and alone they send nothing.
    expect(first.chips.some(isDocumentChip)).toBe(false);
    expect(canSend(first)).toBe(false);
    // One that is read again keeps its chip, so nothing blinks.
    const next = reduce([{ type: "input", value: "And the rent?" }, { type: "askSent", reads: [lease, rent] }], first);
    expect(keptReads(next)).toEqual([lease, rent]);
    expect(next.chips[0]).toBe(first.chips[0]);
    expect(keptReads(reduce([{ type: "remove", id: next.chips[0]!.id }], next))).toEqual([rent]);
    // A message or a letter read none: they go.
    expect(keptReads(reduce([{ type: "input", value: "Email Sam" }, { type: "askSent" }], next))).toEqual([]);
  });

  it("they stay beside an attached document, which is still the one that is sent", () => {
    const s = reduce([{ type: "attachDocument", document: { name: "brief.pdf", text: "The brief." } }, { type: "input", value: "Q?" }, { type: "askSent", reads: [{ id: "d1", name: "Lease amendment", part: null }] }]);
    expect(s.chips.map((c) => c.kind)).toEqual(["paste", "record"]);
    expect(submission(reduce([{ type: "input", value: "Compare them" }], s), chat)).toMatchObject({ kind: "ask", ask: { document: { name: "brief.pdf", text: "The brief." } } });
  });

  it("/remember is a slash command", () => {
    expect(SLASH_COMMANDS).toContainEqual({ id: "remember", name: "/remember", description: "Remember this for later answers" });
  });
});

describe("the tabs", () => {
  const on = (tab: ComposerTab, over: Partial<ComposerState> = {}): ComposerState => ({
    ...composerReducer(INITIAL_COMPOSER, { type: "tab", tab }),
    ...over,
  });
  const file = new File(["x"], "brief.pdf");

  it("Research and Strategy ask for their own kind of answer, at Thorough unless changed", () => {
    expect(submission(on("research", { input: " Is it enforceable? " }), { chatOn: true })).toEqual({
      kind: "ask",
      ask: { text: "Is it enforceable?", mode: "thorough", document: null, matterId: null, focus: { kind: "research", jurisdiction: null } },
    });
    let s = on("strategy", { input: "We want to settle." });
    s = composerReducer(s, { type: "options", options: { side: "defendant", deepMode: "quick" } });
    expect(submission(s, { chatOn: true })).toMatchObject({
      kind: "ask",
      ask: { mode: "quick", focus: { kind: "strategy", side: "defendant", stage: null } },
    });
  });

  it("a question from Ask has no focus, and keeps the remembered depth", () => {
    const sub = submission(on("ask", { input: "What is a tort?" }), { chatOn: true });
    expect(sub).toEqual({ kind: "ask", ask: { text: "What is a tort?", mode: "quick", document: null, matterId: null } });
  });

  it("Research asks about a long brief instead of checking it, and needs words with a document", () => {
    const brief = "Smith v. Jones, 123 F.3d 456 (9th Cir. 1997). Roe v. Wade, 410 U.S. 113 (1973).";
    expect(submission(on("research", { input: brief }), { chatOn: true }).kind).toBe("ask");
    const attached = composerReducer(on("research"), { type: "addFiles", files: [file] });
    expect(canSend(attached)).toBe(false);
    expect(submission(attached, { chatOn: true }).kind).toBe("none");
  });

  it("Citations checks what is typed or attached, and never asks", () => {
    const cite = "Roe v. Wade, 410 U.S. 113 (1973)";
    expect(submission(on("citations", { input: cite }), { chatOn: true })).toEqual({ kind: "check", input: { text: cite, mode: "quick" } });
    expect(submission(on("citations", { input: "What is a tort?" }), { chatOn: true }).kind).toBe("none");
    const attached = composerReducer(on("citations", { input: "a note" }), { type: "addFiles", files: [file] });
    expect(submission(attached, { chatOn: true })).toEqual({ kind: "check", input: { file, mode: "quick" } });
    expect(typedTextNotSent(attached, true)).toBe(true);
  });

  it("switching keeps the text and the document, and a sent question goes back to Ask", () => {
    let s = composerReducer({ ...INITIAL_COMPOSER, input: "Is it timely?" }, { type: "addFiles", files: [file] });
    s = composerReducer(s, { type: "tab", tab: "strategy" });
    expect(s.input).toBe("Is it timely?");
    expect(s.chips).toHaveLength(1);
    expect(depthOf(s)).toBe("thorough");
    s = composerReducer(s, { type: "askSent" });
    expect(s.tab).toBe("ask");
    expect(depthOf(s)).toBe("quick");
  });
});
