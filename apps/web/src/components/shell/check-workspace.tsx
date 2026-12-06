"use client";

import { AnswerCard } from "@/components/results/answer-card";
import { DocumentView } from "@/components/results/document-view";
import { sentLine } from "@/components/results/results";
import { SentLine } from "@/components/results/sent-line";
import { SourceView } from "@/components/results/source-view";
import { Button } from "@/components/ui/button";
import { Composer } from "@/components/composer/composer";
import type { CheckRecord } from "@/lib/check-record";
import type { CheckInput } from "@/lib/check-session";
import { runStatusText } from "@/lib/run-ui";
import { useCheckSession } from "@/lib/use-check-session";
import { MODE_LABELS } from "@spector/core";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro } from "./first-run";
import type { NavFeatures } from "./nav";
import { usePreviewState } from "./preview-state";
import { RunSteps } from "./run-steps";
import { WIDE_QUERY } from "./use-layout";

/**
 * The chat-first experience, on `/` (runId null) and at `/checks/<id>`: the frame, the run state, the
 * composer, and the conversation (what was sent, then the answer card), with the preview's Document,
 * Sources and Steps tabs. A start moves the address to `/checks/<id>` without a remount.
 */
export function CheckWorkspace({ runId = null, initial, nav }: { runId?: string | null; initial?: CheckRecord; nav?: NavFeatures } = {}) {
  const session = useCheckSession({ runId, initial });
  const { run } = session;
  // The selected citation belongs to the run on screen: a start, New check or a Recent run clears it.
  const preview = usePreviewState("document", run?.id ?? null);
  const [composerKey, setComposerKey] = useState(0);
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
    session.reset();
    setComposerKey((k) => k + 1);
    if (window.matchMedia?.(WIDE_QUERY).matches) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>("#content textarea")?.focus());
    }
  }

  const retryButton = session.canRetry ? (
    <Button variant="outline" size="sm" onClick={session.retry}>
      <RotateCcw aria-hidden />
      Retry
    </Button>
  ) : null;

  const notice = session.starting ? (
    <p className="text-muted-foreground">Starting the check…</p>
  ) : session.notice ? (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p>{session.notice.message}</p>
      {retryButton}
    </div>
  ) : null;

  return (
    <AppFrame
      preview={preview}
      nav={nav}
      title={session.ready ? (run?.name ?? "New check") : ""}
      announcement={session.announcement}
      recentKey={run ? `${run.id}:${settled ? "settled" : "running"}` : ""}
      sidebar={{ onNewCheck: newCheck, ready: session.ready }}
      previewContent={{
        steps: run ? <RunSteps events={session.events} view={session.view} live={session.live} /> : undefined,
        document: run ? <DocumentView text={session.documentText} pasted={run.pasted} view={session.view} settled={settled} live={live} /> : undefined,
        sources: run ? <SourceView view={session.view} settled={settled} live={live} /> : undefined,
      }}
    >
      <ChatColumn
        pending={!session.ready}
        empty={run === null}
        intro={<FirstRunIntro />}
        composer={
          <Composer
            key={composerKey}
            onStart={start}
            starting={session.starting}
            running={session.phase === "checking" || session.phase === "reconnecting"}
            // No cancel endpoint: the check finishes on the server; this session stops showing it.
            onStop={session.reset}
            firstRun={run === null}
          />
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
              statusText={runStatusText(session.view, "live", session.live)}
              problem={
                session.problem ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-small font-medium">{session.problem.title}</p>
                    <p className="text-small text-muted-foreground">{session.problem.detail}</p>
                    {session.retryUnavailable ? <p className="text-small text-muted-foreground">{session.retryUnavailable}</p> : null}
                    {retryButton ? <div>{retryButton}</div> : null}
                  </div>
                ) : null
              }
            />
          </>
        ) : null}
      </ChatColumn>
    </AppFrame>
  );
}
