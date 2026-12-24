"use client";

import type { Answer, GeneralAnswer } from "@spector/core";
import { clsx } from "clsx";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, type ReactNode, type Ref } from "react";
import { WorkingMark } from "@/components/brand/logos";
import { NextPrompts } from "@/components/chat/next-prompts";
import { SentWords } from "@/components/chat/sent-words";
import { ANSWERING_COPY, ChatAnswerCard } from "@/components/results/chat-answer-card";
import { SentLine } from "@/components/results/sent-line";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { START_TRIAL } from "@/components/site/links";
import { Button, StatusBadge, buttonClass } from "@/components/ui";
import { holderOf, nextOf, recorded, type Recorded } from "./answers";
import { CASE_FILE, CASE_PAGES } from "./data/case-file";
import type { Opened } from "./passage";
import { useDemo } from "./store";
import { caseBehind, checkedIn, type Progress } from "./turns";
import type { CiteRow, Said, Turn } from "./types";
import { textLink, useDemoShell } from "./ui";

/** The case PDF as it was attached to a question: press it to read it. */
function FileCard({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-fit max-w-full cursor-pointer items-center gap-3 self-end rounded-lg border border-line-strong bg-paper p-2 pr-3 text-left text-sm transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
    >
      <span aria-hidden className="grid h-10 w-8 shrink-0 place-items-center rounded-[4px] bg-danger-fill text-[10px] font-bold text-white">
        PDF
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{CASE_FILE.name}</span>
        <span className="block truncate text-xs text-muted">{CASE_PAGES.length} pages</span>
      </span>
    </button>
  );
}

/** One question and what it was told, drawn as the product draws them (components/chat/chat-thread.tsx). */
export function TurnView({
  anchor,
  turn,
  now,
  first,
  roomy,
  seen,
  onNext,
  onAgain,
  onOpen,
  after,
}: {
  anchor?: Ref<HTMLDivElement>;
  turn: Turn;
  /** How much of its answer is there. */
  now: Progress;
  /** The first question of the chat shows its file as a card. */
  first: boolean;
  /** The latest of several keeps enough room under it to stand at the top. */
  roomy: boolean;
  /** The recorded answers this chat has had. */
  seen: ReadonlySet<string>;
  /** Asks one of the questions offered next; left out on every turn but the latest, and while it's being answered. */
  onNext?: (r: Recorded) => void;
  onAgain?: () => void;
  onOpen: (opened: Opened) => void;
  after?: ReactNode;
}) {
  const sent = turn.file && !first && turn.check === undefined ? `${turn.question} · ${CASE_FILE.name}` : turn.question;
  const next = useMemo(() => nextOf(turn.said.form === "note" ? turn.said.near : (recorded(turn.said.id)?.next ?? []), seen), [turn.said, seen]);
  return (
    <div ref={anchor} className={clsx("mx-auto flex w-full max-w-[var(--thread-w)] scroll-mt-6 flex-col gap-4 text-md", roomy && "min-h-[calc(100dvh-19rem)]")}>
      {turn.file && first ? <FileCard onOpen={() => onOpen({ doc: CASE_FILE.doc, quote: null })} /> : null}
      <SentLine question text={sent}>
        {turn.chips ? <SentWords text={sent} chips={turn.chips} /> : undefined}
      </SentLine>
      {now.looking ? (
        turn.stopped === undefined ? (
          <p className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
            <WorkingMark size={14} />
            {ANSWERING_COPY}
          </p>
        ) : null
      ) : (
        <SaidView turn={turn} now={now} onOpen={onOpen} />
      )}
      {turn.stopped === undefined ? null : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {/* One with some of it written says so itself. */}
          {now.looking || turn.said.form === "check" ? <p>You stopped this answer.</p> : null}
          {onAgain ? (
            <Button size="sm" onClick={onAgain}>
              <RotateCcw aria-hidden /> Try again
            </Button>
          ) : null}
        </div>
      )}
      {onNext && turn.stopped === undefined ? <NextPrompts suggestions={next.map((r) => r.ask)} onPick={(ask) => onNext(next.find((r) => r.ask === ask)!)} /> : null}
      {after}
    </div>
  );
}

function SaidView({ turn, now, onOpen }: { turn: Turn; now: Progress; onOpen: (opened: Opened) => void }) {
  const { said } = turn;
  const stopped = turn.stopped !== undefined;
  switch (said.form) {
    case "answer":
      return <AnswerView r={recorded(said.id)} now={now} stopped={stopped} onOpen={onOpen} />;
    case "text":
      return <TextView turn={turn} text={said.text} now={now} stopped={stopped} />;
    case "check":
      return <CheckView said={said} now={now} stopped={stopped} onOpen={onOpen} />;
    case "note":
      return <NoteView said={said} question={turn.question} />;
  }
}

function AnswerView({ r, now, stopped, onOpen }: { r: Recorded | null; now: Progress; stopped: boolean; onOpen: (opened: Opened) => void }) {
  const d = useDemo();
  const preview = usePreviewState();
  const beside = useMemo(
    () => ({
      ...preview,
      // The product opens its Sources tab here. The sample opens the case beside the chat, as it does a document.
      openCitation: (id: string) => {
        const behind = caseBehind(id);
        if (behind) onOpen(behind);
      },
    }),
    [preview, onOpen],
  );
  if (r?.reply.form !== "answer") return null;
  const answer: Answer = r.reply.answer;
  const sources = Object.fromEntries(
    checkedIn(r)
      .slice(0, now.checked)
      .map(({ key, state }) => [key, state]),
  );
  return (
    <PreviewContext.Provider value={beside}>
      <ChatAnswerCard answer={answer} sources={sources} final={now.final || stopped} interrupted={stopped} onOpenQuote={(quote) => onOpen({ doc: holderOf(r, quote, d), quote })} />
    </PreviewContext.Provider>
  );
}

/** An email or a letter, as it's written. */
function TextView({ turn, text, now, stopped }: { turn: Turn; text: string; now: Progress; stopped: boolean }) {
  const from = [...(turn.file ? [CASE_FILE.name] : []), ...(turn.reads ?? []).map((r) => r.name)];
  const answer: GeneralAnswer = { kind: "general", text: text.slice(0, Math.ceil(text.length * now.written)), general: true, citations: [], quotes: [], writtenFrom: from };
  return <ChatAnswerCard answer={answer} sources={{}} final={now.final || stopped} interrupted={stopped} />;
}

function CheckView({ said, now, stopped, onOpen }: { said: Extract<Said, { form: "check" }>; now: Progress; stopped: boolean; onOpen: (opened: Opened) => void }) {
  const reply = recorded(said.id)?.reply;
  const doc = reply?.form === "check" ? reply.doc : null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg font-semibold tracking-headline">{now.final ? said.lead : `Checking ${said.rows.length} citations`}</p>
      <ul className="flex flex-col border-t border-line">
        {said.rows.map((row, i) => (
          <CiteLine key={row.cite} row={row} state={i < now.checked ? "done" : stopped ? "stopped" : "checking"} onOpen={doc ? () => onOpen({ doc, quote: row.cite }) : undefined} />
        ))}
      </ul>
      <p className="text-xs text-muted">Spector finds the case, reads the page and compares the quote word for word. It doesn’t say whether a case has been overruled.</p>
    </div>
  );
}

function CiteLine({ row, state, onOpen }: { row: CiteRow; state: "checking" | "done" | "stopped"; onOpen?: () => void }) {
  return (
    <li className="flex flex-col gap-2 border-b border-line py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {state === "done" ? <StatusBadge status={row.status} /> : <span className="inline-flex h-6 items-center text-sm text-muted">{state === "checking" ? "Checking" : "Not checked"}</span>}
        <button type="button" onClick={onOpen} className={clsx(textLink, "min-w-0 cursor-pointer text-left font-serif text-[15px] underline decoration-current/40")}>
          {row.cite}
        </button>
      </div>
      {state === "done" ? <p>{row.says}</p> : null}
      {state === "done" && row.opinion !== undefined ? (
        <dl className="grid gap-x-3 gap-y-1 rounded-md bg-surface px-4 py-3 text-sm sm:grid-cols-[7rem_1fr]">
          <dt className="text-muted">Your brief</dt>
          <dd className="font-serif text-[15px]">“{row.wrote}”</dd>
          <dt className="text-muted">The opinion</dt>
          <dd className="font-serif text-[15px]">“{row.opinion}”</dd>
        </dl>
      ) : null}
    </li>
  );
}

function NoteView({ said, question }: { said: Extract<Said, { form: "note" }>; question: string }) {
  const { signUp } = useDemoShell();
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="max-w-prose">{said.text}</p>
      {said.signUp ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button variant="primary" onClick={() => signUp(question)}>
            {START_TRIAL}
          </Button>
          <p className="text-sm text-muted">Your question goes with you.</p>
        </div>
      ) : null}
      {said.link ? (
        <Link href={said.link.href} className={buttonClass("secondary")}>
          {said.link.label}
        </Link>
      ) : null}
    </div>
  );
}
