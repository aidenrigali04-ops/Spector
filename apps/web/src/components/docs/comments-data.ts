"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentOp, ThreadView } from "@/server/docs/comments";

/*
 * A document's comments in the editor: read when it opens, again every 15 seconds while the page is in view (and
 * at once when it comes back into view), so what others write arrives; and each change sent to the comments
 * route (/api/docs/[id]/comments), whose answer is the threads as the database kept them. A change that fails
 * says so and changes nothing here.
 */

export type { ThreadView, CommentView, CommentReactionView } from "@/server/docs/comments";

/** How often an open document reads its comments again. */
export const COMMENTS_POLL_MS = 15_000;

export type CommentsFailure =
  "missing" | "removed" | "locked" | "too_many" | "invalid" | "off" | "failed";

/** What a change that failed says. */
export const COMMENT_MESSAGES: Record<CommentsFailure, string> = {
  missing: "That comment isn't there any more",
  removed: "This document is in the trash",
  locked: "Someone else is editing this document",
  too_many: "This thread has all the replies it can take",
  invalid: "Couldn't save that comment",
  off: "Comments aren't available yet",
  failed: "Couldn't save that comment. Try again.",
};

const FAILURE: Record<string, CommentsFailure> = {
  not_found: "missing",
  removed: "removed",
  locked: "locked",
  too_many: "too_many",
  bad_request: "invalid",
  too_large: "invalid",
  unsupported: "invalid",
  forbidden: "failed",
  off: "off",
};

type Answer = { threads: ThreadView[]; made?: string } | { error: CommentsFailure };

async function ask(docId: string, op?: CommentOp, keepalive = false): Promise<Answer> {
  try {
    const res = await fetch(`/api/docs/${docId}/comments`, {
      method: op ? "POST" : "GET",
      headers: op ? { "content-type": "application/json" } : undefined,
      body: op ? JSON.stringify(op) : undefined,
      cache: "no-store",
      keepalive,
    });
    const body = (await res.json()) as { threads?: ThreadView[]; made?: string; error?: string };
    if (res.ok && body.threads) return { threads: body.threads, made: body.made };
    return { error: FAILURE[body.error ?? ""] ?? "failed" };
  } catch {
    return { error: "failed" };
  }
}

export interface DocComments {
  threads: readonly ThreadView[];
  /** False until the first read answers. */
  loaded: boolean;
  /** Sends a change; the id of what it made, true for done, or false (it said why). */
  send: (op: CommentOp) => Promise<string | boolean>;
  /** Reads them again now. */
  refresh: () => void;
}

const NONE: readonly ThreadView[] = [];

export function useDocComments(docId: string, notify: (message: string) => void): DocComments {
  const [threads, setThreads] = useState<readonly ThreadView[]>(NONE);
  const [loaded, setLoaded] = useState(false);
  // A read that started before a change answers after it: the change's answer is newer, so it wins.
  const changes = useRef(0);

  const refresh = useCallback(() => {
    const at = changes.current;
    void ask(docId).then((answer) => {
      if ("threads" in answer && changes.current === at) {
        setThreads(answer.threads);
        setLoaded(true);
      }
    });
  }, [docId]);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      timer = setInterval(refresh, COMMENTS_POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return clearInterval(timer);
      refresh();
      start();
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const send = useCallback(
    async (op: CommentOp) => {
      changes.current += 1;
      const answer = await ask(docId, op);
      if ("error" in answer) {
        // Anchors are written back quietly: the next save tries again.
        if (op.op !== "reanchor") notify(COMMENT_MESSAGES[answer.error]);
        return false;
      }
      setThreads(answer.threads);
      setLoaded(true);
      return answer.made ?? true;
    },
    [docId, notify],
  );

  return { threads, loaded, send, refresh };
}
