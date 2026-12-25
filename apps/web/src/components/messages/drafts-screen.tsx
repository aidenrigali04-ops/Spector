"use client";

import { dividerLabel, messageTime } from "@spector/core/messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Tabs } from "@/components/ui";
import { saveDraft, unscheduleMessage } from "@/server/messages/actions";
import type { Outgoing } from "@/server/messages/panels";
import { holdDraft } from "./drafts";

type View = "drafts" | "scheduled" | "sent";
const EMPTY: Record<View, string> = {
  drafts: "No drafts. What you type and don’t send is kept here.",
  scheduled: "Nothing is scheduled. Choose a time from the arrow beside Send.",
  sent: "You haven’t sent a message yet.",
};

/** Drafts & sent: what you haven't sent, what waits for its time, and what you sent. */
export function DraftsScreen({ timeZone, now, ...lists }: Record<View, Outgoing[]> & { timeZone: string; now: string }) {
  const router = useRouter();
  const [view, setView] = useState<View>("drafts");
  const [error, setError] = useState<string | null>(null);
  const clock = new Date(now);
  const drop = async (o: Outgoing) => {
    setError(null);
    try {
      if (view === "drafts" && o.channelId) {
        const nothing = { text: "", mentions: [] };
        await saveDraft(o.channelId, nothing);
        holdDraft(o.channelId, nothing);
      } else {
        const r = await unscheduleMessage(o.id);
        if (!r.ok) setError(r.error);
      }
      router.refresh();
    } catch {
      setError("You’re offline. Nothing changed.");
    }
  };
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-[53px] shrink-0 items-center border-b border-line px-4">
        <h1 className="text-[17px] font-semibold text-ink">Drafts & sent</h1>
      </header>
      <Tabs<View>
        aria-label="Drafts & sent views"
        value={view}
        onValueChange={setView}
        className="shrink-0 px-4"
        tabs={[
          { value: "drafts", label: "Drafts", count: lists.drafts.length },
          { value: "scheduled", label: "Scheduled", count: lists.scheduled.length },
          { value: "sent", label: "Sent" },
        ]}
      />
      {error ? (
        <p role="alert" className="px-4 pt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {lists[view].length === 0 ? <p className="px-4 py-6 text-sm text-muted">{EMPTY[view]}</p> : null}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {lists[view].map((o) => (
          <li key={o.id} className="flex items-center gap-3 border-b border-line px-4 py-3 hover:bg-surface">
            {o.channelId ? (
              <Link
                href={`/messages/${o.channelId}${view === "sent" ? `?m=${o.id}` : ""}`}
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
              <Button size="sm" aria-label={`${view === "drafts" ? "Delete draft" : "Cancel message"} to ${o.where}`} onClick={() => void drop(o)}>
                {view === "drafts" ? "Delete" : "Cancel"}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function What({ of: o }: { of: Outgoing }) {
  return (
    <>
      <span className="block truncate text-sm font-semibold text-ink">{o.where}</span>
      <span className="block truncate text-sm text-ink-2">{o.text || "A file"}</span>
      {o.failure ? <span className="block text-xs text-danger">Not sent: {o.failure}</span> : null}
    </>
  );
}
