"use client";

import { groupByDay, MEETING_VIEW, MEETING_VIEWS, type MeetingView } from "@spector/core/meetings";
import { longDay, timeRange } from "@spector/core";
import { NotebookPen, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ProductLogo } from "@/components/brand/logos";
import { Badge, buttonClass, EmptyState, Tabs } from "@/components/ui";
import type { MeetingCounts, MeetingRow } from "@/server/meetings/queries";

/**
 * The Meetings home, modeled on Granola's: one list of meetings by day, in three views. Upcoming runs soonest
 * first; Needs review holds meetings whose time has passed and that nobody has marked completed yet; Completed
 * holds the done ones. The view is in the address, so Back and a shared link land on it.
 */
export function MeetingsHome({ view, counts, meetings, timeZone }: { view: MeetingView; counts: MeetingCounts; meetings: MeetingRow[]; timeZone: string }) {
  const router = useRouter();
  const groups = groupByDay(meetings, timeZone);
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] px-4 pt-4 pb-12 md:px-8">
        <header className="flex items-center gap-3.5">
          <ProductLogo product="meetings" size={32} />
          <h1 className="min-w-0 flex-1 text-xl font-semibold text-ink">Meetings</h1>
          <Link href="/meetings/new" className={buttonClass("primary", "sm")}>
            <Plus aria-hidden className="size-4" />
            New meeting
          </Link>
        </header>
        <Tabs<MeetingView>
          className="mt-5"
          aria-label="Meeting lists"
          value={view}
          onValueChange={(v) => router.push(v === "upcoming" ? "/meetings" : `/meetings?view=${v}`)}
          tabs={MEETING_VIEWS.map((v) => ({ value: v, label: MEETING_VIEW[v].label, count: counts[v] }))}
        />
        {groups.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-line-ink">
            <EmptyState art={<ProductLogo product="meetings" size={40} />} title={MEETING_VIEW[view].empty}>
              {view === "upcoming" ? "Start a meeting to take notes and file them to a client or matter." : null}
            </EmptyState>
          </div>
        ) : (
          <div className="mt-2">
            {groups.map((g) => (
              <section key={g.date} aria-labelledby={`day-${g.date}`} className="mt-4">
                <h2 id={`day-${g.date}`} className="px-2 text-xs font-medium text-muted">
                  {longDay(g.date)}
                </h2>
                <ul className="mt-1">
                  {g.meetings.map((m) => (
                    <li key={m.id}>
                      <MeetingLine meeting={m} timeZone={timeZone} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MeetingLine({ meeting: m, timeZone }: { meeting: MeetingRow; timeZone: string }) {
  const filed = [m.client?.name, m.matter?.name].filter(Boolean).join(" · ");
  return (
    <Link
      href={`/meetings/${m.id}`}
      className="flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-surface-strong/60 focus-visible:bg-surface-strong/60"
    >
      <span className="w-36 shrink-0 text-sm text-muted tabular-nums">{timeRange(m.startsAt, m.endsAt, timeZone)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{m.title}</span>
        <span className="block truncate text-xs text-muted">{filed || "Not filed to a client"}</span>
      </span>
      {m.state === "canceled" ? <Badge tone="neutral">Canceled</Badge> : null}
      {m.notes > 0 ? (
        <span className="inline-flex items-center gap-1 text-xs text-muted" aria-label={`${m.notes} ${m.notes === 1 ? "note" : "notes"}`}>
          <NotebookPen aria-hidden className="size-3.5" />
          {m.notes}
        </span>
      ) : null}
    </Link>
  );
}
