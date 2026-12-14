"use client";

import { LOCK_POLL_MS, renewDue, type DocJSON } from "@spector/core/docs";
import { useCallback, useEffect, useRef, useState } from "react";

/*
 * One editor at a time: the editor's side of a document's lease (server/docs/locks.ts, through
 * /api/docs/[id]/lock). It asks for the lease on open, renews it every 20 seconds while it holds it, and
 * polls every 10: a reader for a free lease, the holder for someone asking to edit. Taking the lease after
 * reading, it shows the document as it is now before it turns editable, so it never edits an older revision.
 * It lets the lease go when the editor leaves (another page, the tab closing, with keepalive) or can't be
 * edited anyway (the trash, saving stopped). If the database has no lease yet (a deploy waiting for its
 * migration), it says so once and the editor edits as it did before.
 */

/** Someone asking the holder to hand over. */
export interface EditAsk {
  id: string;
  name: string | null;
}

/** The lease, as the editor shows it. */
export type DocLock =
  /** Not answered yet, or not kept (the document can't be edited for another reason): no say in editing. */
  | { kind: "none" }
  /** The database has no lease yet: the editor edits as it did before. */
  | { kind: "off" }
  /** This person holds it; `asks`, oldest first, are who asks to edit. */
  | { kind: "held"; asks: EditAsk[] }
  /** Someone else holds it. `asking`: this person asked them; `declined`: they kept editing. */
  | { kind: "other"; holder: string | null; asking: boolean; declined: boolean };

type Answer =
  | { kind: "off" }
  | { kind: "held"; asks: EditAsk[]; text?: { revision: number; content: DocJSON } }
  | { kind: "other"; holder: string | null; since: string | null; asking: boolean };

type Op =
  | { op: "acquire"; text?: boolean }
  | { op: "renew" }
  | { op: "check" }
  | { op: "ask" }
  | { op: "answer"; request: string; handOver: boolean };

const NONE: DocLock = { kind: "none" };

/** Said once a page: the deploy window, while the database waits for the lease's migration. */
let saidOff = false;

const leaseUrl = (docId: string) => `/api/docs/${docId}/lock`;

/** Lets the lease go; with keepalive, it outlives a closing tab. */
function release(docId: string) {
  void fetch(leaseUrl(docId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op: "release" }),
    keepalive: true,
  }).catch(() => undefined);
}

export function useDocLock({
  docId,
  active,
  onText,
}: {
  docId: string;
  /** False while the document can't be edited anyway (in the trash, saving stopped): the lease is let go. */
  active: boolean;
  /** The document as it is now, when the editor takes the lease after reading it: shown before editing. */
  onText: (text: { revision: number; content: DocJSON }) => void;
}) {
  const [lock, setLock] = useState<DocLock>(NONE);
  const now = useRef<DocLock>(lock);
  const lastRenewed = useRef(0);
  const showText = useRef(onText);
  useEffect(() => {
    showText.current = onText;
  });
  // The effect run the answers are for: an answer that comes back after the editor went is let go.
  const run = useRef(0);

  const apply = useCallback((answer: Answer) => {
    const before = now.current;
    let next: DocLock;
    if (answer.kind === "off") {
      if (!saidOff) {
        saidOff = true;
        console.info("[spector] The database has no document leases yet: editing without one.");
      }
      next = { kind: "off" };
    } else if (answer.kind === "held") {
      // The newest text first, then editable.
      if (answer.text) showText.current(answer.text);
      if (before.kind !== "held") lastRenewed.current = Date.now();
      next = { kind: "held", asks: answer.asks };
    } else {
      const wasAsking = before.kind === "other" && before.asking;
      next = {
        kind: "other",
        holder: answer.holder,
        asking: answer.asking,
        declined: !answer.asking && before.kind === "other" && (wasAsking || before.declined),
      };
    }
    now.current = next;
    setLock(next);
  }, []);

  /** One request about the lease; its answer, or null when it didn't come (offline, signed out, the server). */
  const send = useCallback(
    async (op: Op): Promise<Answer | null> => {
      try {
        const res = await fetch(leaseUrl(docId), {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(op),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { lock?: Answer };
        return data.lock ?? null;
      } catch {
        return null;
      }
    },
    [docId],
  );

  useEffect(() => {
    const mine = ++run.current;
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const at = now.current;
      if (at.kind === "off") return;
      const op: Op =
        at.kind === "held"
          ? renewDue(lastRenewed.current, Date.now())
            ? { op: "renew" }
            : { op: "check" }
          : { op: "acquire", text: at.kind === "other" };
      const answer = await send(op);
      if (run.current !== mine) return;
      if (answer) {
        if (op.op === "renew" && answer.kind === "held") lastRenewed.current = Date.now();
        apply(answer);
      }
      if (now.current.kind !== "off") timer = setTimeout(() => void tick(), LOCK_POLL_MS);
    };
    void tick();
    const onPageHide = () => {
      if (now.current.kind === "held") release(docId);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      run.current += 1;
      clearTimeout(timer);
      window.removeEventListener("pagehide", onPageHide);
      // Leaving the document (another page, or it can't be edited now): someone else may edit.
      if (now.current.kind === "held") release(docId);
      now.current = NONE;
      setLock(NONE);
    };
  }, [docId, active, send, apply]);

  /** Ask to edit: the holder is asked to hand over. */
  const askToEdit = useCallback(async () => {
    const mine = run.current;
    const answer = await send({ op: "ask" });
    if (answer && run.current === mine) apply(answer);
    return answer !== null;
  }, [send, apply]);

  /** The holder's answer to a request: Hand over (the lease is theirs from now) or Keep editing. */
  const answerAsk = useCallback(
    async (request: string, handOver: boolean) => {
      const mine = run.current;
      const answer = await send({ op: "answer", request, handOver });
      if (answer && run.current === mine) apply(answer);
      return answer !== null;
    },
    [send, apply],
  );

  return { lock: active ? lock : NONE, askToEdit, answerAsk };
}
