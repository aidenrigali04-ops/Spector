"use client";

import { LOCK_POLL_MS, renewDue, type DocJSON } from "@spector/core/docs";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserBus, leaseTabs } from "./lease-tabs";

/*
 * One editor at a time: the editor's side of a document's lease (server/docs/locks.ts, through
 * /api/docs/[id]/lock). It asks for the lease on open, renews it every 20 seconds while it holds it, and
 * polls every 10: a reader for a free lease (which keeps their request to edit fresh), the holder for someone
 * asking to edit. Until the first answer the editor reads; with none after 3 seconds, or a failed one, it edits as
 * before and keeps asking. Taking the lease after reading, it shows the document as it is now before it turns
 * editable, so it never edits an older revision. When the editor leaves (another page, the tab closing, with
 * keepalive) or can't be edited anyway (the trash, saving stopped), it lets the lease go and withdraws a request
 * to edit, unless another tab of this browser has the document open to edit (lease-tabs.ts): the lease is the
 * person's, and that tab is still using it. If the database has no lease yet (a deploy waiting for its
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
  /** No answer within FIRST_ANSWER_MS, or it failed (offline, the server): the editor edits as before, and asks again. */
  | { kind: "unanswered" }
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

/** The answer when this person was made a viewer or commenter since it opened: the lease isn't theirs to take. */
const READ_ONLY = "read_only";

type Op =
  | { op: "acquire"; text?: boolean; after?: number }
  | { op: "renew" }
  | { op: "check" }
  | { op: "ask" }
  | { op: "answer"; request: string; handOver: boolean };

const NONE: DocLock = { kind: "none" };
const UNANSWERED: DocLock = { kind: "unanswered" };

/** How long the editor reads while it waits for the lease's first answer, before it edits as before. */
export const FIRST_ANSWER_MS = 3_000;

/** Leaving with this, the editor lets go: the lease it holds, or the request to edit it made. */
const lettingGo = (lock: DocLock) => lock.kind === "held" || (lock.kind === "other" && lock.asking);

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
  revision,
  onText,
  onReadOnly,
}: {
  docId: string;
  /** False while the document can't be edited anyway (in the trash, saving stopped): the lease is let go. */
  active: boolean;
  /** The revision the editor shows now. */
  revision: () => number;
  /**
   * The document as it is now, when the editor takes the lease and it's newer than what the editor shows (after
   * reading, or a page kept for Back): shown before editing.
   */
  onText: (text: { revision: number; content: DocJSON }) => void;
  /** This person can't edit the document any more: the lease asks nothing more until `active` says so again. */
  onReadOnly: () => void;
}) {
  const [lock, setLock] = useState<DocLock>(NONE);
  const now = useRef<DocLock>(lock);
  const lastRenewed = useRef(0);
  const showText = useRef(onText);
  const shownRevision = useRef(revision);
  const sayReadOnly = useRef(onReadOnly);
  useEffect(() => {
    showText.current = onText;
    shownRevision.current = revision;
    sayReadOnly.current = onReadOnly;
  });
  // The effect run the answers are for: an answer that comes back after the editor went is let go.
  const run = useRef(0);

  const apply = useCallback((answer: Answer | typeof READ_ONLY) => {
    if (answer === READ_ONLY) {
      sayReadOnly.current();
      return;
    }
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
    async (op: Op): Promise<Answer | typeof READ_ONLY | null> => {
      try {
        const res = await fetch(leaseUrl(docId), {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(op),
        });
        if (res.status === 403) {
          const refused = (await res.json()) as { error?: unknown };
          return refused.error === READ_ONLY ? READ_ONLY : null;
        }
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
    const tabs = leaseTabs(docId, browserBus());
    tabs.here();
    const tick = async () => {
      const at = now.current;
      if (at.kind === "off") return;
      tabs.here();
      const op: Op =
        at.kind === "held"
          ? renewDue(lastRenewed.current, Date.now())
            ? { op: "renew" }
            : { op: "check" }
          : { op: "acquire", text: true, after: shownRevision.current() };
      const answer = await send(op);
      if (run.current !== mine) return;
      if (answer === READ_ONLY) {
        apply(answer);
        return;
      }
      if (answer) {
        if (op.op === "renew" && answer.kind === "held") lastRenewed.current = Date.now();
        apply(answer);
      } else if (now.current.kind === "none") {
        // No first answer (offline, the server): edit as before, and keep asking.
        now.current = UNANSWERED;
        setLock(UNANSWERED);
      }
      if (now.current.kind !== "off") timer = setTimeout(() => void tick(), LOCK_POLL_MS);
    };
    void tick();
    // A slow first answer: the editor reads only so long.
    const waited = setTimeout(() => {
      if (run.current !== mine || now.current.kind !== "none") return;
      now.current = UNANSWERED;
      setLock(UNANSWERED);
    }, FIRST_ANSWER_MS);
    // This tab stops editing the document. The lease, or the request to edit, goes with it only when no other tab
    // of this browser has the document open to edit.
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      tabs.gone();
      if (lettingGo(now.current) && !tabs.othersHere()) release(docId);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      // Back from the back-forward cache: here again, and the next poll takes the lease back if it's free.
      if (!event.persisted) return;
      left = false;
      tabs.here();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      run.current += 1;
      clearTimeout(timer);
      clearTimeout(waited);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", onPageShow);
      // Leaving the document (another page, or it can't be edited now): someone else may edit.
      leave();
      tabs.close();
      now.current = NONE;
      setLock(NONE);
    };
  }, [docId, active, send, apply]);

  /** Ask to edit: the holder is asked to hand over. */
  const askToEdit = useCallback(async () => {
    const mine = run.current;
    const answer = await send({ op: "ask" });
    if (answer && run.current === mine) apply(answer);
    return answer !== null && answer !== READ_ONLY;
  }, [send, apply]);

  /**
   * The holder's answer to a request: Hand over (the lease is theirs from now) or Keep editing. Resolves to the
   * lease as it is after, or null when the answer didn't come. Still held after Hand over: the one asking wasn't
   * there any more (they'd left, or can't see the document now), so nothing was handed over.
   */
  const answerAsk = useCallback(
    async (request: string, handOver: boolean): Promise<Answer["kind"] | null> => {
      const mine = run.current;
      const answer = await send({ op: "answer", request, handOver });
      if (answer && run.current === mine) apply(answer);
      return answer === READ_ONLY ? null : (answer?.kind ?? null);
    },
    [send, apply],
  );

  const shown = active ? lock : NONE;
  return {
    lock: shown,
    /** Waiting for the lease's first answer: the editor reads meanwhile. */
    deciding: active && shown.kind === "none",
    askToEdit,
    answerAsk,
  };
}
