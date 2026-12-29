"use client";

import { CONFLICTS_STATUSES, daysInStage, ENGAGEMENT_STATUSES, isStalled, type ConflictsStatus, type EngagementStatus } from "@spector/core";
import { clsx } from "clsx";
import { Briefcase, ListTodo, MessageSquarePlus, NotebookPen, Phone } from "lucide-react";
import Link from "next/link";
import type { MatterSummary } from "@/server/crm/matters";
import type { RecordRef } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Tip, type BadgeTone } from "../ui";
import { DateCell, EmptyCell, TimeCell } from "./cells";
import { NextStep } from "./next-step";
import { ActivityProvider, itemKey, useActivityActions } from "./log-sheets";
import { Block, Empty, more, OpenRecordLink, PreviewLoad } from "./preview-parts";
import { dateOnly, MATTER_STATUS, OPPOSED, PARTY_ROLE, PersonValue, Prop, UpcomingTasks } from "./record-parts";
import { summaryStore } from "./summary-store";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineCard, TimelineSubject } from "./timeline";

/*
 * A matter beside Matters, as HubSpot's deal preview: what it is and whose, where it stands and for
 * how long, who leads it, then what's due, who's on it and the latest activity. Open record goes to
 * the whole record. Read from /api/crm/matters/[id] as the signed-in person; one seen before in this
 * tab shows at once and refreshes each time it opens.
 */

const matters = summaryStore<MatterSummary>((id) => `/api/crm/matters/${encodeURIComponent(id)}`);

type Matter = MatterSummary["matter"];

const CONFLICTS = Object.fromEntries(CONFLICTS_STATUSES.map((s) => [s.value, s.label])) as Record<ConflictsStatus, string>;
const ENGAGEMENT = Object.fromEntries(ENGAGEMENT_STATUSES.map((s) => [s.value, s.label])) as Record<EngagementStatus, string>;
const STATUS_TONE: Record<Matter["status"], BadgeTone> = { intake: "blue", open: "ok", closed: "neutral" };

const linkClass = "truncate rounded-sm text-ink-2 underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-cta-ink hover:decoration-current";

export function MatterPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = matters.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="matter" onRetry={() => matters.retry(id)}>
      {(summary) => <Summary summary={summary} />}
    </PreviewLoad>
  );
}

function Summary({ summary }: { summary: MatterSummary }) {
  const { matter, client } = summary;
  const target: RecordRef = { object: "matter", id: matter.id };
  return (
    <TimelineSubject value={target}>
      <ActivityProvider
        target={target}
        // A call on a matter is with its client, unless the sheet says who else.
        subject={{ name: matter.name, phone: client.phone }}
        choices={summary.choices}
        timeZone={summary.timeZone}
        // The list beside it keeps its rows where they are; the preview reads itself again.
        onChanged={() => matters.reread(matter.id)}
      >
        <TaskProvider members={summary.choices.members} viewerId={summary.choices.viewerId} timeZone={summary.timeZone} onChanged={() => matters.reread(matter.id)}>
          <SummaryBody summary={summary} />
        </TaskProvider>
      </ActivityProvider>
    </TimelineSubject>
  );
}

function SummaryBody({ summary }: { summary: MatterSummary }) {
  const { startChat } = useShell();
  const actions = useActivityActions();
  const tasks = useTaskActions();
  const { matter, client, timeZone } = summary;
  // A task made here is on this matter; it offers no other.
  const taskContext: TaskContext = { target: { object: "matter", id: matter.id }, subject: matter.name, matters: [] };
  const now = new Date(summary.asOf);
  const record = `/matters/${matter.id}`;
  const recent = summary.recent.filter((i) => !actions?.hidden.has(itemKey(i)));

  return (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      <div>
        <header className="flex items-start gap-3">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md bg-cta-soft text-cta-ink">
            <Briefcase className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-semibold break-words text-ink">{matter.name}</h2>
            {/* The number the firm files it under, and whose it is. */}
            <p className="mt-0.5 flex min-w-0 items-baseline gap-1 text-sm text-muted">
              <span className="shrink-0 tabular-nums">{matter.number}</span>
              <span aria-hidden>·</span>
              <Link href={`/clients/${client.id}`} className={linkClass}>
                {client.name}
              </Link>
            </p>
          </div>
          <span className="shrink-0 pt-0.5">
            <Badge tone={STATUS_TONE[matter.status]}>{MATTER_STATUS[matter.status]}</Badge>
          </span>
        </header>
        <div className="mt-4 flex flex-wrap gap-2">
          <OpenRecordLink href={record} />
          <Button size="sm" onClick={(e) => actions?.log("note", e.currentTarget)}>
            <NotebookPen aria-hidden />
            Note
          </Button>
          <Button size="sm" onClick={(e) => actions?.log("call", e.currentTarget)}>
            <Phone aria-hidden />
            Log call
          </Button>
          <Button size="sm" onClick={(e) => tasks?.create(taskContext, e.currentTarget)}>
            <ListTodo aria-hidden />
            Task
          </Button>
          <Button size="sm" onClick={() => startChat("", [{ kind: "matter", id: matter.id, label: matter.name, clientId: client.id }])}>
            <MessageSquarePlus aria-hidden />
            New chat
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <Prop label="Stage" className="col-span-2">
          <StageValue summary={summary} now={now} />
        </Prop>
        <Prop label="Lead attorney">
          <PersonValue name={matter.leadName} empty="Unassigned" />
        </Prop>
        <Prop label="Practice area">{matter.practiceArea ?? <EmptyCell />}</Prop>
        <Prop label="Conflicts">
          {/* A conflict found is marked, as the conflict search marks the other side. */}
          <span className={clsx(matter.conflictsStatus === "conflict" && "font-medium text-warn")}>{CONFLICTS[matter.conflictsStatus]}</span>
        </Prop>
        <Prop label="Engagement">{ENGAGEMENT[matter.engagementStatus]}</Prop>
        <DayProp matter={matter} timeZone={timeZone} />
        <Prop label="Last activity">
          <TimeCell at={matter.lastActivityAt} now={now} timeZone={timeZone} empty="No activity" />
        </Prop>
      </dl>

      {summary.nextStep ? <NextStep matterId={matter.id} viewerId={summary.choices.viewerId} timeZone={timeZone} context={taskContext} /> : null}

      <Block title="Upcoming" count={summary.upcomingCount} more={more(summary.upcomingCount, summary.upcoming.length, "open tasks", record)}>
        <UpcomingTasks tasks={summary.upcoming} now={now} timeZone={timeZone} context={taskContext} empty={<Empty>No open tasks.</Empty>} />
      </Block>

      <Block title="Parties" count={summary.partyCount} more={more(summary.partyCount, summary.parties.length, "parties", record)}>
        {summary.parties.length ? (
          <ul className="flex flex-col">
            {summary.parties.map((p) => (
              <li key={p.id} className="min-w-0 py-1.5">
                {p.recordId ? (
                  <Link
                    href={p.kind === "client" ? `/clients/${p.recordId}` : `/clients/people/${p.recordId}`}
                    className="block truncate rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
                  >
                    {p.name}
                  </Link>
                ) : (
                  <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                )}
                {/* The other side of the matter is marked, as the conflict search marks it. */}
                <p className="text-xs text-muted">
                  {p.detail ? `${p.detail} · ` : null}
                  <span className={clsx(OPPOSED.has(p.role) && "font-medium text-warn")}>{PARTY_ROLE[p.role]}</span>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No parties on this matter yet.</Empty>
        )}
      </Block>

      <Block title="Recent activity">
        <div data-timeline-root tabIndex={-1} className="flex flex-col gap-2 outline-none">
          {recent.length ? (
            recent.map((item) => <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />)
          ) : (
            <Empty>Nothing has happened on this matter yet.</Empty>
          )}
        </div>
      </Block>
    </div>
  );
}

/**
 * Where it stands: "Commercial · Drafting", for how long, and Stalled once that's past what the stage
 * allows. At intake's ends there's no stage to sit in, so Open or Closed says it all.
 */
function StageValue({ summary, now }: { summary: MatterSummary; now: Date }) {
  const { stage, timeZone } = summary;
  if (!stage.pipeline) return <span className="text-ink">{stage.name}</span>;
  const days = daysInStage(stage.enteredAt, now, timeZone);
  const limit = stage.stalledAfterDays;
  const stalled = isStalled(stage.enteredAt, limit, now, timeZone);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-ink">{`${stage.pipeline} · ${stage.name}`}</span>
      <span className="text-xs text-muted tabular-nums">{days === 0 ? "since today" : `for ${days} ${days === 1 ? "day" : "days"}`}</span>
      {stalled && limit !== null ? (
        <Tip label={`Matters stall in ${stage.name} after ${limit} ${limit === 1 ? "day" : "days"}`} side="top">
          <span className="inline-flex">
            <Badge tone="warn">Stalled</Badge>
          </span>
        </Tip>
      ) : null}
    </span>
  );
}

/** The day that matters most for where it is: when it came in, opened, or closed. */
function DayProp({ matter, timeZone }: { matter: Matter; timeZone: string }) {
  if (matter.status === "intake") {
    return (
      <Prop label="Created">
        <DateCell at={matter.createdAt} timeZone={timeZone} />
      </Prop>
    );
  }
  const day = matter.status === "open" ? matter.openedOn : matter.closedOn;
  return <Prop label={matter.status === "open" ? "Opened" : "Closed"}>{day ? dateOnly(day) : <EmptyCell />}</Prop>;
}
