"use client";

import type { PropertyValue } from "@spector/core";
import { clsx } from "clsx";
import {
  Briefcase,
  CalendarDays,
  ListTodo,
  MessageSquarePlus,
  NotebookPen,
  Phone,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import type { LogChoices } from "@/server/crm/client-record";
import type { MatterDetail, MatterParty, MatterRecord } from "@/server/crm/matter-record";
import type { Member } from "@/server/crm/members";
import type { RecordRef } from "@/server/crm/timeline";
import { tabTitle } from "@/lib/title";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Monogram, TabPanel, Tabs, type BadgeTone } from "../ui";
import { DateCell, EmptyCell, TimeCell } from "./cells";
import { ConflictsPanel } from "./conflicts-panel";
import { useListHref } from "./list-memory";
import { ActivityProvider, useActivityActions } from "./log-sheets";
import { EditableProperty, propertyDef, RecordAnnouncer, type PropertyChoices } from "./properties";
import {
  dateOnly,
  MATTER_STATUS,
  OPPOSED,
  PARTY_ROLE,
  PersonValue,
  Prop,
  STATUS_WORD,
  UpcomingTasks,
} from "./record-parts";
import { RecordActionsMenu } from "./record-actions";
import { RecordActivities } from "./record-activities";
import {
  Highlight,
  QuickAction,
  Quiet,
  RecentActivity,
  RecordCrumbs,
  RecordFrame,
  Section,
  SubHeading,
} from "./record-frame";
import { StageTrack, type Blocker } from "./stage-track";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineSubject } from "./timeline";

/*
 * A matter's record, as HubSpot's deal record: what the matter is and its properties on the left, with
 * its conflict search; where it stands in the firm's pipelines and what happened on it in the middle;
 * its client and its parties at the right (see RecordFrame).
 */

type MatterTab = "overview" | "activities";

const STATUS_TONE: Record<MatterDetail["status"], BadgeTone> = {
  intake: "blue",
  open: "ok",
  closed: "neutral",
};

export function MatterRecordView({
  record,
  members,
  choices,
  logChoices,
  now,
  timeZone,
}: {
  record: MatterRecord;
  members: Member[];
  /** Who can be picked as an attorney, and the firm's practice areas. */
  choices: Omit<PropertyChoices, "names">;
  /** What Note, Call, Meeting and Task offer: who at the client a call can be with, and who can be mentioned. */
  logChoices: LogChoices;
  now: string;
  timeZone: string;
}) {
  const [tab, setTab] = useState<MatterTab>("overview");
  const router = useRouter();
  const { matter, client } = record;
  const reread = () => router.refresh();
  const target: RecordRef = { object: "matter", id: matter.id };
  // A task made here is on this matter; it offers no other.
  const taskContext: TaskContext = { target, subject: matter.name, matters: [] };
  // Attorneys no longer on the list keep their names on the record.
  const known: PropertyChoices = {
    ...choices,
    names: {
      ...(matter.leadId ? { [matter.leadId]: matter.leadName } : {}),
      ...(matter.originatingId ? { [matter.originatingId]: matter.originatingName } : {}),
    },
  };

  // "Go to" from Open's refusal: the keyboard goes to what's missing, opening its section if it's folded.
  const about = useRef<HTMLDivElement>(null);
  const conflicts = useRef<HTMLDivElement>(null);
  const goTo = (blocker: Blocker) => {
    const el =
      blocker === "conflicts"
        ? conflicts.current?.querySelector<HTMLElement>("[data-conflicts-actions] button")
        : about.current?.querySelector<HTMLElement>('button[aria-label="Edit Engagement"]');
    if (!el) return;
    const folded = el.closest<HTMLElement>("[hidden]");
    if (folded)
      document.querySelector<HTMLButtonElement>(`[aria-controls="${folded.id}"]`)?.click();
    requestAnimationFrame(() => el.focus());
  };

  const layout = (
    <TimelineSubject value={target}>
      <RecordFrame
        side={
          <>
            <Identity record={record} taskContext={taskContext} onChanged={reread} />
            <Section title="About this matter">
              <div ref={about}>
                <About matter={matter} choices={known} timeZone={timeZone} onSaved={reread} />
              </div>
            </Section>
            <Section title="Conflicts">
              <div ref={conflicts}>
                <ConflictsPanel matter={matter} choices={known} timeZone={timeZone} />
              </div>
            </Section>
          </>
        }
        connected={<Connected client={client} parties={record.parties} />}
      >
        <StageTrack
          matter={matter}
          intake={record.intake}
          work={record.work}
          now={now}
          timeZone={timeZone}
          choices={known}
          onGoTo={goTo}
        />
        <Tabs
          value={tab}
          onValueChange={setTab}
          aria-label="Matter record"
          className="mt-4"
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "activities", label: "Activities" },
          ]}
        >
          <TabPanel value="overview" className="pt-5">
            <Overview
              record={record}
              now={now}
              timeZone={timeZone}
              taskContext={taskContext}
              onAllActivity={() => setTab("activities")}
            />
          </TabPanel>
          <TabPanel value="activities" className="pt-5">
            <RecordActivities
              target={target}
              first={{ items: record.timeline, next: record.timelineNext }}
              pinned={record.pinned}
              members={members}
              timeZone={timeZone}
            />
          </TabPanel>
        </Tabs>
      </RecordFrame>
    </TimelineSubject>
  );

  return (
    <RecordAnnouncer>
      <ActivityProvider
        target={target}
        subject={{ name: matter.name, phone: client.phone }}
        choices={logChoices}
        timeZone={timeZone}
        onChanged={reread}
      >
        <TaskProvider
          members={logChoices.members}
          viewerId={logChoices.viewerId}
          timeZone={timeZone}
          onChanged={reread}
        >
          {layout}
        </TaskProvider>
      </ActivityProvider>
    </RecordAnnouncer>
  );
}

/* ───────────────────────────── left: what the matter is ───────────────────────────── */

function Identity({
  record,
  taskContext,
  onChanged,
}: {
  record: MatterRecord;
  taskContext: TaskContext;
  onChanged: () => void;
}) {
  const listHref = useListHref("matters");
  const { startChat } = useShell();
  const log = useActivityActions()?.log;
  const tasks = useTaskActions();
  const { matter, client } = record;
  const title = `${matter.number} ${matter.name}`;

  return (
    <header className="border-b border-line px-4 pt-4 pb-4">
      {/* The tab names the matter as the firm files it: its number, then its name. */}
      <title>{tabTitle(title)}</title>
      <RecordCrumbs root="matters" current={title} />

      {/* As HubSpot's record: Follow and Copy link, above what the matter is. Deleting a matter comes with its own rules. */}
      <div className="-mt-1.5 mb-1.5 flex items-center justify-end gap-2">
        {/* The matter file (checks, team, access) is the record's second page. */}
        <Button asChild variant="ghost" size="sm">
          <Link href={`/matters/${matter.id}/file`}>Matter file</Link>
        </Button>
        <RecordActionsMenu
          target={{ object: "matter", id: matter.id }}
          name={matter.name}
          following={record.following}
          kept={null}
          leaveTo={listHref}
          deletable={false}
          onChanged={onChanged}
        />
      </div>

      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-12 shrink-0 items-center justify-center rounded-md bg-cta-soft text-cta-ink"
        >
          <Briefcase className="size-5" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="text-xl leading-tight font-semibold break-words text-ink">
            {matter.name}
          </h1>
          <p className="mt-1 text-sm text-muted">
            <span className="tabular-nums">{matter.number}</span> ·{" "}
            <Link
              href={`/clients/${client.id}`}
              className="rounded-sm text-ink-2 underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-cta-ink hover:decoration-current"
            >
              {client.name}
            </Link>
          </p>
          <p className="mt-2">
            <Badge tone={STATUS_TONE[matter.status]}>{MATTER_STATUS[matter.status]}</Badge>
          </p>
        </div>
      </div>

      {/* As HubSpot's deal: log what happened on it, give it a task, or ask about it. Email waits for
          Messages, which files mail to matters. */}
      <div
        role="group"
        aria-label="Quick actions"
        className="mt-4 grid auto-cols-fr grid-flow-col gap-1"
      >
        <QuickAction Icon={NotebookPen} label="Note" onClick={(el) => log?.("note", el)} />
        <QuickAction Icon={Phone} label="Call" onClick={(el) => log?.("call", el)} />
        <QuickAction
          Icon={ListTodo}
          label="Task"
          onClick={(el) => tasks?.create(taskContext, el)}
        />
        <QuickAction Icon={CalendarDays} label="Meeting" onClick={(el) => log?.("meeting", el)} />
        <QuickAction
          Icon={MessageSquarePlus}
          label="Chat"
          onClick={() => startChat("", [{ kind: "matter", id: matter.id, label: matter.name }])}
        />
      </div>
    </header>
  );
}

function About({
  matter,
  choices,
  timeZone,
  onSaved,
}: {
  matter: MatterDetail;
  choices: PropertyChoices;
  timeZone: string;
  onSaved: () => void;
}) {
  const property = (key: string, value: PropertyValue) => (
    <EditableProperty
      key={key}
      object="matter"
      id={matter.id}
      def={propertyDef("matter", key)}
      value={value}
      choices={choices}
      timeZone={timeZone}
      onSaved={onSaved}
    />
  );
  return (
    <dl className="flex flex-col gap-3">
      {property("name", matter.name)}
      {property("number", matter.number)}
      {property("practice_area", matter.practiceArea)}
      {property("jurisdiction", matter.jurisdiction)}
      {property("fee_terms", matter.feeTerms)}
      {property("lead_id", matter.leadId)}
      {property("originating_id", matter.originatingId)}
      {property("engagement_status", matter.engagementStatus)}
      <Prop label="Opened">{matter.openedOn ? dateOnly(matter.openedOn) : <EmptyCell />}</Prop>
      <Prop label="Closed">{matter.closedOn ? dateOnly(matter.closedOn) : <EmptyCell />}</Prop>
      <Prop label="Created">
        <DateCell at={matter.createdAt} timeZone={timeZone} />
      </Prop>
    </dl>
  );
}

/* ───────────────────────────── middle: what's due and what happened ───────────────────────────── */

function Overview({
  record,
  now,
  timeZone,
  taskContext,
  onAllActivity,
}: {
  record: MatterRecord;
  now: string;
  timeZone: string;
  taskContext: TaskContext;
  onAllActivity: () => void;
}) {
  const upcomingId = useId();
  const at = new Date(now);
  const { matter, upcoming } = record;
  const overdue = upcoming.filter((t) => t.dueAt && new Date(t.dueAt) < at).length;

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
        {/* When it opened; before that, how long it has been in intake (one declined in intake never opened). */}
        {matter.openedOn ? (
          <Highlight label="Opened">{dateOnly(matter.openedOn)}</Highlight>
        ) : (
          <Highlight label={matter.status === "intake" ? "In intake since" : "Created"}>
            <DateCell at={matter.createdAt} timeZone={timeZone} />
          </Highlight>
        )}
        <Highlight label="Lead attorney">
          <PersonValue name={matter.leadName} empty="Unassigned" />
        </Highlight>
        <Highlight label="Open tasks">
          {upcoming.length}
          {overdue ? <span className="text-warn">, {overdue} overdue</span> : null}
        </Highlight>
        <Highlight label="Last activity">
          <TimeCell at={matter.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />
        </Highlight>
      </dl>

      <section aria-labelledby={upcomingId}>
        <SubHeading id={upcomingId}>Upcoming</SubHeading>
        <UpcomingTasks
          tasks={upcoming}
          now={at}
          timeZone={timeZone}
          context={taskContext}
          empty={<Quiet>No open tasks on this matter.</Quiet>}
        />
      </section>

      <RecentActivity
        timeline={record.timeline}
        pinned={record.pinned}
        more={record.timelineNext !== null}
        timeZone={timeZone}
        onAll={onAllActivity}
        empty="Nothing has happened on this matter yet."
      />
    </div>
  );
}

/* ───────────────────────────── right: its client and parties ───────────────────────────── */

const linkClass =
  "block truncate rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2";

function Connected({
  client,
  parties,
}: {
  client: MatterRecord["client"];
  parties: MatterParty[];
}) {
  return (
    <>
      <Section title="Client">
        <div className="flex items-start gap-2.5 py-1.5">
          <Monogram name={client.name} className="mt-0.5 size-7 shrink-0 rounded-sm text-xs" />
          <div className="min-w-0 flex-1">
            <Link href={`/clients/${client.id}`} className={linkClass}>
              {client.name}
            </Link>
            <p className="text-xs text-muted">{STATUS_WORD[client.status]}</p>
          </div>
        </div>
      </Section>

      <Section title="Parties" count={parties.length}>
        {parties.length ? (
          <ul className="flex flex-col">
            {parties.map((p) => (
              <li key={p.id} className="py-1.5">
                {p.recordId ? (
                  <Link
                    href={
                      p.kind === "client"
                        ? `/clients/${p.recordId}`
                        : `/clients/people/${p.recordId}`
                    }
                    className={linkClass}
                  >
                    {p.name}
                  </Link>
                ) : (
                  <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                )}
                {/* The other side of the matter is marked, as the conflict search marks it. */}
                <p className="text-xs text-muted">
                  {p.detail ? `${p.detail} · ` : null}
                  <span className={clsx(OPPOSED.has(p.role) && "font-medium text-warn")}>
                    {PARTY_ROLE[p.role]}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No parties on this matter yet.</p>
        )}
      </Section>
    </>
  );
}
