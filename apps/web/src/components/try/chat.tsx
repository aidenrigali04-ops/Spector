"use client";

import { clsx } from "clsx";
import { ArrowUp, ArrowUpRight, CircleAlert, CircleDot, Paperclip, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ProductLogo, SpectorMark, WorkingMark } from "@/components/brand/logos";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { SentLine } from "@/components/results/sent-line";
import { ChatColumn } from "@/components/shell/chat-column";
import { START_TRIAL } from "@/components/site/links";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { useIsWide } from "@/components/shell/use-layout";
import { Button, IconButton, Sheet, StatusBadge, buttonClass } from "@/components/ui";
import { sourceKey, type SourceState } from "@/lib/chat-turns";
import { scrollWithin } from "@/lib/scroll-within";
import type { Answer } from "@spector/core";
import { answerFor, recorded, STARTERS, type CiteRow, type ListRow, type Recorded } from "./answers";
import { fill, toDoc } from "./markup";
import { CASE_FILE, CASE_PAGES } from "./data/case-file";
import { NowYours } from "./own-work";
import { DocView, PdfPages } from "./doc-view";
import { current, newId, update, useDemo } from "./store";
import type { Chat, Turn } from "./types";
import { Missing, TRY, textLink, useDemoShell } from "./ui";

const ANSWERS_NOTE = "Recorded answers about a sample firm. Not legal advice.";

/** The question box. Files are refused here: the demo has its own documents, and nothing a visitor has should be sent. */
function Composer({ onAsk, busy = false, ready = false, onOpenFile }: { onAsk: (q: string, file: boolean) => void; busy?: boolean; /** A new chat: the case PDF is attached and the prompt written. */ ready?: boolean; onOpenFile?: () => void }) {
  const docs = useDemo().docs.length;
  const [text, setText] = useState(ready ? CASE_FILE.prompt : "");
  const [file, setFile] = useState(ready);
  const { own } = useDemoShell();
  const send = () => {
    if (!text.trim() || busy) return;
    onAsk(text.trim(), file);
    setText("");
    setFile(false);
  };
  const refuse = (files: FileList | undefined | null) => {
    if (!files?.length) return false;
    own("docs");
    return true;
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (refuse(e.dataTransfer.files)) e.preventDefault();
      }}
      className="rounded-xl border border-line-strong bg-card shadow-raise transition-shadow focus-within:border-cta focus-within:shadow-focus"
    >
      {file ? (
        <div className="px-3 pt-3">
          <FileCard onOpen={onOpenFile} onRemove={() => setFile(false)} />
        </div>
      ) : null}
      <label htmlFor="demo-question" className="sr-only">
        Ask Spector about the sample firm
      </label>
      <textarea
        id="demo-question"
        rows={1}
        maxLength={600}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          if (refuse(e.clipboardData.files)) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        placeholder="Ask about a client, a matter or a document"
        className="field-sizing-content block max-h-48 min-h-14 w-full resize-none bg-transparent px-4 pt-4 text-base outline-none placeholder:text-muted"
      />
      <div className="flex items-center justify-between gap-3 p-2.5 pl-4">
        <span className="-ml-2 flex items-center gap-2">
          <Button variant="ghost" onClick={() => own("docs")}>
            <Paperclip aria-hidden /> Use your own file
          </Button>
          <span className="hidden text-xs text-muted sm:inline">or ask about {docs} sample documents</span>
        </span>
        <Button type="submit" variant="primary" size="lg" className="size-10 px-0" aria-label="Send" disabled={!text.trim() || busy}>
          <ArrowUp aria-hidden />
        </Button>
      </div>
    </form>
  );
}

/** The case PDF, as attached to a question: press it to read it. */
function FileCard({ onOpen, onRemove }: { onOpen?: () => void; onRemove?: () => void }) {
  return (
    <span className="flex w-fit max-w-full items-center rounded-lg border border-line-strong bg-paper">
      <button type="button" onClick={onOpen} className="flex min-w-0 items-center gap-3 rounded-lg p-2 pr-3 text-left transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-cta">
        <span aria-hidden className="grid h-10 w-8 shrink-0 place-items-center rounded-[4px] bg-danger-fill text-[10px] font-bold text-white">
          PDF
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{CASE_FILE.name}</span>
          <span className="block truncate text-xs text-muted">Bellhaven v. Coastline Freight, {CASE_PAGES.length} pages</span>
        </span>
      </button>
      {onRemove ? (
        <IconButton label="Remove file" size="sm" className="mr-1.5" onClick={onRemove}>
          <X />
        </IconButton>
      ) : null}
    </span>
  );
}

export function DemoHome() {
  const { ask } = useDemoShell();
  const [reading, setReading] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <Sheet open={reading} onOpenChange={setReading} title={titleOf(CASE_FILE.doc)} width={640}>
        <Passage doc={CASE_FILE.doc} quote={null} />
      </Sheet>
      <ChatColumn
        empty
        intro={
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="flex items-center gap-3 font-serif text-3xl font-medium tracking-tight">
              <SpectorMark size={32} className="size-8" /> Try Spector
            </h1>
            <p className="max-w-[52ch] text-base text-balance text-muted">You’re Dana Okafor, a partner at a made-up firm. The other side wants your client’s case thrown out. Press Send, or open any product in the menu.</p>
          </div>
        }
        composer={<Composer onAsk={ask} ready onOpenFile={() => setReading(true)} />}
        below={
          <>
            <ul aria-label="Questions to try" className="grid gap-x-6 sm:grid-cols-2">
              {STARTERS.map((id) => {
                const r = recorded(id)!;
                return (
                  <li key={id} className="border-b border-line">
                    <button type="button" onClick={() => ask(r.ask)} className="group flex min-h-12 w-full items-center gap-3 rounded-md py-2 text-left text-sm font-medium text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-cta">
                      <ProductLogo product={LOGO[id] ?? "docs"} size={18} />
                      <span className="min-w-0 flex-1">{r.ask}</span>
                      <ArrowUpRight aria-hidden className="size-4 text-icon opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="pt-5 text-center text-xs text-muted">{ANSWERS_NOTE}</p>
          </>
        }
      />
    </div>
  );
}
const LOGO: Record<string, "docs" | "agreements" | "calendar" | "invoices"> = { engage: "agreements", due: "calendar", unpaid: "invoices" };

/** Turns being answered now, so only a new question thinks out loud and an old chat opens finished. */
const answered = new Set<string>();

export function DemoChat({ id }: { id: string }) {
  const d = useDemo();
  const chat = d.chats.find((c) => c.id === id);
  if (!chat) return <Missing what="chat" href={TRY} back="Start a new chat" />;
  return <Conversation key={chat.id} chat={chat} />;
}

function Conversation({ chat }: { chat: Chat }) {
  const preview = usePreviewState("document");
  const wide = useIsWide();
  const [open, setOpen] = useState<{ doc: string; quote: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef<HTMLDivElement>(null);
  const count = chat.turns.length;
  useEffect(() => {
    scrollWithin(latest.current);
  }, [count]);

  // The question at the top and its answer below it, so reading starts at the beginning.
  const showLatest = useCallback(() => scrollWithin(latest.current), []);
  const ask = (question: string, file = false) => {
    update((d) => ({ ...d, chats: d.chats.map((c) => (c.id === chat.id ? { ...c, turns: [...c.turns, { id: newId("turn"), question, answer: null, file }] } : c)) }));
  };
  const panel = open ? <Passage doc={open.doc} quote={open.quote} /> : null;
  return (
    <PreviewContext.Provider value={preview}>
      <div className="flex h-full min-h-0">
        <h1 className="sr-only">{chat.title}</h1>
        <ChatColumn empty={false} className="min-w-0" composer={<Composer onAsk={ask} busy={busy} />} notice={<p className="text-xs text-muted">{ANSWERS_NOTE}</p>}>
          {chat.turns.map((t, i) => (
            <div key={t.id} ref={i === count - 1 ? latest : undefined} className={clsx("pt-6", i > 0 && i === count - 1 && "min-h-[calc(100dvh-15rem)]")}>
              <TurnView
                chat={chat.id}
                turn={t}
                last={i === count - 1}
                onBusy={setBusy}
                onAsk={ask}
                onWritten={showLatest}
                onOpen={(doc, quote) => setOpen({ doc, quote })}
              />
              {i === count - 1 && count >= 3 && !busy ? (
                <div className="mt-6">
                  <NowYours step="docs" action="Ask about your own case">You’ve seen how Spector answers. Bring in a case of yours and ask it the same things.</NowYours>
                </div>
              ) : null}
            </div>
          ))}
        </ChatColumn>
        {open && wide ? (
          <aside aria-label="Document" className="flex w-[440px] shrink-0 flex-col border-l border-line bg-paper">
            <PassageHead doc={open.doc} onClose={() => setOpen(null)} />
            <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto p-6">{panel}</div>
          </aside>
        ) : null}
        {!wide ? (
          <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={titleOf(open?.doc)}>
            {panel}
          </Sheet>
        ) : null}
      </div>
    </PreviewContext.Provider>
  );
}

const titleOf = (doc: string | undefined) => current().docs.find((x) => x.id === doc)?.title ?? "Document";

function PassageHead({ doc, onClose }: { doc: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-line py-2 pr-2 pl-6">
      <p className="min-w-0 flex-1 truncate font-medium">{titleOf(doc)}</p>
      <Link href={`${TRY}/docs/${doc}`} className={buttonClass("ghost", "sm")}>
        Open in Docs
      </Link>
      <IconButton label="Close document" size="sm" onClick={onClose}>
        <X />
      </IconButton>
    </div>
  );
}

function Passage({ doc, quote }: { doc: string; quote: string | null }) {
  const d = useDemo();
  const box = useRef<HTMLDivElement>(null);
  const x = d.docs.find((y) => y.id === doc);
  useEffect(() => {
    const mark = box.current?.querySelector<HTMLElement>("[data-passage]");
    if (mark) scrollWithin(mark, { block: "center" });
  }, [doc, quote]);
  if (!x) return <p className="text-muted">You deleted this document from the sample.</p>;
  return (
    <div ref={box}>
      {x.pdf ? <PdfPages pages={x.pdf.pages} mark={quote} /> : <DocView body={x.body} mark={quote} className="text-[15px]" />}
    </div>
  );
}

function TurnView({ chat, turn, last, onBusy, onAsk, onWritten, onOpen }: { chat: string; turn: Turn; last: boolean; onBusy: (b: boolean) => void; onAsk: (q: string) => void; onWritten: () => void; onOpen: (doc: string, quote: string | null) => void }) {
  const found = turn.answer === null ? answerFor(turn.question) : recorded(turn.answer);
  const checks = found?.reply.kind === "answer" ? found.reply.answer.why.length + found.reply.answer.missing.length : found?.reply.kind === "check" ? found.reply.rows.length : 0;
  const done = checks + 1;
  // 0 thinking, 1 written, then one more for each source checked.
  const [step, setStep] = useState(turn.answer !== null || answered.has(turn.id) ? done : 0);
  const working = step < done;

  useEffect(() => {
    if (step >= done) return;
    const t = setTimeout(() => setStep((s) => s + 1), step === 0 ? 1100 : 320);
    return () => clearTimeout(t);
  }, [step, done]);

  // The latest turn holds the question box until it has answered.
  useEffect(() => {
    if (last) onBusy(working);
  }, [last, working, onBusy]);

  useEffect(() => {
    if (step < 1 || answered.has(turn.id)) return;
    onWritten();
    answered.add(turn.id);
    // The answer is kept with the turn; a draft or an agreement it makes is filed once.
    const reply = found?.reply;
    update((d) => {
      let next = d;
      let made: Turn["made"];
      if (reply?.kind === "doc" && !turn.made) {
        const id = newId("doc");
        made = { kind: "docs", id };
        next = { ...next, docs: [{ ...reply.make(d), id, updated: d.today, comments: [], suggestions: [] }, ...next.docs] };
      } else if (reply?.kind === "agreement" && !turn.made) {
        const id = newId("ag");
        made = { kind: "agreements", id };
        next = { ...next, agreements: [{ ...reply.make(d), id, updated: d.today }, ...next.agreements] };
      }
      return { ...next, chats: next.chats.map((c) => (c.id !== chat ? c : { ...c, turns: c.turns.map((t) => (t.id === turn.id ? { ...t, answer: found?.id ?? "none", ...(made ? { made } : {}) } : t)) })) };
    });
  }, [step, done, found, turn, chat, onWritten]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-end gap-2">
        {turn.file ? <FileCard onOpen={() => onOpen(CASE_FILE.doc, null)} /> : null}
        <SentLine text={turn.question} question />
      </div>
      <div className="flex gap-3">
        {step === 0 || working ? <WorkingMark size={22} className="mt-0.5 size-[22px]" /> : <SpectorMark size={22} className="mt-0.5 size-[22px]" />}
        <div className="min-w-0 flex-1" aria-live={last ? "polite" : undefined}>
          {step === 0 ? <p className="thinking-shimmer w-fit text-md">{turn.file ? "Reading the motion…" : "Reading the sample firm’s work…"}</p> : <ReplyView found={found} turn={turn} checked={step - 1} final={!working} onOpen={onOpen} />}
          {!working && last && found ? (
            <ul aria-label="Ask next" className="mt-6 flex flex-col">
              {found.next.map((n) => (
                <li key={n} className="border-t border-line">
                  <button type="button" onClick={() => onAsk(recorded(n)!.ask)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left text-ink-2 hover:text-cta-ink focus-visible:outline-2 focus-visible:outline-cta">
                    {recorded(n)!.ask} <ArrowUpRight aria-hidden className="size-4 shrink-0 text-icon" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ReplyView({ found, turn, checked, final, onOpen }: { found: Recorded | null; turn: Turn; checked: number; final: boolean; onOpen: (doc: string, quote: string | null) => void }) {
  const d = useDemo();
  const { signUp, ask } = useDemoShell();
  if (!found) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-md">The demo only has answers about its sample firm, and this question isn’t one it knows. Start a free trial and your question will be waiting in your own workspace.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => signUp(turn.question)}>
            {START_TRIAL}
          </Button>
          <Button onClick={() => ask(recorded("lease")!.ask)}>Try a sample question</Button>
        </div>
      </div>
    );
  }
  const reply = found.reply;
  if (reply.kind === "answer") {
    return <ChatAnswerCard answer={reply.answer} sources={sourcesOf(reply.answer, checked)} final={final} onOpenQuote={(quote) => onOpen(reply.doc, quote)} />;
  }
  if (reply.kind === "check") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-lg font-semibold tracking-headline">{reply.lead}</p>
        <ul className="flex flex-col border-t border-line">
          {reply.rows.map((r, i) => (
            <CiteLine key={r.cite} row={r} checking={i >= checked} onOpen={() => onOpen(reply.doc, r.cite)} />
          ))}
        </ul>
        <p className="text-xs text-muted">Spector finds the case, reads the page and compares the quote word for word. It doesn’t say whether a case has been overruled.</p>
      </div>
    );
  }
  if (reply.kind === "list") {
    const { lead, rows } = reply.list(d);
    return (
      <div className="flex flex-col gap-4">
        <p className="text-lg font-semibold tracking-headline">{lead}</p>
        {rows.length > 0 ? (
          <ul className="border-t border-line">
            {rows.map((r) => (
              <ListLine key={r.href + r.title} row={r} />
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  const kind = reply.kind === "doc" ? "docs" : "agreements";
  const doc = turn.made?.kind === "docs" ? d.docs.find((x) => x.id === turn.made!.id) : undefined;
  const agreement = turn.made?.kind === "agreements" ? d.agreements.find((x) => x.id === turn.made!.id) : undefined;
  const body = doc?.body ?? (agreement ? toDoc(fill(agreement.body, agreement.terms)) : null);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-md">{reply.lead}</p>
      {body ? (
        <Link href={`${TRY}/${kind}/${turn.made!.id}`} className="group block overflow-hidden rounded-lg border border-line-strong transition-shadow hover:shadow-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
          <span className="flex items-center gap-3 border-b border-line px-4 py-3">
            <ProductLogo product={kind} size={20} />
            <span className="min-w-0 flex-1 truncate font-medium">{doc?.title ?? agreement?.name}</span>
            <span className="text-cta-ink group-hover:underline">Open</span>
          </span>
          <span aria-hidden className="block max-h-64 overflow-hidden mask-b-from-60% px-6 py-5">
            <DocView body={body} className="text-[14px]" />
          </span>
        </Link>
      ) : (
        <p className="text-muted">You deleted this from the sample.</p>
      )}
    </div>
  );
}

/** Each quoted source, once its turn to be checked has come. */
function sourcesOf(a: Answer, checked: number): Record<string, SourceState> {
  const keys = [...a.why.map((w, i) => [sourceKey("why", i), w.source.kind] as const), ...a.missing.map((m, i) => [sourceKey("missing", i), m.source.kind] as const)];
  return Object.fromEntries(keys.slice(0, checked).filter(([, kind]) => kind === "document").map(([k]) => [k, { citation: null, quote: "exact" as const }]));
}

function CiteLine({ row, checking, onOpen }: { row: CiteRow; checking: boolean; onOpen: () => void }) {
  return (
    <li className="flex flex-col gap-2 border-b border-line py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {checking ? <span className="inline-flex h-6 items-center text-sm text-muted">Checking</span> : <StatusBadge status={row.status} />}
        <button type="button" onClick={onOpen} className={clsx(textLink, "min-w-0 text-left font-serif text-[15px] underline decoration-current/40")}>
          {row.cite}
        </button>
      </div>
      {checking ? null : (
        <>
          <p className="text-md">{row.says}</p>
          {row.wrote ? (
            <dl className="grid gap-x-3 gap-y-1 rounded-md bg-surface px-4 py-3 sm:grid-cols-[7rem_1fr]">
              <dt className="text-muted">Your brief</dt>
              <dd className="font-serif text-[15px]">“{row.wrote}”</dd>
              <dt className="text-muted">The opinion</dt>
              <dd className="font-serif text-[15px]">“{row.opinion}”</dd>
            </dl>
          ) : null}
        </>
      )}
    </li>
  );
}

const TONE: Record<ListRow["tone"], ReactNode> = {
  danger: <CircleAlert aria-hidden className="size-4 text-danger-mark" />,
  warn: <TriangleAlert aria-hidden className="size-4 text-warn-mark" />,
  plain: <CircleDot aria-hidden className="size-4 text-icon" />,
};

function ListLine({ row }: { row: ListRow }) {
  return (
    <li className="border-b border-line">
      <Link href={row.href} className="-mx-2 flex items-start gap-3 rounded-md px-2 py-3 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta">
        <span className="mt-0.5">{TONE[row.tone]}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{row.title}</span>
          <span className="block text-muted">{row.detail}</span>
        </span>
        <span className={clsx("shrink-0 text-sm", row.tone === "danger" ? "text-danger" : "text-muted")}>{row.at}</span>
      </Link>
    </li>
  );
}

