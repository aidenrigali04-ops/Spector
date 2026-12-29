"use client";

import { dividerLabel, messageTime, textOf, threadIn, type MessageRow } from "@spector/core/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import { placesOf, saveDraft, unscheduleMessage } from "@/server/messages/actions";
import type { Outgoing } from "@/server/messages/panels";
import { holdDraft } from "./drafts";
import { useLeft, useLeftAt } from "./left";
import { useOutbox } from "./outbox";

type View = "drafts" | "scheduled" | "sent";
const EMPTY: Record<View, string> = {
  drafts: "No drafts. What you type and don’t send is kept here.",
  scheduled: "Nothing is scheduled. Choose a time from the arrow beside Send.",
  sent: "You haven’t sent a message yet.",
};
const CLOSED = "A conversation no longer open to you";

/** Something on one of the lists. `unsent`: a message this browser keeps, which the server doesn't have yet. */
interface Listed extends Outgoing {
  unsent?: MessageRow;
}

/** What conversations are called, by id: null for one that isn't open to them anymore, and nothing until that's known. */
function usePlaces(ids: string[]): ReadonlyMap<string, string | null> {
  const [names, setNames] = useState<ReadonlyMap<string, string | null>>(new Map());
  const asked = [...new Set(ids)].sort().join();
  useEffect(() => {
    if (!asked) return;
    let here = true;
    const list = asked.split(",");
    void placesOf(list).then(
      (r) => here && r.ok && setNames(new Map(list.map((id) => [id, r.data[id] ?? null]))),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [asked]);
  return names;
}

/** Drafts & sent: what you haven't sent, or couldn't, what waits for its time, and what you sent. */
export function DraftsScreen({ me, timeZone, now, ...lists }: Record<View, Outgoing[]> & { me: string; timeZone: string; now: string }) {
  const router = useRouter();
  const [view, setView] = useLeft<View>("drafts", "drafts");
  const [error, setError] = useState<string | null>(null);
  const { ref: list, onScroll } = useLeftAt<HTMLUListElement>();
  const { unsent, outbox } = useOutbox(me);
  const names = usePlaces(unsent.map((u) => u.row.channelId));
  const clock = new Date(now);
  const waiting = unsent.toReversed().map(({ row, error }): Listed => {
    const where = names.get(row.channelId);
    const threadId = row.alsoInChannel ? null : (row.threadParentId ?? null);
    return { id: row.clientMsgId!, channelId: where ? row.channelId : null, threadId, where: where === null ? CLOSED : (where ?? ""), text: textOf(row), at: row.createdAt, failure: error ?? null, unsent: row };
  });
  const shown: Record<View, Listed[]> = { ...lists, drafts: [...waiting, ...lists.drafts] };
  const drop = async (o: Listed) => {
    setError(null);
    // Its button goes with it.
    list.current?.focus({ preventScroll: true });
    if (o.unsent) return outbox.drop(o.id);
    try {
      if (view === "drafts" && o.channelId) {
        const nothing = { text: "", mentions: [] };
        await saveDraft(o.channelId, nothing, o.threadId);
        holdDraft(o.threadId ?? o.channelId, nothing);
      } else {
        const r = await unscheduleMessage(o.id);
        if (!r.ok) setError(r.error);
      }
      router.refresh();
    } catch {
      setError("You’re offline. Nothing changed.");
    }
  };
  const retry = (row: MessageRow) => {
    list.current?.focus({ preventScroll: true });
    void outbox.post({ ...row, createdAt: new Date().toISOString(), pending: "sending" });
  };
  const what = (o: Listed) => (o.unsent ? "message" : view === "drafts" ? "draft" : "message");
  return (
    <Tabs<View>
      aria-label="Drafts & sent views"
      value={view}
      onValueChange={setView}
      className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-5"
      tabs={[
        { value: "drafts", label: "Drafts", count: shown.drafts.length },
        { value: "scheduled", label: "Scheduled", count: lists.scheduled.length },
        { value: "sent", label: "Sent" },
      ]}
    >
      <TabPanel value={view} className="flex min-h-0 flex-1 flex-col">
        {error ? (
          <p role="alert" className="px-5 pt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {shown[view].length === 0 ? <p className="px-5 py-6 text-sm text-muted">{EMPTY[view]}</p> : null}
        <ul ref={list} onScroll={onScroll} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none">
          {shown[view].map((o) => (
            <li key={o.id} className="flex items-center gap-3 border-b border-line px-5 py-3 hover:bg-surface">
              {o.channelId ? (
                <Link
                  href={`/messages/${o.channelId}${view === "sent" ? `?m=${o.id}` : o.threadId ? `?thread=${o.threadId}` : ""}`}
                  className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <What of={o} />
                </Link>
              ) : (
                <div className="min-w-0 flex-1">
                  <What of={o} />
                </div>
              )}
              <span className="shrink-0 text-xs text-muted">
                {dividerLabel(o.at, clock, timeZone)} at {messageTime(o.at, timeZone)}
              </span>
              {view === "sent" ? null : (
                <span className="flex shrink-0 gap-2">
                  {o.unsent && o.failure ? (
                    <Button size="sm" aria-label={`Retry message to ${placeOf(o)}`} onClick={() => retry(o.unsent!)}>
                      Retry
                    </Button>
                  ) : null}
                  <Button size="sm" aria-label={`${view === "drafts" ? "Delete" : "Cancel"} ${what(o)} to ${placeOf(o)}`} onClick={() => void drop(o)}>
                    {view === "drafts" ? "Delete" : "Cancel"}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </TabPanel>
    </Tabs>
  );
}

/** Where it goes, or went: the conversation, or a thread in it. */
const placeOf = (o: Outgoing) => (o.threadId && o.channelId ? threadIn(o.where) : o.where);

function What({ of: o }: { of: Listed }) {
  return (
    <>
      <span className="block truncate text-sm font-semibold text-ink">{placeOf(o) || "\u00a0"}</span>
      {/* One that can't be opened is read here, and copied. */}
      <span className={cn("block text-sm text-ink-2", o.where === CLOSED ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "truncate")}>{o.text || "A file"}</span>
      {o.failure ? <span className="block text-xs text-danger">Not sent: {o.failure}</span> : o.unsent ? <span className="block text-xs text-muted">Waiting to send</span> : null}
    </>
  );
}
