"use client";

import { AnswerCard } from "@/components/results/answer-card";
import { DocumentView } from "@/components/results/document-view";
import { sentLine } from "@/components/results/results";
import { SentLine } from "@/components/results/sent-line";
import { SourceView } from "@/components/results/source-view";
import { Button } from "@/components/ui";
import { useAgreementStarter } from "@/components/agreements/start-agreement";
import { ChatThread } from "@/components/chat/chat-thread";
import { ChecksOff } from "@/components/composer/checks-off";
import { Composer } from "@/components/composer/composer";
import { useSmartServices } from "@/components/composer/smart/services";
import { DeleteCheck } from "@/components/history/delete-check";
import { FileToMatter } from "@/components/firm/file-to-matter";
import { ClientContextProvider, SelectionPopover } from "@/components/firm/selection-popover";
import { ReportRow } from "@/components/report/copy-summary";
import type { CheckRecord } from "@/lib/check-record";
import { CHECKS_OFF_COPY, type CheckInput } from "@/lib/check-session";
import { sameScope, scopeClient, scopeFromRefs, scopeHref, scopeMatter, UNFILED, type ChatScope } from "@/lib/chat-scope";
import type { ChatAsk } from "@/lib/composer-state";
import { handOff, startChat, type HandOff } from "@/lib/use-chat";
import { aboutScope, useClientChoice } from "@/lib/use-client-choice";
import { reportText } from "@/lib/report";
import { useCheckSession } from "@/lib/use-check-session";
import { MODE_LABELS } from "@spector/core";
import { MessageSquare, RotateCcw } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ShellContext, type Seed } from "./shell-context";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro } from "./first-run";
import { useMember } from "./member";
import type { NavFeatures } from "./nav";
import { usePreviewState } from "./preview-state";
import { RunSteps } from "./run-steps";
import { WIDE_QUERY } from "./use-layout";
import { HOME_PATH } from "@/lib/site-routing";

/**
 * The chat-first experience, on `/dashboard` (runId null) and at `/checks/<id>`: the frame, the run state, the
 * composer, and the conversation (what was sent, then the answer card), with the preview's Document,
 * Sources and Steps tabs. A start moves the address to `/checks/<id>` without a remount.
 */
export function CheckWorkspace({
  runId = null,
  initial,
  nav,
  below,
  scope: addressScope = UNFILED,
}: {
  runId?: string | null;
  initial?: CheckRecord;
  nav?: NavFeatures;
  /**
   * The client or matter Home's address names (`/dashboard?client=<id>`, `/dashboard?matter=<id>`), as the member may read it: a reload
   * or Back keeps what a record's Chat or the composer chose (D1). Unfiled when the address names none, or one the
   * member can't read.
   */
  scope?: ChatScope;
  /** Under the composer on the first screen (Home's one card, when there is one). */
  below?: ReactNode;
} = {}) {
  const session = useCheckSession({ runId, initial });
  const { run } = session;
  // The selected citation belongs to the run on screen: a start, New check or a Recent run clears it.
  const preview = usePreviewState("document", run?.id ?? null);
  const [composerKey, setComposerKey] = useState(0);
  const router = useRouter();
  // The shell's New chat (rail, ⌘⇧O, a module's start): a fresh first screen, with its text in the composer.
  // A record's Chat (a matter's quick action) seeds its matter too: the chat it opens is bound to it.
  const shell = useContext(ShellContext);
  const seed = shell?.seed;
  const seedKey = seed?.key ?? 0;
  const seenSeed = useRef(seedKey);
  // The seed is used once: kept here for this visit (New check reuses it), then emptied in the shell, so
  // Home visited again later (the rail's logo, a home link) never brings back an old matter or text.
  const [seedStart, setSeedStart] = useState(() => startFrom(seed));
  if (seed && seed.key !== seedStart.key && (seed.text || seed.refs.length > 0))
    setSeedStart(startFrom(seed));
  const clearSeed = shell?.clearSeed;
  useEffect(() => {
    if (runId === null && seed && (seed.text || seed.refs.length > 0)) clearSeed?.(seed.key);
  }, [seed, runId, clearSeed]);
  // What the next chat is about. It comes from outside (a record's seed, then the address) and changes in the
  // composer; each change goes in the address, so a reload or Back keeps it.
  const [scope, setScope] = useState<ChatScope>(() => (seedStart.scope.kind !== "unfiled" ? seedStart.scope : addressScope));
  // Changes when the scope comes from outside, so the composer starts again with its chip; a pick inside it doesn't.
  const [scopeKey, setScopeKey] = useState(0);
  const [seenScope, setSeenScope] = useState({ seed: seedStart.key, address: addressScope });
  if (seenScope.seed !== seedStart.key || !sameScope(seenScope.address, addressScope)) {
    const fromSeed = seenScope.seed !== seedStart.key && seedStart.scope.kind !== "unfiled";
    setSeenScope({ seed: seedStart.key, address: addressScope });
    const next = fromSeed ? seedStart.scope : addressScope;
    if (!sameScope(next, scope)) {
      setScope(next);
      setScopeKey((k) => k + 1);
    }
  }
  const chooseScope = useCallback((next: ChatScope) => {
    setScope(next);
    const href = scopeHref(next);
    if (window.location.pathname === HOME_PATH && window.location.pathname + window.location.search !== href) {
      window.history.replaceState(window.history.state, "", href);
    }
  }, []);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  // Asking a question is for a signed-in member; a visitor runs checks only (owner, 2026-12-06).
  const member = useMember();
  const chatOn = nav?.chatOn === true && member !== null;
  const services = useSmartServices(chatOn && nav?.foundation === true);
  // The check on screen's document, while this page holds its text (Choice 5: never stored).
  // The record the page opened with, while it is the check on screen; a check started in this tab has none.
  const record = initial && run && initial.id === run.id ? initial : null;
  // The matter the check on screen is filed to, as it opened or as filed here: where a selection is added.
  const [filed, setFiled] = useState<{
    runId: string;
    matter: { id: string; name: string } | null;
  } | null>(null);
  const filedTo = run && filed?.runId === run.id ? filed.matter : (record?.matter ?? null);
  // Only the person who ran a check may stop, delete or file it; a colleague's check is for reading (F6).
  // Fails closed: a check counts as the viewer's only when the server said so or it was started in this tab.
  const mine = session.startedHere || record?.mine === true;
  const currentDocument =
    run && session.documentText ? { name: run.name, text: session.documentText } : null;

  // A question asked here opens its chat in place, at once: the question and Spector answering are on screen in the
  // same frame, the chat is made while the question is on its way, and the address moves to it with pushState (no
  // remount, no navigation). Back (or Home, or New chat) returns to the first screen.
  const [chatStart, setChatStart] = useState<{ key: number; ask: ChatAsk; scope: ChatScope; path: string | null } | null>(null);
  // The client the next chat is about declined AI use: the box says so before anyone types.
  const declined = useClientChoice(chatOn && run === null && !chatStart ? aboutScope(scope) : null);
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (chatStart && pathname !== chatStart.path) setChatStart(null);
  }
  // The in-place chat on screen: a chat made after the reader left it (Back, New chat, another question) never
  // moves the address.
  const shownChat = useRef<number | null>(null);
  useEffect(() => {
    shownChat.current = chatStart?.key ?? null;
  }, [chatStart?.key]);
  const chatStarted = useCallback((key: number, id: string) => {
    if (shownChat.current !== key) return;
    const path = `/chats/${encodeURIComponent(id)}`;
    setChatStart((c) => (c?.key === key ? { ...c, path } : c));
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
  }, []);
  // Forward (or Back) to a chat's address this page no longer holds: the history entry keeps Home's page, so the
  // chat's page is fetched for its address, as a check's run follows its address (`useCheckSession`).
  const chatPath = pathname !== null && /^\/chats\/[^/]+\/?$/.test(pathname);
  const heldPath = chatStart?.path ?? null;
  useEffect(() => {
    if (chatPath && heldPath !== pathname) router.refresh();
  }, [chatPath, heldPath, pathname, router]);

  // "Prepare an engagement letter for…" and `/send-for-signature`: a new agreement, for whoever the sentence is about.
  const agreement = useAgreementStarter({ client: null, matter: null });
  const agreementsOn = nav?.foundation === true && member !== null;

  /**
   * Opens a new chat and hands it the first question (on `chatScope`, the composer's client or matter chip) or the
   * document; false (with a notice) when it can't start.
   */
  async function openChat(h: HandOff, chatScope: ChatScope = UNFILED): Promise<boolean> {
    setChatNotice(null);
    // A question opens its chat here, in place.
    if (h.ask && !h.document) {
      setChatStart({ key: Date.now(), ask: h.ask, scope: chatScope, path: null });
      return true;
    }
    const made = await startChat(chatScope);
    if (!made.ok) {
      setChatNotice(made.message);
      return false;
    }
    handOff(made.id, h);
    router.push(`/chats/${encodeURIComponent(made.id)}`);
    return true;
  }
  // "Ask about this document": one chat per press, however fast the second click. Stays busy on success (the page moves on).
  const asking = useRef(false);
  const [askBusy, setAskBusy] = useState(false);
  async function askAboutDocument(document: { name: string; text: string }) {
    if (asking.current) return;
    asking.current = true;
    setAskBusy(true);
    let opened = false;
    try {
      opened = await openChat({ document });
    } finally {
      if (!opened) {
        asking.current = false;
        setAskBusy(false);
      }
    }
  }
  // The run is over (finished or not): a citation with no badge now won't get one.
  const settled = session.phase === "done" || session.phase === "incomplete";
  // Only live checking animates; while reconnecting, pending citations hold still.
  const live = session.phase === "checking";

  async function start(input: CheckInput) {
    const started = await session.start(input);
    // Beside the chat on a wide screen; never as a sheet the person didn't ask for. An automatic show
    // keeps the tab the person is reading (Sources, Document) and opens Steps only when closed or on it.
    if (started) preview.show("steps");
    return started;
  }

  function newCheck() {
    setChatStart(null);
    session.reset();
    setComposerKey((k) => k + 1);
    if (window.matchMedia?.(WIDE_QUERY).matches) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("#content [data-composer-input]")?.focus({ preventScroll: true }),
      );
    }
  }

  useEffect(() => {
    if (seenSeed.current === seedKey) return;
    seenSeed.current = seedKey;
    if (runId !== null) return;
    // A fresh first screen once the shell has passed the seed down (newCheck only resets this page's state).
    const frame = requestAnimationFrame(newCheck);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, runId]);

  const retryButton = session.canRetry ? (
    <Button variant="secondary" size="sm" onClick={session.retry}>
      <RotateCcw aria-hidden />
      Retry
    </Button>
  ) : null;

  // Checks are off (the published site): say so before anything is sent, and after a refused send, with a next step.
  const checksOff = (
    <p className="text-xs text-muted">
      <ChecksOff />
    </p>
  );

  const notice = chatNotice ? (
    <p>{chatNotice}</p>
  ) : session.starting ? (
    <p className="text-muted">Starting the check…</p>
  ) : session.notice?.message === CHECKS_OFF_COPY ? (
    checksOff
  ) : session.notice ? (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p>{session.notice.message}</p>
      {retryButton}
    </div>
  ) : declined ? (
    <p>{declined}</p>
  ) : nav?.checksOn === false && !(chatOn && run === null) ? (
    // On a member's first screen the Citations tile says it.
    checksOff
  ) : null;

  if (chatStart && nav) {
    return (
      <ChatThread
        key={chatStart.key}
        chatId={null}
        start={{ ask: chatStart.ask, scope: chatStart.scope, onCreated: (id) => chatStarted(chatStart.key, id) }}
        title={null}
        messages={[]}
        matter={scopeMatter(chatStart.scope)}
        client={scopeClient(chatStart.scope)}
        clientChat={chatStart.scope.kind === "client"}
        filedChecks={0}
        nav={nav}
      />
    );
  }

  return (
    <AppFrame
      preview={preview}
      nav={nav}
      title={session.ready ? (run?.name ?? "New check") : ""}
      announcement={session.announcement}
      recentKey={run ? `${run.id}:${settled ? "settled" : "running"}` : ""}
      titleIn="bar"
      hideTitle={run === null}
      // The panel belongs to a check: the first screen has none, so it shows no panel button either.
      previewContent={
        run
          ? {
              steps: <RunSteps events={session.events} view={session.view} live={session.live} />,
              document: (
                <DocumentView
                  text={session.documentText}
                  pasted={run.pasted}
                  view={session.view}
                  settled={settled}
                  live={live}
                />
              ),
              sources: (
                <ClientContextProvider matter={member !== null ? filedTo : null}>
                  <SelectionPopover
                    source={{ kind: "check", ref: `/checks/${run.id}`, title: run.name }}
                  >
                    <SourceView view={session.view} settled={settled} live={live} />
                  </SelectionPopover>
                </ClientContextProvider>
              ),
            }
          : undefined
      }
    >
      <ChatColumn
        pending={!session.ready}
        empty={run === null}
        intro={<FirstRunIntro asking={chatOn} />}
        below={below}
        steady={chatOn}
        composer={
          <>
          {agreementsOn ? agreement.dialog : null}
          <Composer
            key={`${composerKey}:${seedKey}:${scopeKey}`}
            initialText={run === null ? seedStart.text : undefined}
            onStart={start}
            starting={session.starting}
            running={session.phase === "checking" || session.phase === "reconnecting"}
            canStop={mine}
            stopping={session.stopping}
            // Stops the run on the server; its stream then ends with `run_stopped` and the page shows Stopped.
            onStop={session.stop}
            firstRun={run === null}
            chat={
              chatOn
                ? {
                    onAsk: (ask: ChatAsk, chosen) => openChat({ ask }, chosen),
                    smart: services,
                    checksOff: nav?.checksOn === false,
                    currentDocument,
                    // The @ list: a new chat may use earlier ones.
                    recall: { chatId: null },
                    matter:
                      run === null && scope.kind === "matter"
                        ? { ...scope.matter, clientId: scope.clientId, locked: false }
                        : null,
                    client: run === null && scope.kind === "client" ? { ...scope.client, locked: false } : null,
                    onScopeChange: run === null ? chooseScope : undefined,
                    onStartAgreement: agreementsOn ? agreement.start : undefined,
                  }
                : undefined
            }
          />
          </>
        }
        notice={notice}
      >
        {run ? (
          <>
            <SentLine
              pasted={run.pasted}
              text={sentLine({
                name: run.name,
                pasted: run.pasted,
                size: run.size,
                text: session.documentText,
                mode: MODE_LABELS[session.view.mode ?? run.mode],
              })}
            />
            <AnswerCard
              view={session.view}
              phase={session.phase ?? "checking"}
              events={session.events}
              problem={
                session.problem ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">{session.problem.title}</p>
                    <p className="text-sm text-muted">{session.problem.detail}</p>
                    {session.retryUnavailable ? (
                      <p className="text-sm text-muted">{session.retryUnavailable}</p>
                    ) : null}
                    {retryButton ? <div>{retryButton}</div> : null}
                  </div>
                ) : null
              }
            />
            {settled ? (
              <ReportRow
                checkId={run.id}
                reportOn={nav?.history === true}
                text={reportText(session.view, {
                  documentName: run.name,
                  mode: session.view.mode ?? run.mode,
                  state:
                    session.view.status === "stopped"
                      ? "stopped"
                      : session.phase === "done"
                        ? "finished"
                        : "not_finished",
                  // The record's finish time, as the report shows it; a check run in this tab has no record yet, and its
                  // record is settled with the last event's time.
                  checkedAt: initial?.finishedAt ?? session.events.at(-1)?.at ?? null,
                })}
              >
                {/* Delete is for a check that is done or stopped. A lost or ended-early stream may still be running on the server, and nothing here could stop it. */}
                {nav?.checksOn === true &&
                mine &&
                (session.phase === "done" || session.view.status === "stopped") ? (
                  <DeleteCheck
                    checkId={run.id}
                    onDeleted={() => router.push(nav.history ? "/checks" : HOME_PATH)}
                  />
                ) : null}
                {/* Filing is for a signed-in member with the firm database; a visitor has no matters. */}
                {nav?.foundation === true && member !== null ? (
                  <FileToMatter
                    key={run.id}
                    checkId={run.id}
                    matter={record?.matter ?? null}
                    canFile={mine}
                    onFiled={(matter) => setFiled({ runId: run.id, matter })}
                  />
                ) : null}
              </ReportRow>
            ) : null}
            {chatOn && currentDocument ? (
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={askBusy}
                  onClick={() => void askAboutDocument(currentDocument)}
                >
                  <MessageSquare aria-hidden />
                  Ask about this document
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </ChatColumn>
    </AppFrame>
  );
}

/** What a seed starts Home with: its text, and the matter or client it names (a record's Chat). */
function startFrom(seed: Seed | undefined): { key: number; text: string; scope: ChatScope } {
  return {
    key: seed?.key ?? 0,
    text: seed?.text ?? "",
    scope: scopeFromRefs(seed?.refs ?? []),
  };
}
