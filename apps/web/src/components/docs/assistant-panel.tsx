"use client";

import type { RecordLink } from "@spector/core";
import { asksToFill, asksToHandOn, asksToProofread, asksToTranslate, DOC_ABOUT_MAX, DOC_EARLIER_ANSWER_MAX, DOC_EARLIER_MAX, DOC_EARLIER_UNSURE_MAX, DOC_QUESTION_MAX, DOC_UNSURE_CHARS, firstPart, keysFor, matchShortcut, type DocAnswer, type DocEarlier, type DocFill, type DocFindings, type DocRecordCheck, type DocPoint, type DocProof, type DocReading, type DocToDo, type HandOn, type LanguageId, type PassageLink, type RewriteTarget } from "@spector/core/docs";
import { ArrowUp, Square, SquarePen, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { BroughtIn, type Brought } from "../ai/bring-in";
import { NotRead, RecordLinks } from "../ai/record-links";
import { NextPrompts } from "../chat/next-prompts";
import { Button, IconButton } from "../ui";
import { useBringIn } from "./ask-fields";
import { FindingButtons, Findings, NONE_FOUND, RecordCheck, type FindingAsk } from "./doc-findings";
import { HAND_ON, HandOnCards } from "./hand-on";
import { PassageButton } from "./passage-button";
import { detectPlatform } from "./platform";
import { BlankFills, FILL_BLANKS, FILL_REST, NoBlanks, useHasBlanks } from "./blank-fills";
import { followBlanks, type FollowedBlanks } from "./blank-spots";
import { Proofed, PROOFREAD, PROOFREAD_REST, type ProofHost } from "./proofread";
import { SpectorPanel } from "./spector-panel";

/*
 * Spector beside a document (Slice 8): its summary, and questions answered from its own text, from what the firm has on
 * file for its client and matter, and from what's brought in with @. Each point of an answer links to the passages and
 * the records it rests on. Asked for new text or a change, it opens that in the document, in the cards that write there
 * (Task 39). It proofreads the document too (Task 43, proofread.tsx), fills in its blanks (Smart fill, blank-fills.tsx), and lists its defined terms, its dates and what
 * changed since a version, and checks it against the records (Task 38, doc-findings.tsx). Asked for a task, a date on
 * the calendar, time, a message or an agreement, it puts each on a card to confirm (Task 44, hand-on.tsx). It reads the document as last saved, so the editor saves first,
 * and it changes nothing itself. The conversation is this visit's: it isn't kept.
 */

export const ASK_DOC_LABEL = "Ask Spector about this document";
export const SUMMARIZE = "Summarize this document";
export const OPEN_COMMENTS = "What's still open in the comments?";
export const DOC_PROMPTS = [SUMMARIZE, "What does each side have to do, and by when?", "How does it end?", "What's coming up for this client?"];
/** What's asked of a selection when it's Explain that was picked. */
export const EXPLAIN = "Explain this in plain words.";
export const SELECTION_PROMPTS = [EXPLAIN, "Who does this favor, and how?", "What else in the document affects this?"];
const OFFLINE_COPY = "Spector couldn't be reached. Check your connection and try again.";
const MOVED_COPY = "Those words aren't on this page any more. They may have been edited since Spector read them.";

const SAYS: Record<Exclude<DocReading["status"], "answered">, string> = {
  not_in_document: "The document doesn't say, and neither do the records you can open.",
  unbacked: "Spector had an answer, but couldn't point to where it says so, so it isn't shown. Try asking about a part of it.",
  empty: "There's nothing in the document yet.",
  too_long: "This document is too long to read at once. Copy the part you need into a new document and ask there.",
  refused: "Spector couldn't answer that. Try asking it another way.",
};

/** What it says in place of doing what was asked for. */
const NOWHERE = "Spector couldn't tell which words to change. Select them in the text and ask again, or name the clause.";
const TO_DO: Record<DocToDo["todo"], { opened: string; waits: string; at: string; open: string }> = {
  write: {
    opened: "Spector is writing it in the document. Read it there first: it only goes in if you say so.",
    waits: "That's new text for the document. Open it there to read it before it goes in.",
    at: "After",
    open: "Write it",
  },
  change: {
    opened: "Spector is making the change in the document. Read it there first: it only goes in if you say so.",
    waits: "That's a change to the document. Open it there to read it before it goes in.",
    at: "To",
    open: "Make the change",
  },
};

/** Something to be done in the document: whether it was opened there, or why it couldn't be. */
type ToDo = DocToDo & { opened: boolean; cant: string | null };
/** `notRead`: what of the firm's records the answer went without. */
type Reply = { status: "asking" } | { status: "stopped" } | { status: "failed"; message: string } | (DocReading & { notRead?: readonly string[] }) | ToDo | DocProof | (DocFill & { notRead?: readonly string[] }) | DocFindings | (DocRecordCheck & { notRead?: readonly string[] }) | Extract<HandOn, { status: "handed" }>;
interface Turn {
  id: number;
  question: string;
  /** What was selected, when it was about that and not the document. */
  about: Selected | null;
  picks: readonly Brought[];
  /** A proofread, and the paragraph it starts from, when it isn't a question. */
  proofFrom?: number;
  /** The blanks were to be filled, from this text block on, when it isn't a question. */
  fillFrom?: number;
  /** Where those blanks are, from when they were asked for. */
  followed?: FollowedBlanks | null;
  /** Asked as a question though it reads as work to hand on: Spector found none in it. */
  plain?: true;
  /** What was looked for, when it wasn't a question. */
  find?: FindingAsk;
  reply: Reply;
}

/** What's selected: its words, as they're shown here, and where they are, which is what's sent. */
interface Selected {
  words: string;
  targets: readonly RewriteTarget[];
}

/** What was selected when Explain or Ask about this was picked. `n` counts them: the same words can be asked about twice. */
export interface AssistantSubject extends Selected {
  how: "explain" | "ask";
  n: number;
}

export interface AssistantPanelProps {
  docId: string;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  /** Told which save of the document an answer read: the page on screen may be behind it. */
  onRead: (revision: number) => void;
  /** Shows a passage in the text; false when its words are gone. */
  onGoTo: (link: PassageLink) => boolean;
  /** Whether new text and changes may be asked for here. */
  writes?: boolean;
  /** Opens what was asked for in the document, on what was selected when it was about that. What to say when it can't be, else null. */
  onToDo?: (todo: DocToDo, on: readonly RewriteTarget[] | null, picks: readonly Brought[], pressed: boolean) => string | null;
  /** Counts the times it was opened: each puts the keyboard in it. */
  asked: number;
  /** The selected words the next question is about; an explanation is asked for at once. */
  subject?: AssistantSubject | null;
  /** What a proofread's fixes are made in; null where Spector doesn't proofread ("docs-proofread"), or this person can't edit. */
  proof?: ProofHost | null;
  /** Counts the times a proofread was asked for from the menus. */
  proofAsks?: number;
  /** What the blanks are filled in; null where Spector doesn't fill them ("docs-fill"), or this person can't edit. */
  fill?: ProofHost | null;
  /** Counts the times filling them was asked for from the menus. */
  fillAsks?: number;
  /** Opens Translate document, in the language they named; null where it's off. */
  onTranslate?: ((language: LanguageId | null) => void) | null;
  /** The document's name, where Spector hands work on from it ("docs-hand-on"); null where that's off. */
  handOn?: { title: string } | null;
  /** The document's comments, where Spector answers about them ("docs-comments"): how many are open, and what opens one. Null where that's off. */
  comments?: { open: number; has: (id: string) => boolean; onOpen: (id: string) => void } | null;
  /** What a finding needs of the document, where Spector looks for them ("docs-findings"); null where that's off. */
  findIn?: { title: string; matterId: string | null; timeZone: string } | null;
  /** On a narrow screen it covers the page, as a dialog. */
  modal: boolean;
  /** Closed, and kept as it was: a question on its way is still answered. */
  hidden: boolean;
  onClose: () => void;
}

const answerText = (points: readonly DocPoint[]) => points.map((p) => p.text).join(" ");

/** A question as a later one looks back on it: with the words it was about, or "this" would be about nothing. */
const askedAs = ({ question, about }: Turn) => {
  const room = DOC_QUESTION_MAX - question.length - 12;
  return (about && room > 0 ? `About "${about.words.slice(0, room)}": ${question}` : question).slice(0, DOC_QUESTION_MAX);
};

/** What a later question is told of one that was opened in the document. */
const openedAs = ({ todo, request, at }: DocToDo) =>
  `Opened in the document, to be ${todo === "write" ? "written" : "changed"} there${at.length ? ` ${todo === "write" ? "after" : "in"} ${at.map((p) => p.label || `"${p.text.slice(0, 60)}"`).join(", ")}` : ""}: ${request}`;

/** The last questions that got an answer, for "and the second?" to follow. */
const earlierOf = (turns: readonly Turn[]): DocEarlier[] =>
  turns
    .flatMap((t) => {
      const said = t.reply.status === "answered" ? answerText(t.reply.points) : t.reply.status === "to_do" ? openedAs(t.reply) : null;
      const unsure = t.reply.status === "answered" ? t.reply.points.flatMap((p) => p.unsure.map((u) => u.slice(0, DOC_UNSURE_CHARS))).slice(0, DOC_EARLIER_UNSURE_MAX) : [];
      return said === null ? [] : [{ question: askedAs(t), answer: said.slice(0, DOC_EARLIER_ANSWER_MAX), ...(unsure.length ? { unsure } : {}) }];
    })
    .slice(-DOC_EARLIER_MAX);

export function AssistantPanel({ docId, settle, onRead, onGoTo, writes = false, onToDo, asked, subject = null, proof = null, proofAsks = 0, fill = null, fillAsks = 0, onTranslate = null, handOn = null, findIn = null, comments = null, modal, hidden, onClose }: AssistantPanelProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  /** What the next question is about, until it's sent or taken off. */
  const [about, setAbout] = useState<Selected | null>(null);
  /** What's brought in with @: for every question, until it's taken out. */
  const [picks, setPicks] = useState<readonly Brought[]>([]);
  const [moved, setMoved] = useState(false);
  const running = useRef<AbortController | null>(null);
  const made = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const last = useRef<HTMLElement>(null);
  const stopper = useRef<HTMLButtonElement>(null);
  /** As they are when an answer arrives, not as they were when it was asked for. */
  const now = useRef({ about, writes, onToDo, fill });
  useEffect(() => void (now.current = { about, writes, onToDo, fill }));
  const latest = turns.at(-1);
  const hasBlanks = useHasBlanks(fill?.editor ?? null, asked);
  const busy = latest?.reply.status === "asking";
  const { onChange: onType, button: bringIn } = useBringIn({ field: input, text, onText: setText, limit: DOC_QUESTION_MAX, picks, onPicks: setPicks, disabled: busy });

  // Leaving the document stops what's on its way. The page is kept for the browser's Back, so it says so there.
  useEffect(() => () => running.current?.abort(), []);

  const reply = (id: number, next: Reply) => {
    // The Stop button goes with the wait: the keyboard, if it's there, stays in the panel.
    if (stopper.current && document.activeElement === stopper.current) takeFocus();
    setTurns((all) => all.map((t) => (t.id === id ? { ...t, reply: next } : t)));
  };

  /** Opens what was asked for in the document. The keyboard goes with it. `pressed`: by its button, and not by itself. */
  const toDo = (todo: DocToDo, on: Selected | null, brought: readonly Brought[], pressed: boolean): ToDo => {
    const cant = todo.todo === "change" && !on && !todo.at.length ? NOWHERE : (now.current.onToDo?.(todo, on?.targets ?? null, brought, pressed) ?? null);
    return { ...todo, opened: cant === null, cant };
  };

  function ask(question: string, on = about, brought = picks) {
    const wanted = question.trim();
    if (!wanted || busy) return;
    // Something else picked since stays, for the next question.
    setAbout((now) => (now === on ? null : now));
    // A suggestion picked leaves what they were typing.
    setText((typed) => (typed.trim() === wanted ? "" : typed));
    if (proof && !on && asksToProofread(wanted)) return proofread(wanted);
    if (fill && !on && asksToFill(wanted)) return fillBlanks(wanted);
    const translation = onTranslate && !on ? asksToTranslate(wanted) : null;
    if (translation) return onTranslate?.(translation.language);
    if (handOn && asksToHandOn(wanted)) return handsOn(wanted, on, brought);
    askDocument(wanted, on, brought);
  }

  /** `plain`: it read as work to hand on, and there was none in it. */
  function askDocument(wanted: string, on: Selected | null, brought: readonly Brought[], plain?: true) {
    const earlier = earlierOf(turns);
    void send(
      { question: wanted, about: on, picks: brought, ...(plain ? { plain } : {}) },
      "assistant",
      wanted === SUMMARIZE && !on
        ? { kind: "summary" }
        : { kind: "question", question: wanted, earlier, ...(on ? { about: firstPart(on.targets, DOC_ABOUT_MAX) } : {}), ...(brought.length ? { picks: brought.map(({ kind, id: of }) => ({ kind, id: of })) } : {}) },
    );
  }

  /** Work to hand on, on cards to confirm. What turns out to be a question after all is asked as one. */
  const handsOn = (ask: string, on: Selected | null, brought: readonly Brought[]) =>
    void send({ question: ask, about: on, picks: brought }, "hand-on", { ask, ...(on ? { about: firstPart(on.targets, DOC_ABOUT_MAX) } : {}) }, () => askDocument(ask, on, brought, true));
  const proofread = (question: string, from = 0) => void send({ question, about: null, picks: [], proofFrom: from }, "proofread", { from });
  const fillBlanks = (question: string, from = 0) => void send({ question, about: null, picks: [], fillFrom: from }, "fill", { from });

  const find = (look: FindingAsk) => void send({ question: look.said, about: null, picks: [], find: look }, "findings", { kind: look.kind, ...(look.version ? { version: look.version } : {}) });

  /** Asks one of the document's routes, and shows what comes back as the panel's next turn. */
  async function send(turn: Omit<Turn, "id" | "reply">, route: "assistant" | "proofread" | "fill" | "findings" | "hand-on", asking: unknown, otherwise?: () => void) {
    const id = ++made.current;
    const controller = new AbortController();
    running.current = controller;
    setMoved(false);
    setTurns((all) => [...all, { ...turn, id, reply: { status: "asking" } }]);
    // What was pressed (a suggestion, Send, Try again) is gone now.
    if (document.activeElement !== input.current) takeFocus();
    let followed: FollowedBlanks | null = null;
    let filled = false;
    try {
      const unsaved = await settle();
      if (unsaved) return reply(id, { status: "failed", message: unsaved });
      if (controller.signal.aborted) return reply(id, { status: "stopped" });
      // From here on the text may change while the answer is on its way: its blanks are followed as they were read.
      const writing = turn.fillFrom === undefined ? null : now.current.fill?.editor;
      if (writing && !writing.isDestroyed) followed = followBlanks(writing);
      const response = await fetch(`/api/docs/${docId}/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(asking), signal: controller.signal });
      const body = (await response.json().catch(() => null)) as { reading?: DocAnswer; proof?: DocProof; fill?: DocFill; findings?: DocFindings | DocRecordCheck; handOn?: HandOn; revision?: number; notRead?: string[]; error?: string } | null;
      if (controller.signal.aborted) return reply(id, { status: "stopped" });
      if (response.ok && body?.revision) onRead(body.revision);
      if (response.ok && body?.fill?.status === "filled") {
        followed?.take(body.fill.blanks);
        filled = true;
        setTurns((all) => all.map((t) => (t.id === id ? { ...t, followed } : t)));
      }
      const got = response.ok ? (body?.reading ?? body?.proof ?? body?.fill ?? body?.findings ?? body?.handOn) : undefined;
      if (got?.status === "not_handed") {
        setTurns((all) => all.filter((t) => t.id !== id));
        return otherwise?.();
      }
      if (got?.status !== "to_do") return reply(id, got ? (body?.notRead ? { ...(got as DocReading), notRead: body.notRead } : got) : { status: "failed", message: body?.error ?? OFFLINE_COPY });
      // Only while they wait for it: someone who went on in the text, or began on the next question, isn't taken from it.
      const waits = panel.current?.contains(document.activeElement) && !input.current?.value && !now.current.about;
      // Where nothing can write, that's said at once: it takes nobody anywhere.
      reply(id, waits || !now.current.writes ? toDo(got, turn.about, turn.picks, false) : { ...got, opened: false, cant: null });
    } catch {
      reply(id, controller.signal.aborted ? { status: "stopped" } : { status: "failed", message: OFFLINE_COPY });
    } finally {
      // Stopped, failed or with nothing to fill: there's no list to follow them for.
      if (!filled) followed?.stop();
    }
  }

  const stop = () => {
    running.current?.abort();
    if (latest && busy) reply(latest.id, { status: "stopped" });
    takeFocus();
  };
  const again = () => {
    if (!latest || busy) return;
    latest.followed?.stop();
    setTurns((all) => all.slice(0, -1));
    if (latest.proofFrom !== undefined) proofread(latest.question, latest.proofFrom);
    else if (latest.fillFrom !== undefined) fillBlanks(latest.question, latest.fillFrom);
    else if (latest.find) find(latest.find);
    else if (latest.plain) askDocument(latest.question, latest.about, latest.picks, true);
    else ask(latest.question, latest.about, latest.picks);
  };

  const openNow = (turn: Turn, todo: DocToDo) => {
    const next = toDo(todo, turn.about, turn.picks, true);
    // The button pressed goes when there's nowhere to do it.
    if (next.cant === NOWHERE) takeFocus();
    reply(turn.id, next);
  };

  /** Over the page, where a phone's keyboard would cover what it says, the panel itself has the focus. */
  const takeFocus = () => ((modal ? null : input.current) ?? panel.current)?.focus({ preventScroll: true });
  useEffect(() => {
    if (asked > 0 && !hidden) takeFocus();
    // As it opens, or comes to cover the page: not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, hidden, modal]);

  // Words selected in the text and picked to ask about. While an answer is on its way, Explain waits in the box.
  const taken = useRef(0);
  useEffect(() => {
    if (!subject || taken.current === subject.n) return;
    const timer = setTimeout(() => {
      taken.current = subject.n;
      const picked = { words: subject.words.slice(0, DOC_ABOUT_MAX), targets: subject.targets };
      if (subject.how === "explain" && !busy) return ask(EXPLAIN, picked);
      setAbout(picked);
      if (subject.how === "explain") setText((typed) => typed || EXPLAIN);
    });
    return () => clearTimeout(timer);
    // Once for each pick, not for each render between.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject]);

  // Asked for from the menus. While something else is on its way, it waits in the box.
  const fromMenus = useRef({ proof: 0, fill: 0 });
  useEffect(() => {
    const [proofs, fills] = [proofAsks !== fromMenus.current.proof, fillAsks !== fromMenus.current.fill];
    if (!proofs && !fills) return;
    const timer = setTimeout(() => {
      fromMenus.current = { proof: proofAsks, fill: fillAsks };
      const say = fills ? FILL_BLANKS : PROOFREAD;
      if (busy) setText((typed) => typed || say);
      else if (fills) fillBlanks(say);
      else proofread(say);
    });
    return () => clearTimeout(timer);
    // Once for each time, not for each render between.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proofAsks, fillAsks]);

  // Each question, and then its answer, at the top of the panel.
  useEffect(() => {
    if (!latest) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    scrollWithin(last.current, { block: "start", behavior: still ? "auto" : "smooth" });
  }, [latest?.id, latest?.reply.status, latest]);

  const goTo = (link: PassageLink) => {
    const there = onGoTo(link);
    setMoved(!there);
    // Covering the page, it gives way to the text it points at.
    if (there && modal) onClose();
  };
  /** A comment on this document opens where it is, and not in another tab. */
  const thisComment = ({ href }: RecordLink) => {
    const [, id] = new RegExp(`^/docs/${docId}\\?comment=([\\w-]+)$`).exec(href) ?? [];
    if (!id || !comments?.has(id)) return null;
    return () => {
      if (modal) onClose();
      comments.onOpen(id);
    };
  };
  const showIn = ({ onShow }: ProofHost): ProofHost["onShow"] => (spot) => {
    onShow(spot);
    if (modal) onClose();
  };

  return (
    <SpectorPanel
      panel={panel}
      title="Spector"
      about="on this document"
      modal={modal}
      hidden={hidden}
      closeLabel="Close Spector"
      closeShortcut={keysFor("ask_spector", detectPlatform()) ?? undefined}
      closes={(e) => matchShortcut(e, detectPlatform()) === "ask_spector"}
      onClose={onClose}
      actions={
        latest ? (
          <IconButton
            label="Start over"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              for (const t of turns) t.followed?.stop();
              setTurns([]);
              setAbout(null);
              setPicks([]);
              setMoved(false);
              takeFocus();
            }}
          >
            <SquarePen aria-hidden />
          </IconButton>
        ) : null
      }
    >
      <div className="scroll-quiet flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4 text-sm leading-[1.6] text-ink">
        {latest ? null : (
          <>
            <p className="text-ink-2">Answers come from this document and from the records you can open on its client and matter, with a link to each source.</p>
            {writes ? <p className="text-ink-2">Ask for new text or a change too. It opens in the document, for you to read before it goes in.</p> : null}
            <NextPrompts suggestions={about ? SELECTION_PROMPTS : [...DOC_PROMPTS, ...(proof ? [PROOFREAD] : []), ...(hasBlanks ? [FILL_BLANKS] : []), ...(handOn ? [HAND_ON] : []), ...(comments?.open ? [OPEN_COMMENTS] : [])]} onPick={(picked) => ask(picked)} />
          </>
        )}
        {turns.map((turn) => (
          <section key={turn.id} ref={turn === latest ? last : undefined} aria-label={turn.question} className="flex flex-col gap-3">
            <div className="flex max-w-full flex-col gap-1 self-end rounded-lg bg-surface px-3 py-2">
              {turn.about ? <blockquote className="line-clamp-3 border-l-2 border-line-strong pl-2 text-xs text-muted">{turn.about.words}</blockquote> : null}
              <p className="whitespace-pre-wrap text-ink">{turn.question}</p>
            </div>
            <div aria-live="polite" aria-busy={turn.reply.status === "asking"}>
              {turn.reply.status === "checked" ? (
                proof ? <Proofed proof={turn.reply} host={{ ...proof, onShow: showIn(proof) }} onRest={busy ? null : (from) => proofread(PROOFREAD_REST, from)} /> : null
              ) : turn.reply.status === "filled" ? (
                fill ? <BlankFills fill={turn.reply} host={{ ...fill, onShow: showIn(fill) }} notRead={turn.reply.notRead ?? []} followed={turn.followed} onRest={busy ? null : (from) => fillBlanks(FILL_REST, from)} /> : null
              ) : turn.reply.status === "no_blanks" ? (
                <NoBlanks fill={turn.reply} />
              ) : turn.reply.status === "terms" || turn.reply.status === "dates" || turn.reply.status === "changes" ? (
                findIn ? <Findings findings={turn.reply} onGoTo={goTo} doc={{ id: docId, ...findIn }} /> : null
              ) : turn.reply.status === "handed" ? (
                handOn ? <HandOnCards work={turn.reply} doc={{ id: docId, title: handOn.title }} alone={turn.picks.length > 0} onGoTo={goTo} onEmpty={() => input.current?.focus({ preventScroll: true })} /> : null
              ) : turn.reply.status === "compared" ? (
                <RecordCheck check={turn.reply} notRead={turn.reply.notRead ?? []} onGoTo={goTo} />
              ) : (
                <Answer
                  reply={turn.reply}
                  proofread={turn.proofFrom !== undefined}
                  fills={turn.fillFrom !== undefined}
                  find={turn.find}
                  onGoTo={goTo}
                  here={thisComment}
                  onAgain={turn === latest ? again : undefined}
                  onOpen={writes ? (todo) => openNow(turn, todo) : undefined}
                />
              )}
            </div>
          </section>
        ))}
        {moved ? (
          <p role="alert" className="text-ink-2">
            {MOVED_COPY}
          </p>
        ) : null}
      </div>

      <footer className="shrink-0 px-3.5 pt-1 pb-3.5">
        {about ? (
          <div data-assistant-about="" className="mb-1.5 flex items-start gap-1 rounded-lg bg-surface py-1.5 pr-1 pl-3 text-xs text-ink-2">
            <p className="line-clamp-2 min-w-0 flex-1 py-0.5">
              <span className="text-muted">{about.targets.reduce((n, t) => n + t.text.length, 0) > DOC_ABOUT_MAX ? "About the first part of" : "About"}</span> “{about.words}”
            </p>
            <IconButton
              label="Ask about the whole document instead"
              size="sm"
              variant="ghost"
              onClick={() => {
                setAbout(null);
                takeFocus();
              }}
            >
              <X aria-hidden />
            </IconButton>
          </div>
        ) : null}
        {findIn ? <FindingButtons docId={docId} timeZone={findIn.timeZone} disabled={busy} onFind={find} /> : null}
        {picks.length ? (
          <div className="mb-1.5">
            <BroughtIn picked={picks} onRemove={busy ? undefined : (id) => setPicks((all) => all.filter((p) => p.id !== id))} />
          </div>
        ) : null}
        <form
          className="flex items-end gap-2 rounded-[16px] border border-line-strong bg-paper py-2 pr-2 pl-2 shadow-[0_2px_8px_rgb(14_20_34/0.06)] focus-within:border-cta"
          onSubmit={(e) => {
            e.preventDefault();
            ask(text);
          }}
        >
          {bringIn}
          <textarea
            ref={input}
            aria-label={ASK_DOC_LABEL}
            placeholder={about ? "Ask about what's selected" : writes ? "Ask, or say what to write or change" : "Ask about this document"}
            value={text}
            rows={1}
            maxLength={DOC_QUESTION_MAX}
            onChange={onType}
            onKeyDown={(e) => {
              // Enter sends, ⇧Enter is a new line; one that picks a word while writing in another script does neither.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              ask(text);
            }}
            className="max-h-40 min-h-8 flex-1 resize-none border-0 bg-transparent py-1 text-base text-ink outline-none placeholder:text-faint [field-sizing:content] md:text-sm"
          />
          {busy ? (
            <IconButton key="stop" ref={stopper} label="Stop answering" variant="secondary" onClick={stop}>
              <Square aria-hidden className="fill-current" />
            </IconButton>
          ) : (
            <Button key="send" type="submit" aria-label="Send" title="Send" variant="primary" size="icon" disabled={!text.trim()}>
              <ArrowUp aria-hidden />
            </Button>
          )}
        </form>
      </footer>
    </SpectorPanel>
  );
}

function Answer({ reply, proofread, fills, find, onGoTo, here, onAgain, onOpen }: { reply: Exclude<Reply, { status: "checked" | "filled" | "no_blanks" | "terms" | "dates" | "changes" | "compared" | "handed" }>; proofread: boolean; fills: boolean; find?: FindingAsk; onGoTo: (link: PassageLink) => void; here: (r: RecordLink) => (() => void) | null; onAgain?: () => void; onOpen?: (todo: DocToDo) => void }) {
  if (reply.status === "asking") return <p className="text-muted">{fills ? "Looking through the records…" : "Reading the document…"}</p>;
  if (reply.status === "to_do") {
    const { opened, waits, at, open } = TO_DO[reply.todo];
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-ink-2">{reply.cant ?? (reply.opened ? opened : waits)}</p>
        {reply.at.length ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {at}
            {reply.at.map((link) => (
              <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
            ))}
          </p>
        ) : null}
        {reply.cant === NOWHERE || !onOpen ? null : (
          <Button size="sm" onClick={() => onOpen(reply)}>
            {reply.opened ? "Open it again" : open}
          </Button>
        )}
      </div>
    );
  }
  if (reply.status === "answered")
    return (
      <div className="flex flex-col gap-2">
        <ul className="flex flex-col gap-3">
          {reply.points.map((point, i) => (
            <li key={i} className="flex flex-col gap-1">
              <p>{point.text}</p>
              <p className="flex flex-wrap gap-x-3 gap-y-1">
                {point.from.map((link) => (
                  <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
                ))}
                <RecordLinks records={point.records ?? []} here={here} />
              </p>
              {point.unsure.length ? <p className="text-xs text-chip-warn-ink">Check against the text: {point.unsure.join(", ")}</p> : null}
            </li>
          ))}
        </ul>
        {reply.dropped ? (
          <p className="text-xs text-muted">
            {reply.dropped === 1 ? "One point was" : `${reply.dropped} points were`} left out: Spector couldn&apos;t show where {reply.dropped === 1 ? "it comes" : "they come"} from.
          </p>
        ) : null}
        <NotRead notRead={reply.notRead ?? []} />
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-ink-2">{reply.status === "failed" ? reply.message : reply.status === "stopped" ? "Stopped." : proofread && reply.status === "refused" ? "Spector couldn't proofread this document. Its spelling is still underlined in the text." : fills && reply.status === "refused" ? "Spector couldn't go through the records for this document's blanks." : reply.status === "too_many" ? "More has changed since then than Spector can go through at once. Pick a later version." : reply.status === "no_records" ? "There's nothing on file that you can open to check it against." : reply.status === "none" || reply.status === "unmatched" ? (find ? NONE_FOUND[find.kind] : "") : SAYS[reply.status]}</p>
      <NotRead notRead={("notRead" in reply && reply.notRead) || []} />
      {onAgain && (reply.status === "failed" || reply.status === "stopped" || reply.status === "unbacked") ? (
        <Button size="sm" onClick={onAgain}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
