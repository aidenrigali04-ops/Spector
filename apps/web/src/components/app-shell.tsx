"use client";

import { countCitations, DEFAULT_SPECTOR_MODEL, reduceRun, SpectorModelId, type Mode } from "@spector/core";
import { clsx } from "clsx";
import { PlayCircle, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { focusFirst } from "@/lib/focus";
import {
  checkedAt,
  isIncomplete,
  retryUnavailableCopy,
  runPhase,
  runProblem,
  type LiveState,
  type RunProblem,
} from "@/lib/run-ui";
import { sampleRunEvents } from "@/lib/sample-run";
import {
  describeSource,
  forgetSource,
  recallSource,
  rememberSource,
  startCheck,
  type CheckSource,
  type RunRecord,
} from "@/lib/start-check";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useRunStream } from "@/lib/use-run-stream";
import { DocumentCard } from "./document-card";
import { Greeting } from "./greeting";
import { LeftRail } from "./left-rail";
import { LivePanel } from "./live-panel";
import { PromptPill, type Persona, type PromptSubmission } from "./prompt-pill";
import { RunPanel, type PanelFocus } from "./run-panel";
import { RunSummary } from "./run-summary";
import { TopBar } from "./top-bar";

type PanelContent = { kind: "empty" } | { kind: "sample"; key: number } | { kind: "live" };

interface Notice {
  text: string;
  /** Offer the recorded sample (checks are off, or there is nothing to check). */
  offerSample?: boolean;
  /** A start that failed for a reason worth retrying. */
  retry?: CheckSource;
  /** A typed question that contains citations: offer to check them. */
  check?: { count: number; text: string };
}

/** Learn for students, Work for lawyers, until Spaces set their own default (UI-PLAN.md §12). */
const DEFAULT_MODE: Record<Persona, Mode> = { student: "learn", lawyer: "work" };

const CHECKS_OFF_COPY = "Citation checking isn't open yet. Watch a sample check to see how it works.";
const ANSWERS_COPY = "Answers aren't open yet. When they are, each one opens with its verification, like the sample.";
const ONE_FILE_COPY = "Check one file at a time for now. Remove the others, then send again.";
const NOTHING_TO_CHECK_COPY = "Paste a brief or add a file to check its citations.";
const PASTED_NAME = "Pasted text";

const RUN_KEY = "spector:run";

function parseRun(raw: string): (RunRecord & { pasted: boolean }) | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<RunRecord & { pasted: boolean }>;
    if (typeof r.runId !== "string" || typeof r.name !== "string" || typeof r.size !== "string") return null;
    return { runId: r.runId, name: r.name, size: r.size, pasted: r.pasted === true };
  } catch {
    return null;
  }
}

/** The text a submission checks, or a file to upload. Null with a reason when there is nothing to start. */
function sourceFor(sub: PromptSubmission): { source: CheckSource } | { reason: string } {
  if (sub.files.length > 1) return { reason: ONE_FILE_COPY };
  if (sub.files[0]) return { source: { kind: "file", file: sub.files[0] } };
  const text = [...sub.pasted, sub.text].filter((t) => t.trim()).join("\n\n");
  if (!text.trim()) return { reason: NOTHING_TO_CHECK_COPY };
  return { source: { kind: "text", text, name: PASTED_NAME } };
}

/**
 * The app frame (UI-PLAN.md §3): rail, top bar, conversation column, live panel.
 * Shortcuts: ⌘. panel, ⌘⇧O new chat, / focuses the prompt.
 *
 * Checking a document: the pill's Check action, its paste offer or an uploaded file starts a run
 * (`POST /api/checks`). The column shows the document card and, once the run is over, its summary; the
 * panel follows the run live. The run id is kept for the tab's session, so a refresh reconnects to it.
 */
export function AppShell({ persona = "student" }: { persona?: Persona }) {
  const [rail, setRail] = usePersistentState("spector:rail", "open");
  const [panelWidth, setPanelWidth] = usePersistentState("spector:panel-width", "0");
  const [storedModel, setModel] = usePersistentState("spector:model", DEFAULT_SPECTOR_MODEL);
  const [, setDraft] = usePersistentState("spector:draft:home", "");
  const [storedRun, setStoredRun] = usePersistentState(RUN_KEY, "", { session: true });
  const model = SpectorModelId.safeParse(storedModel).data ?? DEFAULT_SPECTOR_MODEL;
  const run = useMemo(() => parseRun(storedRun), [storedRun]);

  const [mode, setMode] = useState<Mode>(DEFAULT_MODE[persona]);
  const [mobileRail, setMobileRail] = useState(false);
  const [panel, setPanel] = useState<PanelContent | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [chatKey, setChatKey] = useState(0);
  const [starting, setStarting] = useState(false);
  const [focus, setFocus] = useState<PanelFocus | null>(null);
  /** Bumped by New chat, so a start still in flight is dropped when it answers. */
  const generation = useRef(0);
  /** Set when a check has started: focus moves off the reset pill to the panel heading. */
  const [startedRun, setStartedRun] = useState<string | null>(null);

  const sample = useMemo(() => sampleRunEvents(), []);
  const stream = useRunStream(run?.runId ?? null);
  const view = useMemo(() => reduceRun(stream.events), [stream.events]);
  const live: LiveState = { connection: stream.connection, ended: stream.ended };
  const incomplete = run !== null && isIncomplete(view, live);
  const phase = runPhase(view, live);
  const problem = run ? runProblem(view, live) : null;
  const retryUnavailable =
    run && problem?.action === "restart" && !recallSource(run.runId) ? retryUnavailableCopy(run.pasted) : undefined;

  useEffect(() => {
    if (!startedRun) return;
    const frame = requestAnimationFrame(() => focusFirst(document));
    return () => cancelAnimationFrame(frame);
  }, [startedRun]);

  // A run kept from before a refresh: open the panel on it once.
  const [restored, setRestored] = useState<string | null>(null);
  if (run && restored !== run.runId) {
    setRestored(run.runId);
    if (panel === null) setPanel({ kind: "live" });
  }

  const watchSample = useCallback(() => {
    setPanel({ kind: "sample", key: Date.now() });
    setNotice(null);
  }, []);

  const newChat = useCallback(() => {
    generation.current += 1;
    setStarting(false);
    setDraft("");
    setNotice(null);
    setStoredRun("");
    forgetSource();
    setPanel((p) => (p?.kind === "live" ? null : p));
    setChatKey((k) => k + 1);
    setMobileRail(false);
    requestAnimationFrame(() => document.getElementById("prompt")?.focus());
  }, [setDraft, setStoredRun]);

  const hasRun = run !== null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === ".") {
        e.preventDefault();
        setPanel((p) => (p ? null : hasRun ? { kind: "live" } : { kind: "empty" }));
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      } else if (e.key === "/" && !mod) {
        const target = e.target as HTMLElement | null;
        const typing = target?.closest("input, textarea, select, [contenteditable='true']");
        if (!typing) {
          e.preventDefault();
          document.getElementById("prompt")?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat, hasRun]);

  async function runCheck(source: CheckSource) {
    if (starting) return;
    const gen = generation.current;
    setStarting(true);
    setNotice(null);
    const result = await startCheck(source, model);
    // New chat while this was starting: the person moved on, so the late run never appears.
    if (gen !== generation.current) return;
    setStarting(false);
    if (!result.ok) {
      setNotice(
        result.error.kind === "disabled"
          ? { text: CHECKS_OFF_COPY, offerSample: true }
          : { text: result.error.message, ...(result.error.retry ? { retry: source } : {}) },
      );
      return;
    }
    rememberSource(result.runId, source);
    setStoredRun(JSON.stringify({ runId: result.runId, ...describeSource(source), pasted: source.kind === "text" }));
    setRestored(result.runId);
    setFocus(null);
    setDraft("");
    setChatKey((k) => k + 1);
    setPanel({ kind: "live" });
    setStartedRun(result.runId);
  }

  function onSubmit(sub: PromptSubmission) {
    const checking = sub.action === "check" || sub.attachments > 0;
    if (!checking) {
      const count = countCitations(sub.text);
      setNotice(
        count > 0 ? { text: ANSWERS_COPY, check: { count, text: sub.text } } : { text: ANSWERS_COPY, offerSample: true },
      );
      return;
    }
    const found = sourceFor(sub);
    if ("reason" in found) {
      setNotice({ text: found.reason });
      return;
    }
    void runCheck(found.source);
  }

  function onProblemAction(action: RunProblem["action"]) {
    if (action === "reconnect") {
      stream.retry();
      return;
    }
    const source = run ? recallSource(run.runId) : null;
    if (source) void runCheck(source);
  }

  function openCitation(id: string) {
    setPanel({ kind: "live" });
    setFocus({ id, nonce: Date.now() });
  }

  const pill = (
    <PromptPill
      key={chatKey}
      persona={persona}
      docked={hasRun}
      model={model}
      onModelChange={setModel}
      onSubmit={onSubmit}
      busy={starting}
    />
  );

  const noticeArea = (
    <div aria-live="polite" className="min-h-10">
      {starting ? (
        <p className="text-center text-sm">
          <span className="thinking-shimmer">Starting the check…</span>
        </p>
      ) : notice ? (
        <div className="flex max-w-[560px] flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center text-sm text-muted">
          <p>{notice.text}</p>
          {notice.check ? (
            <NoticeButton primary onClick={() => void runCheck({ kind: "text", text: notice.check!.text, name: PASTED_NAME })}>
              Check {notice.check.count} {notice.check.count === 1 ? "citation" : "citations"}
            </NoticeButton>
          ) : null}
          {notice.retry ? (
            <NoticeButton onClick={() => void runCheck(notice.retry!)}>
              <RotateCcw aria-hidden className="size-4" />
              Retry
            </NoticeButton>
          ) : null}
          {notice.offerSample ? (
            <NoticeButton onClick={watchSample}>
              <PlayCircle aria-hidden className="size-4" />
              Watch a sample check
            </NoticeButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden">
      <LeftRail
        collapsed={rail === "collapsed"}
        onToggle={() => setRail(rail === "collapsed" ? "open" : "collapsed")}
        mobileOpen={mobileRail}
        onMobileClose={() => setMobileRail(false)}
        onNewChat={newChat}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar
          trail={run ? ["Home", run.name] : ["Home"]}
          mode={mode}
          onModeChange={setMode}
          panelOpen={panel !== null}
          onTogglePanel={() => setPanel((p) => (p ? null : run ? { kind: "live" } : { kind: "empty" }))}
          onOpenMenu={() => setMobileRail(true)}
        />
        {run ? (
          <>
            <section className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
              <div className="flex w-full max-w-[720px] flex-col gap-4 py-6">
                <DocumentCard
                  name={run.name}
                  size={run.size}
                  pasted={run.pasted}
                  view={view}
                  phase={phase}
                  onOpen={() => setPanel({ kind: "live" })}
                />
                <RunSummary
                  view={view}
                  checkedAt={checkedAt(stream.events)}
                  incomplete={incomplete}
                  problem={problem}
                  onOpenCitation={openCitation}
                  onProblemAction={onProblemAction}
                  retryUnavailable={retryUnavailable}
                />
              </div>
            </section>
            <div className="flex flex-col items-center gap-2 px-4 pt-2 pb-4 md:px-6">
              {pill}
              {noticeArea}
            </div>
          </>
        ) : (
          <section className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
            <div className="flex w-full flex-1 flex-col items-center justify-center gap-8 pb-[12vh]">
              <div className="flex flex-col items-center gap-2 text-center">
                <Greeting />
                <p className="text-muted">
                  {mode === "learn"
                    ? "Ask about a case. I'll coach you to the answer and check every source."
                    : "Ask, draft or paste a brief. Every citation gets checked."}
                </p>
              </div>
              {pill}
              {noticeArea}
            </div>
          </section>
        )}
      </main>

      <LivePanel
        open={panel !== null}
        title={panel?.kind === "sample" ? "Sample check" : panel?.kind === "live" && run ? run.name : "Verification"}
        onClose={() => setPanel(null)}
        width={Number(panelWidth) || 0}
        onWidthChange={(px) => setPanelWidth(String(px))}
      >
        {panel?.kind === "sample" ? (
          <RunPanel key={panel.key} events={sample} source="sample" onRestart={watchSample} />
        ) : panel?.kind === "live" && run ? (
          <RunPanel
            key={run.runId}
            events={stream.events}
            source="live"
            live={live}
            focus={focus}
            onProblemAction={onProblemAction}
            retryUnavailable={retryUnavailable}
          />
        ) : (
          <div className="flex h-full flex-col items-start gap-3 px-5 pt-2">
            <p className="max-w-[34ch] text-[15px]">Each citation&apos;s checks show up here, step by step, while Spector works.</p>
            <p className="max-w-[40ch] text-sm text-muted">
              You can scrub back through any run, and every finished run keeps its record.
            </p>
            <button
              type="button"
              onClick={watchSample}
              className="mt-2 inline-flex h-11 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg"
            >
              <PlayCircle aria-hidden className="size-4" />
              Watch a sample check
            </button>
          </div>
        )}
      </LivePanel>
    </div>
  );
}

function NoticeButton({
  primary = false,
  onClick,
  children,
}: {
  primary?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "touch-target inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        primary ? "bg-accent text-accent-fg" : "text-accent hover:bg-surface-2",
      )}
    >
      {children}
    </button>
  );
}
