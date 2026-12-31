"use client";

import { WorkingMark } from "@/components/brand/logos";
import { ANSWERING_COPY, ChatAnswerCard, RecordPagesProvider } from "@/components/results/chat-answer-card";
import type { PagesNow } from "@/lib/defense-report";
import { SentLine } from "@/components/results/sent-line";
import { SourceView } from "@/components/results/source-view";
import { Composer } from "@/components/composer/composer";
import { useSmartServices } from "@/components/composer/smart/services";
import { shortDate, SwapPicker } from "@/components/composer/chat-picker";
import { AppFrame } from "@/components/shell/app-frame";
import { ChatBar } from "@/components/shell/chat-menu";
import { ChatColumn } from "@/components/shell/chat-column";
import { useAgreementStarter } from "@/components/agreements/start-agreement";
import { AddToClient } from "./add-to-client";
import { AnswerFeedback } from "./answer-feedback";
import { CHANGE_CARD_GONE_COPY } from "@/lib/change-copy";
import { ChangeProposals, KeptChangeProposals } from "./change-proposals";
import { FactProposals } from "./fact-proposals";
import { NextPrompts } from "./next-prompts";
import {
  ClientContextProvider,
  SelectionPopover,
  type SelectionSource,
} from "@/components/firm/selection-popover";
import { QuoteDocument } from "./quote-document";
import { SentWords } from "./sent-words";
import { threadView } from "./thread-view";
import type { NavFeatures } from "@/components/shell/nav";
import { usePreviewState } from "@/components/shell/preview-state";
import { Button, FOCUS_RING } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { noticeFor, postCheck, sourceFor, type CheckInput } from "@/lib/check-session";
import { turnsFromMessages, type StoredMessage, type Turn } from "@/lib/chat-turns";
import { UNFILED, type ChatScope } from "@/lib/chat-scope";
import type { ChatAsk } from "@/lib/composer-state";
import { loadDocument, partOf } from "@/lib/smart/load";
import { joinDocuments } from "@/lib/smart/plan";
import { READS_LIMIT, sameRead, type NamedRead } from "@/lib/smart/sent";
import {
  HIDE_SUMMARY_COPY,
  SHOW_SUMMARY_COPY,
  SUMMARIZED_NOTICE,
} from "@/lib/answer-settings-copy";
import { aboutScope, useClientChoice } from "@/lib/use-client-choice";
import { peekHandOff, removeChatDocument, startChat, StartChatError, takeHandOff, useChat } from "@/lib/use-chat";
import type { RecallSource } from "@spector/core";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from "react";

export const NEW_CHAT_TITLE = "New chat";
export const CHAT_PROMPT = "Ask about a document, a matter or case law.";
export { ANSWERING_COPY };
export const CHECK_NEEDS_DOCUMENT_COPY =
  "Add a file or paste a brief, then send it to check its citations.";

/** A chat started in place, on Home or in Messages: its first question, and what to do once the chat exists. */
export interface ChatStart {
  /** Left out where the chat's own composer asks it (Messages). */
  ask?: ChatAsk;
  /** What the chat is made on (the question's client or matter chip, else unfiled). */
  scope: ChatScope;
  /** The chat was made: the page moves the address to it. */
  onCreated: (id: string) => void;
}

export interface ChatThreadProps {
  /** Null for a chat started in place (`start`): it is made while its first question is on its way. */
  chatId: string | null;
  start?: ChatStart;
  title: string | null;
  /** The stored messages, oldest first (`getConversation`). */
  messages: StoredMessage[];
  /** The chat's matter, fixed. */
  matter: { id: string; name: string } | null;
  /**
   * The matter's client, when the member can read it: where "Add to client" adds a note by default. For a client chat
   * (`clientChat`), the chat's own client.
   */
  client?: { id: string; name: string } | null;
  /** The chat is on its client alone, with no matter (D1): the client shows as its chip, and it isn't filed or shared yet. */
  clientChat?: boolean;
  /** Its matter is the member's to look at only: they ask about it, and nothing said here is offered to be kept on it. */
  viewOnly?: boolean;
  /** The agreement it was started beside: the way back to it. */
  agreement?: { id: string; title: string } | null;
  /** The chat's stored document (its name only), still attached after a reload until its chip is removed. */
  storedDocument?: { name: string } | null;
  /** The record pages the stored answers quote from, as they read now (D, Slice 3). */
  pages?: PagesNow;
  /** Filed checks on the matter this member may read. */
  filedChecks: number;
  /** What Spector reads in place of the older messages (C6); null when the chat isn't summarized. */
  summary?: string | null;
  /** The last summarized message's time (ISO). The summarized messages are the oldest, so the notice sits at the top. */
  summaryThrough?: string | null;
  /** Under the composer until the first question. */
  below?: ReactNode;
  /** Where a new chat starts, and where deleting this one leads: Home unless it's given. */
  home?: string;
  nav: NavFeatures;
  /**
   * The chat's menu (pin, rename, matter, share, archive, delete) and whose it is. Left out (a chat starting on
   * Home): the plain title. `owned` false: shared with the member, so read-only, with no composer.
   */
  menu?: { owned: boolean; sharedBy: string | null; pinned: boolean; archived: boolean };
}

/** The firm's documents the chat's questions read, each once: the last few of them. */
function recentReads(turns: readonly Turn[]): NamedRead[] {
  const reads = turns.flatMap((t) => t.reads ?? []);
  return reads.filter((r, i) => !reads.slice(i + 1).some((later) => sameRead(later, r))).slice(-READS_LIMIT);
}

const NONE_OPEN: readonly { name: string; text: string }[] = [];

/**
 * Those documents as they read now, for the Document tab, so a quote can be followed into the one it came from: after a
 * reload too, for they are the firm's own. One this reader can't open is left out.
 */
function useReadDocuments(reads: readonly NamedRead[]): readonly { name: string; text: string }[] {
  const key = JSON.stringify(reads);
  const [opened, setOpened] = useState(NONE_OPEN);
  useEffect(() => {
    const wanted = JSON.parse(key) as NamedRead[];
    if (wanted.length === 0) return;
    const asked = new AbortController();
    void Promise.all(wanted.map(async ({ id, name, part }) => ({ name, part, doc: await loadDocument(id, asked.signal) }))).then((read) => {
      if (!asked.signal.aborted) setOpened(read.flatMap(({ name, part, doc }) => (doc ? [{ name, text: partOf(doc, part) }] : [])));
    });
    return () => asked.abort();
  }, [key]);
  return opened;
}

/**
 * A chat at `/chats/<id>`: the thread (each question as a sent line; each answer as a checked answer card;
 * a clarifying question as a plain reply) and the composer, with the matter fixed. The Sources tab lists
 * every checked citation; the Document tab shows the document sent with the questions, while this page
 * holds it (Choice 5: its text is never stored), and the firm's documents they read.
 */
export function ChatThread({
  chatId: givenId,
  start,
  title,
  messages,
  matter,
  client = null,
  clientChat = false,
  viewOnly = false,
  agreement: beside = null,
  storedDocument = null,
  pages,
  filedChecks,
  summary = null,
  summaryThrough = null,
  below,
  home,
  nav,
  menu,
}: ChatThreadProps) {
  const initial = useMemo(() => turnsFromMessages(messages), [messages]);
  // A chat started from Home is made once, when its first question is sent (and again by Try again after a failure).
  const [chatId, setChatId] = useState(givenId);
  const making = useRef<Promise<string> | null>(null);
  const onCreated = useRef(start?.onCreated);
  // A new agreement for the chat's client, on its matter, unless the sentence names another.
  const agreement = useAgreementStarter({ client, matter: matter?.id ?? null });
  const services = useSmartServices(nav.foundation === true && menu?.owned !== false);
  // Left before the chat exists (Back, New chat): it is still made, and its first question still goes, but the
  // page that started it isn't told, so the address never moves to a chat no longer on screen.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const makeChat = useCallback(() => {
    making.current ??= startChat(start?.scope ?? UNFILED).then((made) => {
      if (!made.ok) {
        making.current = null;
        throw new StartChatError(made.message);
      }
      setChatId(made.id);
      if (shown.current) onCreated.current?.(made.id);
      return made.id;
    });
    return making.current;
  }, [start?.scope]);
  const chat = useChat(givenId ?? makeChat, initial, start?.ask);
  const preview = usePreviewState("sources", null);
  const router = useRouter();
  const [attached, setAttached] = useState<{ name: string; text: string } | null>(() =>
    start?.ask?.document && "text" in start.ask.document ? { name: start.ask.document.name, text: start.ask.document.text } : null,
  );
  const opened = useReadDocuments(recentReads(chat.turns));
  const document = useMemo(() => joinDocuments([...(attached ? [attached] : []), ...opened]), [attached, opened]);
  // Read without taking it: StrictMode calls this twice, and the effect below takes it once.
  const [handed] = useState(() => (givenId ? peekHandOff(givenId) : null));
  const [notice, setNotice] = useState<string | null>(null);
  // Said before anyone types: Spector can't answer here, since the client declined AI use.
  const declined = useClientChoice(menu?.owned === false ? null : chatId ? { kind: "chat", id: chatId } : aboutScope(start?.scope ?? UNFILED));
  const [passage, setPassage] = useState<string | null>(null);
  const lastTurn = useRef<HTMLDivElement>(null);
  // A next prompt picked under the latest answer: the composer sends it exactly as if it were typed (`ComposerChat.prompt`).
  const [prompt, setPrompt] = useState<{ text: string; key: number } | null>(null);

  function openQuote(quote: string) {
    setPassage(quote);
    preview.show("document", { user: true });
  }

  async function ask(a: ChatAsk): Promise<boolean> {
    if (a.document && "text" in a.document)
      setAttached({ name: a.document.name, text: a.document.text });
    return chat.send({ ...a, matterId: matter?.id ?? null });
  }

  // A question handed over from another page is asked once, as this page opens. It is sent after the
  // mount settles: StrictMode's simulated unmount cancels the timer, never a request in flight, and the
  // hand-off is taken when it is sent, so a second mount can't send it twice.
  useEffect(() => {
    if (!givenId) return;
    if (!handed?.ask) {
      // A handed-over document is a chip already (`handed`); use the hand-off up.
      if (handed) takeHandOff(givenId);
      return;
    }
    const timer = setTimeout(() => {
      const first = takeHandOff(givenId)?.ask;
      if (first) void ask(first);
    }, 0);
    return () => clearTimeout(timer);
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new question, and then its answer, scroll into view at the top of the thread (the composer sits
  // below the thread, never over it).
  const lastKind = chat.turns.at(-1)?.reply.kind;
  // Smoothly, unless the reader asked for reduced motion: never a snap.
  useEffect(() => {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    scrollWithin(lastTurn.current, { block: "start", behavior: still ? "auto" : "smooth" });
  }, [chat.turns.length, lastKind]);

  const startCheck = (input: CheckInput) => startCheckFrom(input, setNotice, (path) => router.push(path));

  const view = threadView(chat.turns);
  const settled = chat.turns.every((t) => t.reply.kind !== "answer" || t.reply.final);
  const last = chat.turns.at(-1);
  // A chat is called by its first question, here as in the list (`conversations.title`), until someone renames it.
  const called = title ?? chat.turns[0]?.question ?? NEW_CHAT_TITLE;
  // Where a selection in this chat's answers or sources came from, when added to the matter's context.
  const chatSource: SelectionSource = {
    kind: "chat",
    ref: chatId ? `/chats/${chatId}` : "/",
    // The fact sheet keeps at most 300 characters of a source's title; a long first question is cut.
    title: Array.from(called)
      .slice(0, 300)
      .join(""),
  };

  return (
    <RecordPagesProvider value={pages}>
    <ClientContextProvider matter={viewOnly ? null : matter}>
      <AppFrame
        preview={preview}
        nav={nav}
        title={called}
        titleIn="bar"
        hideTitle={Boolean(menu && chatId)}
        recentKey={`${chatId ?? "new"}:${chat.turns.length}:${chat.busy ? "busy" : "idle"}`}
        // A panel only once there is something to show in it: a document, or a checked citation.
        previewContent={
          document || view.citations.length > 0
            ? {
                sources: (
                  <SelectionPopover source={chatSource}>
                    <SourceView view={view} settled={settled} live={!settled} />
                  </SelectionPopover>
                ),
                document: document ? (
                  <QuoteDocument name={document.name} text={document.text} passage={passage} />
                ) : undefined,
              }
            : undefined
        }
      >
        {menu && chatId ? (
          <ChatBar
            agreement={beside}
            home={home}
            chat={{
              id: chatId,
              title: called,
              matter,
              client: clientChat ? client : null,
              ...menu,
            }}
          />
        ) : null}
        <ChatColumn
          empty={chat.turns.length === 0}
          prompt={CHAT_PROMPT}
          below={below}
          composer={
            menu && !menu.owned ? (
              <p className="py-3 text-center text-sm text-muted">
                Shared with you by {menu.sharedBy ?? "a colleague"}. Read only.
              </p>
            ) : (
            <>
            {/* Portalled: beside the composer, the only place it is started from, so an empty chat has it too. */}
            {agreement.dialog}
            <Composer
              onStart={startCheck}
              starting={chat.busy}
              running={false}
              onStop={() => undefined}
              chat={{
                onAsk: ask,
                smart: services,
                checksOff: nav.checksOn === false,
                matter: matter ? { ...matter, locked: true } : null,
                client: clientChat && client ? { ...client, locked: true } : null,
                initialDocument:
                  handed?.document ??
                  (start?.ask?.document && "text" in start.ask.document ? start.ask.document : null) ??
                  (handed?.ask?.document && "text" in handed.ask.document
                    ? handed.ask.document
                    : null),
                storedDocument,
                initialReads: start?.ask?.reads ?? handed?.ask?.reads ?? initial.at(-1)?.reads,
                onDocumentRemoved: () => {
                  if (chatId) void removeChatDocument(chatId);
                },
                filedChecks,
                reads: true,
                // Only a member reaches a chat.
                remember: true,
                onStartAgreement: agreement.start,
                prompt,
                answering: chat.busy,
                onStopAnswer: chat.stop,
                recall: { chatId },
              }}
            />
            </>
            )
          }
          notice={notice ?? declined}
        >
          {summary ? <SummaryNotice summary={summary} through={summaryThrough} /> : null}
          {chat.turns.map((turn) => (
            <ChatTurn
              key={turn.id}
              anchor={turn === last ? lastTurn : undefined}
              turn={turn}
              busy={chat.busy && turn === last}
              document={document}
              onRetry={() => chat.retry(turn.id)}
              // Next prompts under the latest answer only, and never while a turn is on its way.
              onPick={turn === last && !chat.busy && menu?.owned !== false ? (text) => setPrompt((p) => ({ text, key: (p?.key ?? 0) + 1 })) : undefined}
              // Swap, like the next prompts: the latest answer only, never while a turn is on its way or on a shared chat.
              onSwap={turn === last && !chat.busy && menu?.owned !== false ? (picked) => chat.swap(turn.id, picked) : undefined}
              onCheck={startCheck}
              onOpenQuote={document ? openQuote : undefined}
              matterId={viewOnly ? null : (matter?.id ?? null)}
              chatId={chatId}
              source={chatSource}
              client={viewOnly ? null : client}
            />
          ))}
        </ChatColumn>
      </AppFrame>
    </ClientContextProvider>
    </RecordPagesProvider>
  );
}

/** Starts a check from a chat and opens it; a refusal is said where the chat says things. */
export async function startCheckFrom(input: CheckInput, say: (notice: string) => void, open: (path: string) => void): Promise<boolean> {
  const chosen = sourceFor(input);
  if ("reason" in chosen) {
    say(chosen.reason);
    return false;
  }
  const result = await postCheck(chosen.source, input.mode);
  if (!result.ok) {
    say(noticeFor(result.error).message);
    return false;
  }
  open(`/checks/${encodeURIComponent(result.runId)}`);
  return true;
}

/** Above the older messages of a summarized chat: the notice, and the summary behind a toggle. */
function SummaryNotice({ summary, through }: { summary: string; through: string | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col items-start gap-2" data-summary-through={through ?? undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-sm text-muted">{SUMMARIZED_NOTICE}</p>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? HIDE_SUMMARY_COPY : SHOW_SUMMARY_COPY}
        </Button>
      </div>
      {open ? (
        <p
          id={id}
          className="max-w-prose rounded-md bg-surface px-4 py-3 text-sm whitespace-pre-wrap"
        >
          {summary}
        </p>
      ) : null}
    </div>
  );
}

/** One question and its answer, here and in the panel beside an agreement. */
export function ChatTurn({
  anchor,
  onOpenQuote,
  turn,
  busy,
  document,
  onRetry,
  onPick,
  onSwap,
  onCheck,
  matterId,
  chatId,
  source,
  client,
}: {
  anchor?: Ref<HTMLDivElement>;
  /** The chat, for feedback on its answers (null until a chat started from Home is made). */
  chatId: string | null;
  /** The chat, as a selection in its answer is added to the matter's context. */
  source: SelectionSource;
  /** The matter's client, the default for "Add to client". */
  client: { id: string; name: string } | null;
  /** The chat's matter, when they work on it: its answers may propose facts for the matter's fact sheet. */
  matterId: string | null;
  onOpenQuote?: (quote: string) => void;
  turn: Turn;
  busy: boolean;
  document: { name: string; text: string } | null;
  onRetry: () => void;
  /** Sends a next prompt as the next message; left out on every turn but the latest, and while one is on its way. */
  onPick?: (text: string) => void;
  /** Asks the question again using another chat; left out where Swap isn't offered. */
  onSwap?: (chatId: string) => void;
  onCheck: (input: CheckInput) => Promise<boolean>;
}) {
  const { reply } = turn;
  const sent = turn.document ? `${turn.question} · ${turn.document}` : turn.question;
  return (
    <div ref={anchor} className="mx-auto flex w-full max-w-[var(--thread-w)] scroll-mt-6 flex-col gap-4 text-md" data-testid="chat-turn">
      <SentLine question text={sent}>
        {turn.chips ? <SentWords text={sent} chips={turn.chips} /> : undefined}
      </SentLine>
      {turn.recalled ? <RecalledChip source={turn.recalled} chatId={chatId} onSwap={onSwap} /> : null}
      {reply.kind === "answer" ? (
        <AddToClient source={source} conversationId={chatId} messageId={reply.messageId || null} client={client}>
          <ChatAnswerCard
            answer={reply.answer}
            sources={reply.sources}
            final={reply.final}
            mentions={reply.mentions}
            textUnchecked={reply.textUnchecked}
            interrupted={reply.interrupted === true}
            onOpenQuote={onOpenQuote}
            recordScope={turn.recordScope ?? null}
          />
        </AddToClient>
      ) : reply.kind === "clarify" ? (
        <p className="prose-answer max-w-prose">{reply.question}</p>
      ) : reply.kind === "start_check" ? (
        <div className="flex flex-col items-start gap-2">
          {document ? (
            <Button
              variant="secondary"
              onClick={() =>
                void onCheck({ text: document.text, name: document.name, mode: turn.mode })
              }
            >
              Check the citations in {document.name}
            </Button>
          ) : (
            <p className="prose-answer max-w-prose">{CHECK_NEEDS_DOCUMENT_COPY}</p>
          )}
        </div>
      ) : busy && !turn.error ? (
        // The same working line the answer shows under its text (mark, size and words), so when the answer
        // arrives the line only moves below it: nothing changes size or flashes.
        <p data-testid="answering" className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
          <WorkingMark size={14} />
          {ANSWERING_COPY}
        </p>
      ) : null}
      {/* Feedback is for an answer that finished; one cut off by an error offers Try again instead. */}
      {chatId &&
      reply.kind === "answer" &&
      reply.final &&
      reply.messageId &&
      !turn.error &&
      !reply.interrupted ? (
        <AnswerFeedback key={reply.messageId} chatId={chatId} messageId={reply.messageId} />
      ) : null}
      {/* The answer's Defense Report: each statement with its source, check and status, to print or copy. */}
      {chatId && reply.kind === "answer" && reply.final && reply.messageId && !turn.error ? (
        <Link
          href={`/chats/${encodeURIComponent(chatId)}/report/${encodeURIComponent(reply.messageId)}`}
          className={cn("tap-target self-start text-sm text-muted underline decoration-current/40 underline-offset-4", FOCUS_RING)}
        >
          Defense Report
        </Link>
      ) : null}
      {onPick && reply.kind === "answer" && reply.final && !turn.error && !reply.interrupted && turn.suggestions?.length ? (
        <NextPrompts suggestions={turn.suggestions} onPick={onPick} />
      ) : null}
      {matterId && reply.kind === "answer" && turn.factProposals?.length ? (
        <FactProposals matterId={matterId} proposals={turn.factProposals} />
      ) : null}
      {turn.changeProposals?.length ? (
        <ChangeProposals proposals={turn.changeProposals} keep={("messageId" in reply && reply.messageId) || undefined} />
      ) : turn.changeOffered ? (
        <KeptChangeProposals id={"messageId" in reply ? reply.messageId : ""} gone={<p className="text-xs text-muted">{CHANGE_CARD_GONE_COPY}</p>} />
      ) : null}
      {turn.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <p>{turn.error}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RotateCcw aria-hidden />
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Above an answer that uses earlier work: "Using: Landlord agreement · Dec 8", linking to that chat, with Swap
 * (the member's own chat only), which opens the picker to use another chat instead.
 */
function RecalledChip({ source, chatId, onSwap }: { source: RecallSource; chatId: string | null; onSwap?: (chatId: string) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const swapButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  const close = () => {
    setOpen(false);
    swapButton.current?.focus({ preventScroll: true });
  };
  return (
    <div data-testid="recalled" className="flex flex-col items-start gap-2">
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <Link
          href={`/chats/${encodeURIComponent(source.conversationId)}`}
          className={`rounded-sm underline-offset-2 hover:text-ink hover:underline ${FOCUS_RING}`}
        >
          Using: {source.title} · {shortDate(source.at)}
        </Link>
        {onSwap ? (
          <button
            ref={swapButton}
            type="button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => setOpen((o) => !o)}
            className={`cursor-pointer rounded-sm underline-offset-2 hover:text-ink hover:underline ${FOCUS_RING}`}
          >
            Swap
          </button>
        ) : null}
      </p>
      {open && onSwap ? (
        <div id={id} className="w-full">
          <SwapPicker
            id={`${id}-picker`}
            inputRef={input}
            currentChatId={chatId}
            exclude={[source.conversationId]}
            onClose={close}
            onPick={(c) => {
              setOpen(false);
              onSwap(c.id);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
