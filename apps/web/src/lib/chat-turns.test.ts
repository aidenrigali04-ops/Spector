import type { Answer, ChatEvent, CitationView } from "@spector/core";
import { describe, expect, it } from "vitest";
import { applyChatEvent, newTurn, sourceKey, turnsFromMessages, type StoredMessage } from "./chat-turns";

const ANSWER: Answer = {
  bottomLine: "Yes, see Helvering v. Clifford, 309 U.S. 331 (1940).",
  why: [
    { point: "The rule.", source: { kind: "case", citation: "Helvering v. Clifford, 309 U.S. 331 (1940)", quote: null } },
    { point: "The lease.", source: { kind: "document", quote: "The term of this lease ends on 31 March 2027." } },
  ],
  missing: [],
  nextStep: "Read it.",
  notInRecord: false,
};

const cite = (id: string, badge?: CitationView["badge"]): CitationView => ({ id, rawText: "309 U.S. 331", checks: {}, ...(badge ? { badge } : {}) });

const play = (events: ChatEvent[]) => events.reduce(applyChatEvent, newTurn("t1", { text: "Q?", mode: "quick", document: null }));

describe("applyChatEvent", () => {
  it("builds the answer in event order: answer, then each source, then final", () => {
    let turn = play([{ type: "routed", intent: "case_law_question" }, { type: "answer", messageId: "m1", answer: ANSWER }]);
    expect(turn.reply).toMatchObject({ kind: "answer", final: false, sources: {} });
    turn = applyChatEvent(turn, { type: "source", item: "why", index: 0, citation: cite("c0", "verified"), quote: null });
    turn = applyChatEvent(turn, { type: "source", item: "why", index: 1, citation: null, quote: "exact" });
    turn = applyChatEvent(turn, { type: "final", messageId: "m1" });
    expect(turn.reply.kind === "answer" && turn.reply.final).toBe(true);
    const sources = turn.reply.kind === "answer" ? turn.reply.sources : {};
    expect(sources[sourceKey("why", 1)]).toEqual({ citation: null, quote: "exact" });
    // Each answer's citations get their own ids, so two answers never share one in the Sources tab.
    expect(sources[sourceKey("why", 0)]!.citation!.id).toBe("m1/c0");
  });

  it("keeps mentions and the text-unchecked note", () => {
    const turn = play([
      { type: "answer", messageId: "m1", answer: ANSWER },
      { type: "mention", field: "bottomLine", index: null, text: "Helvering v. Clifford, 309 U.S. 331 (1940)", citation: cite("c1", "verified") },
      { type: "text_unchecked" },
    ]);
    expect(turn.reply).toMatchObject({ kind: "answer", textUnchecked: true, mentions: [{ field: "bottomLine", citation: { id: "m1/c1" } }] });
  });

  it("an error keeps what arrived and adds the message", () => {
    const turn = play([{ type: "answer", messageId: "m1", answer: ANSWER }, { type: "error", message: "Spector hit a problem." }]);
    expect(turn.reply.kind).toBe("answer");
    expect(turn.error).toBe("Spector hit a problem.");
  });

  it("a clarifying question is a plain reply", () => {
    const turn = play([{ type: "routed", intent: "case_law_question" }, { type: "clarify", question: "Which court or state is this for?" }, { type: "final", messageId: "m2" }]);
    expect(turn.reply).toEqual({ kind: "clarify", question: "Which court or state is this for?" });
  });
});

describe("turnsFromMessages", () => {
  it("says a change card was under a reply only when the stored reply is marked so", () => {
    const u = (id: string): StoredMessage => ({ id, role: "user", content: { text: "Rename it", slash: null, mode: "quick", document: null } });
    const ask = (changeOffered?: unknown): StoredMessage => ({ id: "a", role: "assistant", content: { kind: "clarify", question: "On the card.", changeOffered } });
    expect(turnsFromMessages([u("u1"), ask(true)])[0]!.changeOffered).toBe(true);
    expect(turnsFromMessages([u("u1"), ask()])[0]!.changeOffered).toBeUndefined();
    expect(turnsFromMessages([u("u1"), ask("yes")])[0]!.changeOffered).toBeUndefined();
    // A later reply to the same question replaces the earlier one, and its mark.
    expect(turnsFromMessages([u("u1"), ask(true), ask()])[0]!.changeOffered).toBeUndefined();
  });

  const user = (id: string, text: string): StoredMessage => ({
    id,
    role: "user",
    content: { text, slash: null, mode: "thorough", document: { name: "brief.pdf", sha256: "x" } },
  });

  it("keeps the record scope stored with an answer, and drops one that isn't a scope", () => {
    const stored = (recordScope: unknown): StoredMessage => ({ id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true, recordScope } });
    const scope = { quoted: 6, pages: 8, review: null };
    expect(turnsFromMessages([user("u1", "Q?"), stored(scope)])[0]!.recordScope).toEqual(scope);
    expect(turnsFromMessages([user("u1", "Q?"), stored({ quoted: "six" })])[0]!.recordScope).toBeUndefined();
    expect(applyChatEvent(newTurn("t1", { text: "Q?", mode: "quick", document: null }), { type: "record_scope", scope }).recordScope).toEqual(scope);
  });

  it("shows stored questions and answers, with each source's stored status", () => {
    const turns = turnsFromMessages([
      user("u1", "Q?"),
      {
        id: "a1",
        role: "assistant",
        content: {
          kind: "answer",
          answer: ANSWER,
          sources: [
            { type: "source", item: "why", index: 0, citation: cite("c0", "unverified"), quote: null },
            { type: "source", item: "why", index: 1, citation: null, quote: "mismatch" },
          ],
          final: true,
        },
      },
      user("u2", "And then?"),
      { id: "a2", role: "assistant", content: { kind: "clarify", question: "Which document? Add it with + or paste it." } },
    ]);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ question: "Q?", mode: "thorough", document: "brief.pdf" });
    const reply = turns[0]!.reply;
    expect(reply.kind === "answer" && reply.final).toBe(true);
    expect(reply.kind === "answer" && reply.sources[sourceKey("why", 0)]!.citation!.badge).toBe("unverified");
    expect(reply.kind === "answer" && reply.sources[sourceKey("why", 1)]!.quote).toBe("mismatch");
    expect(turns[1]!.reply).toEqual({ kind: "clarify", question: "Which document? Add it with + or paste it." });
  });

  it("a stored question comes back with its names and what it read, and without what isn't in their shape", () => {
    const chips = [{ kind: "person", id: "p1", label: "Sam Reyes", date: null, time: null, part: null, at: 6, member: true }];
    const reads = [{ id: "5eed0000-0000-4000-8000-0000000d0c03", name: "Lease amendment", part: null }];
    const asked = (id: string, more: object): StoredMessage => ({ id, role: "user", content: { text: "Email Sam Reyes", slash: null, mode: "quick", document: null, ...more } });
    const [kept, plain, damaged] = turnsFromMessages([asked("u1", { chips, reads }), asked("u2", { writes: true }), asked("u3", { chips: [{ label: "Sam" }], reads: "all of them" })]);
    expect(kept).toMatchObject({ question: "Email Sam Reyes", chips, reads });
    expect(plain!.writes).toBe(true);
    expect(plain).not.toHaveProperty("chips");
    expect(damaged).not.toHaveProperty("chips");
    expect(damaged).not.toHaveProperty("reads");
  });

  it("an answer whose checks never settled is shown as over (its unchecked sources read Not finished), never as Checking forever", () => {
    const turns = turnsFromMessages([user("u1", "Q?"), { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: false } }]);
    expect(turns[0]!.reply).toMatchObject({ kind: "answer", final: true, interrupted: true });
  });

  it("an unreadable stored answer or source is skipped, never shown as checked", () => {
    const turns = turnsFromMessages([
      user("u1", "Q?"),
      { id: "a1", role: "assistant", content: { kind: "answer", answer: { model: "x" }, sources: [], final: true } },
    ]);
    expect(turns[0]!.reply.kind).toBe("none");
    expect(turns[0]!.error).not.toBeNull();
  });

  it("a stored error shows on its turn", () => {
    const turns = turnsFromMessages([user("u1", "Q?"), { id: "a1", role: "assistant", content: { kind: "error", message: "Nope." } }]);
    expect(turns[0]!.error).toBe("Nope.");
  });

  it("an answer stored after an error on the same question (a retry) replaces the error", () => {
    const turns = turnsFromMessages([
      user("u1", "Q?"),
      { id: "a0", role: "assistant", content: { kind: "error", message: "Nope." } },
      { id: "a1", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true } },
    ]);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.error).toBeNull();
    expect(turns[0]!.reply.kind).toBe("answer");
  });
});

describe("a composed answer's bottom line as it is written", () => {
  it("shows the bottom line as it arrives; a reset starts it again; the answer replaces it", () => {
    let turn = play([{ type: "routed", intent: "case_law_question" }, { type: "answer_draft", text: "Refu" }]);
    expect(turn.reply).toMatchObject({ kind: "answer", messageId: "", final: false, answer: { bottomLine: "Refu", why: [] } });
    turn = applyChatEvent(turn, { type: "answer_draft", text: "Yes, ", reset: true });
    turn = applyChatEvent(turn, { type: "answer_draft", text: "see Clifford." });
    expect(turn.reply).toMatchObject({ answer: { bottomLine: "Yes, see Clifford." } });
    turn = applyChatEvent(turn, { type: "answer", messageId: "m1", answer: ANSWER });
    expect(turn.reply).toMatchObject({ kind: "answer", messageId: "m1", final: false, answer: ANSWER });
  });

  it("a bottom line cut off before its answer arrived is marked unfinished, with the error", () => {
    const turn = play([{ type: "answer_draft", text: "Yes, see" }, { type: "error", message: "Stopped." }]);
    expect(turn).toMatchObject({ error: "Stopped.", reply: { final: true, interrupted: true, answer: { bottomLine: "Yes, see" } } });
  });
});

describe("general answers (chat phase 1)", () => {
  const general = { kind: "general" as const, text: "Hello there.", general: true, citations: [], quotes: [] };

  it("shows the text as it arrives, labelled general; a reset starts it again; the answer replaces it", () => {
    let turn = play([{ type: "routed", intent: "general" }, { type: "text_delta", text: "I can" }]);
    expect(turn.reply).toMatchObject({ kind: "answer", messageId: "", final: false, answer: { kind: "general", text: "I can", general: true } });
    turn = applyChatEvent(turn, { type: "text_delta", text: "Hello ", reset: true });
    turn = applyChatEvent(turn, { type: "text_delta", text: "there" });
    expect(turn.reply).toMatchObject({ answer: { text: "Hello there" } });
    turn = applyChatEvent(turn, { type: "answer", messageId: "m1", answer: general });
    turn = applyChatEvent(turn, { type: "final", messageId: "m1" });
    expect(turn.reply).toMatchObject({ kind: "answer", messageId: "m1", final: true, answer: general });
  });

  it("a text written from documents carries their names from its first word, and after a reload", () => {
    const from = ["Lease amendment"];
    const written = { ...general, writtenFrom: from };
    let turn = play([{ type: "routed", intent: "general", writtenFrom: from }, { type: "text_delta", text: "Dear " }]);
    expect(turn.reply).toMatchObject({ messageId: "", answer: { text: "Dear ", writtenFrom: from } });
    turn = applyChatEvent(applyChatEvent(turn, { type: "text_delta", text: "Marcus" }), { type: "error", message: "Stopped." });
    expect(turn.reply).toMatchObject({ interrupted: true, answer: { text: "Dear Marcus", writtenFrom: from } });
    const [stored] = turnsFromMessages([
      { id: "q1", role: "user", content: { text: "Email Marcus", slash: null, mode: "quick", document: null, writes: true } },
      { id: "a1", role: "assistant", content: { kind: "answer", answer: written, sources: [], final: true } },
    ]);
    expect(stored!.reply).toMatchObject({ answer: written });
    // Any other answer says nothing about it.
    const plain = play([{ type: "routed", intent: "general" }, { type: "text_delta", text: "Hi" }]);
    expect(plain.reply.kind === "answer" && plain.reply.answer).not.toHaveProperty("writtenFrom");
  });

  it("reloads a stored general answer, and still reads a stored fixed-order one", () => {
    const turns = turnsFromMessages([
      { id: "q1", role: "user", content: { text: "Hi", slash: null, mode: "quick", document: null } },
      { id: "a1", role: "assistant", content: { kind: "answer", answer: general, sources: [], final: true } },
      { id: "q2", role: "user", content: { text: "Q?", slash: null, mode: "quick", document: null } },
      { id: "a2", role: "assistant", content: { kind: "answer", answer: ANSWER, sources: [], final: true } },
    ]);
    expect(turns.map((t) => [t.reply.kind, t.error])).toEqual([
      ["answer", null],
      ["answer", null],
    ]);
    expect(turns[0]!.reply).toMatchObject({ answer: general });
    expect(turns[1]!.reply).toMatchObject({ answer: { bottomLine: ANSWER.bottomLine } });
  });

  it("Stop or a failure while the text is still arriving: the text stays, marked interrupted and unchecked", () => {
    for (const message of ["This answer stopped before it finished. Please try again.", "Something went wrong."]) {
      const turn = play([
        { type: "routed", intent: "general" },
        { type: "text_delta", text: "See Helvering v. Clifford, 309 U.S. 331 (1940), which says " },
        { type: "error", message },
      ]);
      expect(turn.error).toBe(message);
      expect(turn.reply).toMatchObject({
        kind: "answer",
        messageId: "",
        final: true,
        interrupted: true,
        textUnchecked: true,
        mentions: [],
        answer: { kind: "general", text: "See Helvering v. Clifford, 309 U.S. 331 (1940), which says " },
      });
    }
  });

  it("a failure after the answer but before its checks finished is interrupted and unchecked too; one after final is not", () => {
    const cited = { ...general, text: "Read 309 U.S. 331.", citations: ["309 U.S. 331"] };
    const midway = play([{ type: "answer", messageId: "m1", answer: cited }, { type: "error", message: "Something went wrong." }]);
    expect(midway.reply).toMatchObject({ final: true, interrupted: true, textUnchecked: true });
    const done = play([
      { type: "answer", messageId: "m1", answer: cited },
      { type: "mention", field: "text", index: null, text: "309 U.S. 331", citation: cite("c1") },
      { type: "final", messageId: "m1" },
      { type: "error", message: "Something went wrong." },
    ]);
    expect(done.reply).toMatchObject({ final: true, textUnchecked: false });
    expect(done.reply.kind === "answer" && done.reply.interrupted).toBeFalsy();
  });
});

describe("turnsFromMessages, a reply that replaces one that used an earlier chat", () => {
  const SOURCE = { conversationId: "11111111-1111-4111-8111-111111111111", messageId: "m-old", title: "Landlord agreement", matterName: null, at: "2026-12-08T12:00:00.000Z" };
  const question: StoredMessage = { id: "u1", role: "user", content: { text: "Q?", slash: null, mode: "quick", document: null } };
  const answer = (id: string, over: Record<string, unknown> = {}): StoredMessage => ({
    id,
    role: "assistant",
    content: { kind: "answer", answer: ANSWER, sources: [], final: true, ...over },
  });

  it("drops the earlier \"Using:\" chip when the later answer used nothing", () => {
    const [turn] = turnsFromMessages([question, answer("a1", { recalled: SOURCE }), answer("a2")]);
    expect(turn!.recalled).toBeUndefined();
  });

  it("keeps the later answer's own chip", () => {
    const later = { ...SOURCE, title: "Grantor trust question" };
    const [turn] = turnsFromMessages([question, answer("a1", { recalled: SOURCE }), answer("a2", { recalled: later })]);
    expect(turn!.recalled?.title).toBe("Grantor trust question");
  });
});
