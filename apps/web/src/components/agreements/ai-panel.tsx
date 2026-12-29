"use client";

import { ago, agreementBrief, asksToFillIn, asksToImprove, stepNow, variableInfo, type SendTodo, type SigningStep } from "@spector/core/agreements";
import { DEFAULT_RUN_MODE } from "@spector/core";
import { asksToProofread } from "@spector/core/docs";
import { clsx } from "clsx";
import { ArrowLeft, ArrowUp, Square, SquareArrowOutUpRight, SquarePen, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { turnsFromMessages } from "@/lib/chat-turns";
import { useClientChoice } from "@/lib/use-client-choice";
import { StartChatError, startChat, useChat } from "@/lib/use-chat";
import type { AgreementChat } from "@/server/agreements/chat";
import type { AgreementDetail } from "@/server/agreements/queries";
import { approvalHold } from "./approval";
import { CheckText, useTextCheck, type DraftHost, type TextCheck } from "./check-text";
import { FillDraft, useDraftFill, type DraftFill } from "./fill-draft";
import { ImproveDraft, useLooseEnds, type ImproveHost, type LooseEnds } from "./improve-draft";
import { PlanDraft, type PlanHost } from "./plan-draft";
import type { PlanKept } from "./plan-rows";
import { SpectorMark } from "../brand/logos";
import { ChatTurn, startCheckFrom } from "../chat/chat-thread";
import { NextPrompts } from "../chat/next-prompts";
import { threadView } from "../chat/thread-view";
import { ClientContextProvider } from "../firm/selection-popover";
import { RecordPagesProvider } from "../results/chat-answer-card";
import { SourceView } from "../results/source-view";
import { PreviewContext, usePreviewState } from "../shell/preview-state";
import { Button, IconButton } from "../ui";

/*
 * Spector beside an agreement, in place of its tools: where it stands and what's left, worked out from the record,
 * and, where the firm's chat is on, questions about it. Each question carries the agreement as it reads at that
 * moment, typed-in changes included. The chat they make stays with the agreement: it's here again the next time the
 * panel opens, and in Chats where the agreement is filed.
 *
 * On a draft it also checks the text, where that's on (check-text.tsx).
 *
 * What an answer rests on opens from here as it does in a chat: words from the agreement on its page, a case in the
 * panel, over the chat.
 */

export const ASK_LABEL = "Ask Spector about this agreement";
export const ASK_PLACEHOLDER = "Ask about this agreement";
export const ASKING_OFF_COPY = "Questions about an agreement aren't open yet.";

const FIX: Record<SendTodo["fix"], string> = { text: "Write it", recipients: "Open Recipients", fields: "Place a field", variables: "Fill it in", fees: "Show the table" };
/** The most that's listed before "and 3 more": a template's blanks can run to a page. */
const LISTED = 6;

const DRAFT_PROMPTS = ["Explain this in plain words", "What could the client object to?", "Is anything missing from it?"];
const SENT_PROMPTS = ["Explain this in plain words", "What does each side have to do, and by when?", "How does it end?"];

/** Tab goes round inside it while it covers the page. */
function keepInside(e: KeyboardEvent<HTMLElement>) {
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), textarea, input, select, summary, [tabindex='0']")].filter((el) => !el.closest("[hidden]"));
  const from = e.shiftKey ? stops[0] : stops.at(-1);
  if (document.activeElement !== from && document.activeElement !== e.currentTarget) return;
  if (document.activeElement === e.currentTarget && !e.shiftKey) return;
  e.preventDefault();
  (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
}

interface PanelProps {
  agreement: AgreementDetail;
  steps: SigningStep[];
  /** What still stops a draft going out; empty once it's sent. */
  todos: SendTodo[];
  timeZone: string;
  now: string;
  /** The firm's chat answers here. */
  chatOn: boolean;
  /** Counts the times it was opened by hand: each puts the keyboard in it. */
  asked: number;
  /** On a narrow screen it covers the page, as a dialog. */
  modal: boolean;
  /** Closed, and kept as it was: a question on its way is still answered. */
  hidden: boolean;
  /** Its width beside the page. */
  className?: string;
  /** How many links wait to be passed on. */
  toPassOn: number;
  /** What a proofread's fixes are made in; null where Spector doesn't proofread ("agreements-proofread"), or it isn't a draft of theirs to change. */
  proof?: DraftHost | null;
  /** What its loose ends are put right in; null likewise ("agreements-improve"). */
  improve?: ImproveHost | null;
  /** What its blanks are filled in; null likewise ("agreements-fill"). */
  fill?: DraftHost | null;
  /** What was asked for as the draft was made and its template lacks, and what puts it in; null when there's nothing of it left ("agreements-draft"). */
  plan?: { kept: PlanKept; host: PlanHost } | null;
  onFix: (todo: SendTodo) => void;
  onPass: () => void;
  /** Shows words an answer quotes from the agreement where they are in its text. */
  onShowWords: (words: string) => void;
  onClose: () => void;
}

/** `kept`: the reader's latest chat on the agreement, still being read as the page opens. */
export default function AiPanel({
  kept,
  proofAsks = 0,
  improveAsks = 0,
  fillAsks = 0,
  settle,
  ...props
}: PanelProps & {
  kept?: Promise<AgreementChat | null>;
  /** Counts the times a proofread was asked for from the toolbar. */
  proofAsks?: number;
  /** The same for its loose ends. */
  improveAsks?: number;
  /** And for what goes in its blanks. */
  fillAsks?: number;
  /** Saves what's typed: false when it couldn't be. */
  settle: () => Promise<boolean>;
}) {
  const latest = kept ? use(kept) : null;
  const checking = useTextCheck(props.agreement.id, proofAsks, settle);
  const improving = useLooseEnds(props.agreement.id, improveAsks, settle);
  const filling = useDraftFill(props.agreement.id, fillAsks, settle);
  // New chat starts the panel over, what the checks found too, but for what's typed and not sent yet.
  const [begun, setBegun] = useState(0);
  const [text, setText] = useState("");
  return (
    <Panel
      key={begun}
      {...props}
      asked={props.asked + begun}
      kept={latest}
      checking={checking}
      improving={improving}
      filling={filling}
      fresh={begun > 0}
      text={text}
      setText={setText}
      onNew={() => {
        checking.clear();
        improving.clear();
        filling.clear();
        setBegun((n) => n + 1);
      }}
    />
  );
}

function Panel({
  agreement: a,
  kept,
  fresh,
  text,
  setText,
  onNew,
  steps,
  todos,
  timeZone,
  now,
  chatOn,
  asked,
  modal,
  hidden,
  className,
  toPassOn,
  proof = null,
  improve = null,
  fill = null,
  plan = null,
  checking,
  improving,
  filling,
  onFix,
  onPass,
  onShowWords,
  onClose,
}: PanelProps & {
  kept: AgreementChat | null;
  checking: TextCheck;
  improving: LooseEnds;
  filling: DraftFill;
  /** After New chat: nothing kept is opened. */
  fresh: boolean;
  text: string;
  setText: React.Dispatch<React.SetStateAction<string>>;
  onNew: () => void;
}) {
  const router = useRouter();
  const [chatId, setChatId] = useState<string | null>(fresh ? null : (kept?.id ?? null));
  const [notice, setNotice] = useState<string | null>(null);
  const making = useRef<Promise<string> | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  const last = useRef<HTMLDivElement>(null);
  const heading = useId();

  // A chat is made with its first question, filed where the agreement is; after a failure, the next one tries again.
  const makeChat = useCallback(() => {
    making.current ??= startChat({ kind: "agreement", agreementId: a.id }).then((made) => {
      if (!made.ok) {
        making.current = null;
        throw new StartChatError(made.message);
      }
      setChatId(made.id);
      return made.id;
    });
    return making.current;
  }, [a.id]);
  // Read again as the page refreshes: the chat on screen goes on with it, and any other one is left alone.
  const same = kept?.id === chatId ? kept : null;
  const stored = useMemo(() => (same ? turnsFromMessages(same.messages) : []), [same]);
  // Said before anyone types, as in the chat; the server decides again on each question.
  const declined = useClientChoice(!chatOn ? null : chatId ? { kind: "chat", id: chatId } : { kind: "client", id: a.client_id });
  const chat = useChat(chatId ?? makeChat, stored);
  const latest = chat.turns.at(-1);
  // Every answer's sources ask for this: without it, one that rests on anything can't be drawn at all.
  const preview = usePreviewState("sources", chatId);
  const cases = useMemo(() => threadView(chat.turns), [chat.turns]);
  const settled = chat.turns.every((t) => t.reply.kind !== "answer" || t.reply.final);
  const reading = preview.open && cases.citations.length > 0;
  // A check is asked for here or on the toolbar: a source open over the chat makes way for what it finds.
  const { close: closeSource } = preview;
  const checks = [checking, improving, filling].some(({ now }) => now?.status === "asking");
  useEffect(() => {
    if (checks) closeSource();
  }, [checks, closeSource]);
  /** From a case back to the chat, at the citation it was opened from. */
  const backToChat = () => {
    const opener = preview.takeOpener();
    preview.close();
    requestAnimationFrame(() => {
      if (!opener?.isConnected) return;
      opener.focus({ preventScroll: true });
      scrollWithin(opener, { block: "nearest" });
    });
  };
  // The browser's Back shows the page as it was left, and the chat may have gone on since, on its own page.
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current && chatId) router.refresh();
    seen.current = true;
    // As the page is shown again, not as the chat is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // An approval it waits for is left to do as much as an empty value is. After the rest: what changes once it's
  // approved has to be approved again.
  const hold = a.status !== "draft" ? null : a.approval.status === "pending" && a.approval.mine && todos.length > 0 ? "Then it needs your approval." : approvalHold(a.approval);
  const brief = () => ({ name: a.title, text: agreementBrief(a, steps, [...todos.map((t) => t.problem), ...(hold ? [hold] : [])]) });

  async function ask(question: string) {
    const asking = question.trim();
    if (!asking || chat.busy) return;
    // Each has its own list, whose changes are made in the draft.
    const check = proof && asksToProofread(asking) ? checking : improve && asksToImprove(asking) ? improving : fill && asksToFillIn(asking) ? filling : null;
    if (check) {
      setNotice(null);
      setText((now) => (now.trim() === asking ? "" : now));
      return check.run();
    }
    setNotice(null);
    preview.close();
    if (await chat.send({ text: asking, mode: DEFAULT_RUN_MODE, document: brief(), matterId: a.matter_id })) {
      // A suggestion picked leaves what they were typing.
      setText((now) => (now.trim() === asking ? "" : now));
    }
  }

  /** Over the page, where a phone's keyboard would come up and cover what it says, the panel itself has the focus. */
  const takeFocus = () => ((modal ? null : input.current) ?? panel.current)?.focus({ preventScroll: true });
  useEffect(() => {
    if (asked > 0 && !hidden) takeFocus();
    // Only as it opens: a window made wider or narrower has its own rule below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, hidden]);
  // Covering the page, opened from the address or by a narrower window: nothing behind it can have the keyboard.
  useEffect(() => {
    if (modal && !hidden && !panel.current?.contains(document.activeElement)) takeFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal, hidden]);

  // Send turns into Stop and a suggestion goes once it's picked: the keyboard stays in here when the button it was on does.
  const inside = useRef(false);
  useEffect(() => {
    const at = (e: Event) => {
      inside.current = panel.current?.contains(e.target as Node) ?? false;
    };
    document.addEventListener("focusin", at);
    document.addEventListener("pointerdown", at, true);
    return () => {
      document.removeEventListener("focusin", at);
      document.removeEventListener("pointerdown", at, true);
    };
  }, []);
  useEffect(() => {
    if (!hidden && inside.current && document.activeElement === document.body) takeFocus();
  });

  // Each question, and then its answer, at the top of the panel; a chat that was kept opens there.
  const lastKind = latest?.reply.kind;
  const scrolled = useRef(false);
  useEffect(() => {
    const still = !scrolled.current || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    scrolled.current = true;
    scrollWithin(last.current, { block: "start", behavior: still ? "auto" : "smooth" });
  }, [chat.turns.length, lastKind]);

  const made = a.events.find((e) => e.kind === "created");
  const at = stepNow(steps);
  const step = steps[at - 1]!;
  const over = steps.every((s) => s.state === "done");
  const left = todos.length + (hold && todos.length > 0 ? 1 : 0);
  const listed = hold ? LISTED - 1 : LISTED;
  const more = todos.length - listed;

  return (
    <PreviewContext.Provider value={preview}>
    <aside
      ref={panel}
      tabIndex={-1}
      aria-labelledby={heading}
      hidden={hidden}
      role={modal ? "dialog" : undefined}
      aria-modal={modal || undefined}
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          if (reading) backToChat();
          else onClose();
        } else if (e.key === "Tab" && modal) keepInside(e);
      }}
      className={clsx("outline-none flex min-h-0 w-full shrink-0 flex-col border-line bg-paper max-lg:fixed max-lg:inset-0 max-lg:z-[var(--z-modal)] lg:border-l", className)}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <SpectorMark size={18} />
        <h2 id={heading} className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          Spector <span className="text-xs font-normal text-muted">on this agreement</span>
        </h2>
        {latest ? (
          <IconButton label="New chat" variant="ghost" disabled={chat.busy} onClick={onNew}>
            <SquarePen aria-hidden />
          </IconButton>
        ) : null}
        {chatId ? (
          <Link
            href={`/chats/${encodeURIComponent(chatId)}`}
            aria-label="Open this chat on its own page"
            title="Open this chat on its own page"
            className="inline-flex size-8 items-center justify-center rounded-md text-icon hover:bg-surface hover:text-ink"
          >
            <SquareArrowOutUpRight aria-hidden className="size-4" />
          </Link>
        ) : null}
        <IconButton label="Close Spector" shortcut="⌘J" variant="ghost" onClick={onClose}>
          <X aria-hidden />
        </IconButton>
      </header>

      {reading ? (
        <section aria-label="Sources" className="scroll-quiet flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 text-ink">
          <Button variant="ghost" size="sm" className="-ml-3 self-start text-muted" onClick={backToChat}>
            <ArrowLeft aria-hidden /> Back to the chat
          </Button>
          <SourceView view={cases} settled={settled} live={!settled} />
        </section>
      ) : null}
      <div hidden={reading} className="scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm leading-[1.6] text-ink">
        {made ? (
          <p className="text-xs text-muted">
            {made.actor_label ?? "Someone"} made it{a.template_name ? ` from ${a.template_name}` : ""} · {ago(made.at, new Date(now), timeZone)}
          </p>
        ) : null}

        {/* From the record, not an answer: always there, always what the page says. */}
        <section aria-label="Where it stands" className="flex flex-col gap-2">
          {todos.length > 0 ? (
            <>
              <p>{left === 1 ? "One thing is left before it can be sent:" : `${left} things are left before it can be sent:`}</p>
              <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-faint">
                {todos.slice(0, listed).map((t) => (
                  <li key={t.problem}>
                    {t.variable ? `${variableInfo(t.variable).label} is empty.` : t.problem}{" "}
                    <button type="button" onClick={() => onFix(t)} className="font-medium text-cta-ink underline-offset-2 hover:underline">
                      {t.blank ? FIX.variables : FIX[t.fix]}
                    </button>
                  </li>
                ))}
                {more > 0 ? <li className="text-muted">and {more} more</li> : null}
                {hold ? <li>{hold}</li> : null}
              </ul>
            </>
          ) : over ? (
            <p>It&apos;s done: signed, filed and passed on.</p>
          ) : (
            <p>
              <span className="font-medium">
                Step {at} of {steps.length} · {step.label}
              </span>
              <span className="block text-ink-2">{step.detail}</span>
            </p>
          )}
          {toPassOn > 0 ? (
            <p>
              {toPassOn === 1 ? "One link waits" : `${toPassOn} links wait`} for you to pass on.{" "}
              <button type="button" onClick={onPass} className="font-medium text-cta-ink underline-offset-2 hover:underline">
                Pass {toPassOn === 1 ? "it" : "them"} on
              </button>
            </p>
          ) : null}
        </section>

        {plan ? <PlanDraft kept={plan.kept} host={plan.host} /> : null}
        {fill ? <FillDraft checking={filling} host={fill} agreement={a} /> : null}
        {improve ? <ImproveDraft checking={improving} host={improve} /> : null}
        {proof ? <CheckText checking={checking} host={proof} /> : null}

        <RecordPagesProvider value={same?.pages}>
        <ClientContextProvider matter={a.matter_id ? { id: a.matter_id, name: a.matter_title ?? "this matter" } : null}>
          {chat.turns.map((turn) => (
            <ChatTurn
              key={turn.id}
              anchor={turn === latest ? last : undefined}
              // Every question here is about the agreement on screen: its name after each would only repeat it.
              turn={{ ...turn, document: null }}
              busy={chat.busy && turn === latest}
              document={turn.reply.kind === "start_check" ? brief() : null}
              onRetry={() => chat.retry(turn.id, brief())}
              onPick={turn === latest && !chat.busy ? (picked) => void ask(picked) : undefined}
              onOpenQuote={onShowWords}
              onCheck={(check) => startCheckFrom(check, setNotice, (path) => router.push(path))}
              matterId={a.matter_id}
              chatId={chatId}
              source={{ kind: "chat", ref: chatId ? `/chats/${chatId}` : "/", title: a.title.slice(0, 300) }}
              client={{ id: a.client_id, name: a.client_name }}
            />
          ))}
        </ClientContextProvider>
        </RecordPagesProvider>
        {chatOn && !latest ? <NextPrompts suggestions={a.status === "draft" ? DRAFT_PROMPTS : SENT_PROMPTS} onPick={(picked) => void ask(picked)} /> : null}
        {declined ? <p className="text-sm text-ink-2">{declined}</p> : null}
        {notice ? (
          <p role="alert" className="text-sm text-ink-2">
            {notice}
          </p>
        ) : null}
      </div>

      <footer className="shrink-0 px-3.5 pt-1 pb-3.5">
        {chatOn ? (
          <form
            className="flex items-end gap-2 rounded-[16px] border border-line-strong bg-paper py-2 pr-2 pl-4 shadow-[0_2px_8px_rgb(14_20_34/0.06)] focus-within:border-cta"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
          >
            <textarea
              ref={input}
              aria-label={ASK_LABEL}
              placeholder={ASK_PLACEHOLDER}
              value={text}
              rows={1}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, ⇧Enter is a new line; one that picks a word while writing in another script does neither.
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void ask(text);
              }}
              className="max-h-40 min-h-8 flex-1 resize-none border-0 bg-transparent py-1 text-base text-ink outline-none placeholder:text-faint [field-sizing:content] md:text-sm"
            />
            {chat.busy ? (
              <IconButton key="stop" label="Stop answering" variant="secondary" onClick={chat.stop}>
                <Square aria-hidden className="fill-current" />
              </IconButton>
            ) : (
              <Button key="send" type="submit" aria-label="Send" title="Send" variant="primary" size="icon" disabled={!text.trim()}>
                <ArrowUp aria-hidden />
              </Button>
            )}
          </form>
        ) : (
          <p className="px-1.5 text-xs text-muted">{ASKING_OFF_COPY}</p>
        )}
      </footer>
    </aside>
    </PreviewContext.Provider>
  );
}
