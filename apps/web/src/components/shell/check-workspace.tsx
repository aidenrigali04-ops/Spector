"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Composer } from "@/components/composer/composer";
import type { CheckInput } from "@/lib/check-session";
import { runStatusText } from "@/lib/run-ui";
import { useCheckSession } from "@/lib/use-check-session";
import { MODE_LABELS, NOT_A_CITATOR } from "@spector/core";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { AppFrame } from "./app-frame";
import { ChatColumn } from "./chat-column";
import { FirstRunIntro } from "./first-run";
import { usePreviewState } from "./preview-state";
import { RunSteps } from "./run-steps";
import { WIDE_QUERY } from "./use-layout";

/**
 * The new chat-first experience at /internal/new: the frame, the run state, the composer and a plain run
 * card. U5 swaps the conversation and fills the preview's Document and Sources tabs.
 */
export function CheckWorkspace() {
  const session = useCheckSession();
  const preview = usePreviewState();
  const [composerKey, setComposerKey] = useState(0);
  const { run } = session;

  async function start(input: CheckInput) {
    const started = await session.start(input);
    // Beside the chat on a wide screen; never as a sheet the person didn't ask for.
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
      title={session.ready ? (run?.name ?? "New check") : ""}
      announcement={session.announcement}
      sidebar={{ recent: session.recent, activeId: run?.id ?? null, onNewCheck: newCheck, onOpenRecent: session.open, ready: session.ready }}
      previewContent={{
        steps: run ? <RunSteps events={session.events} view={session.view} live={session.live} /> : undefined,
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
          <Card>
            <CardBody className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate text-body font-medium tracking-headline">{run.name}</h2>
                <Badge variant="outline">{MODE_LABELS[session.view.mode ?? run.mode]}</Badge>
                <span className="text-caption text-muted-foreground">{run.size}</span>
              </div>
              <p className="text-small">{session.incomplete ? "Not finished" : runStatusText(session.view, "live", session.live)}</p>
              {session.summary ? (
                <div className="flex flex-col gap-1">
                  <p className="text-small">{session.summary}</p>
                  <p className="text-caption text-muted-foreground">{NOT_A_CITATOR}</p>
                </div>
              ) : null}
              {session.problem ? (
                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <p className="text-small font-medium">{session.problem.title}</p>
                  <p className="text-small text-muted-foreground">{session.problem.detail}</p>
                  {session.retryUnavailable ? <p className="text-small text-muted-foreground">{session.retryUnavailable}</p> : null}
                  {retryButton ? <div>{retryButton}</div> : null}
                </div>
              ) : null}
              <div>
                <Button variant="link" size="sm" className="px-0" onClick={() => preview.show("steps", { user: true })}>
                  See the steps
                </Button>
              </div>
            </CardBody>
          </Card>
        ) : null}
      </ChatColumn>
    </AppFrame>
  );
}
