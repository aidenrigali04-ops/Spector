"use client";

import type { PropertyValue } from "@spector/core";
import { clsx } from "clsx";
import { Briefcase, CalendarDays, ListTodo, MessageSquarePlus, NotebookPen, Phone, ReceiptText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { addLeadToTeam } from "@/app/(paper)/(app)/matters/actions";
import type { LogChoices } from "@/server/crm/client-record";
import type { MatterFollowThrough } from "@/server/crm/follow-through";
import type { LeadShutOut } from "@/server/crm/matter-lead";
import type { MatterDetail, MatterParty, MatterRecord } from "@/server/crm/matter-record";
import type { Member } from "@/server/crm/members";
import type { RecordCustom } from "@/server/crm/record-custom";
import type { RecordRef } from "@/server/crm/timeline";
import { closesOrReopens, closingHref } from "@/lib/closing";
import type { MatterTab } from "@/lib/matter-tabs";
import { tabTitle } from "@/lib/title";
import { MatterDiscovery } from "../discovery/matter-discovery";
import { MatterRecords } from "../records/matter-records";
import { RecordAgreements } from "../agreements/record-agreements";
import { RecordBilling } from "../billing/record-billing";
import { RecordDocuments } from "../docs/record-documents";
import { useShell } from "../shell/shell-context";
import { MatterNegotiations } from "../negotiations/matter-negotiations";
import { Badge, Button, Monogram, TabPanel, Tabs, type BadgeTone } from "../ui";
import { DateCell, EmptyCell, TimeCell } from "./cells";
import { MatterFollowThroughView, type FollowThroughContext } from "./follow-through";
import { ConflictsPanel } from "./conflicts-panel";
import { NextStep } from "./next-step";
import { SpectorBrief } from "./spector-brief";
import { joinedText } from "./lead-words";
import { useListHref } from "./list-memory";
import { ActivityProvider, useActivityActions } from "./log-sheets";
import { EditableProperty, propertyDef, ReadOnlyProperty, RecordAnnouncer, type PropertyChoices } from "./properties";
import { AddPartySheet } from "./party-sheet";
import { PartyMenu, usePartyChanges, type PartyChanges } from "./party-menu";
import { RecordEventList, UpcomingEvents } from "@/components/calendar/record-events";
import type { RecordEvents } from "@/server/calendar/search";
import { dateOnly, MATTER_STATUS, OPPOSED, PARTY_ROLE, PersonValue, Prop, STATUS_WORD, UpcomingTasks } from "./record-parts";
import { DeletedBanner, RecordActionsMenu } from "./record-actions";
import { RecordActivities } from "./record-activities";
import { AllProperties, CustomAbout } from "./record-custom";
import { AddButton, Highlight, QuickAction, Quiet, RecentActivity, RecordCrumbs, RecordFrame, Section, SubHeading } from "./record-frame";
import { StageTrack, type Blocker } from "./stage-track";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineSubject } from "./timeline";
import type { ViewOnly } from "@/server/crm/view-only";
import { ViewOnlyBanner } from "./view-only-banner";

/*
 * A matter's record, as HubSpot's deal record: what the matter is and its properties on the left, with
 * its conflict search; where it stands in the firm's pipelines and what happened on it in the middle;
 * its client and its parties at the right (see RecordFrame). A deleted matter's record says so across
 * the top, with Restore, and nothing in it changes until it's restored.
 */

/** Who resolves a substantive discovery objection, reviews a response, records counsel's notes and confirms a client's instruction (the database checks it too). */
const DECIDES = new Set(["owner", "admin", "attorney"]);
/** Who sees the firm's money, so who gets Create invoice (M5). */
const BILLS = new Set(["owner", "admin", "attorney", "billing"]);

const STATUS_TONE: Record<MatterDetail["status"], BadgeTone> = { intake: "blue", open: "ok", closed: "neutral" };

export function MatterRecordView({
  record,
  custom,
  members,
  choices,
  logChoices,
  followThrough,
  leadCan = null,
  viewOnly = null,
  brief = false,
  nextStep = false,
  viewer,
  now,
  timeZone,
  events,
  startTab = "overview",
}: {
  record: MatterRecord;
  /** The status pane and what the matter is following through on (Slice 8). */
  followThrough: MatterFollowThrough | null;
  /** The lead attorney can't open the matter: what the viewer can do about it. */
  leadCan?: LeadShutOut;
  /** The matter was shared with the person reading it to view: nothing on it is theirs to change. */
  viewOnly?: ViewOnly | null;
  /** Whether Spector writes briefs here (its switch, `clients-brief`). */
  brief?: boolean;
  /** Whether Spector suggests what to do next here: its switch is on, the matter has stalled, and its client hasn't said no to AI use. */
  nextStep?: boolean;
  viewer: { id: string; canReview: boolean };
  /** The firm's own properties of matters, and this matter's values of them. */
  custom: RecordCustom;
  members: Member[];
  /** Who can be picked as an attorney, and the firm's practice areas. */
  choices: Omit<PropertyChoices, "names">;
  /** What Note, Call, Meeting and Task offer: who at the client a call can be with, and who can be mentioned. */
  logChoices: LogChoices;
  now: string;
  timeZone: string;
  /** The matter's events (Calendar); left out, the record has no Events tab. Null when they couldn't be read. */
  events?: RecordEvents | null;
  /** The tab a link names (?tab=discovery). */
  startTab?: MatterTab;
}) {
  const [tab, setTab] = useState<MatterTab>(startTab);
  const router = useRouter();
  const { startChat } = useShell();
  const { matter, client } = record;
  const chat = () => startChat("", [{ kind: "matter", id: matter.id, label: matter.name, clientId: client.id }]);
  const reread = () => router.refresh();
  const readOnly = matter.deleted !== null || viewOnly !== null;
  const parties = usePartyChanges({ id: matter.id, name: matter.name }, record.parties);
  const [addingParty, setAddingParty] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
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
    if (folded) document.querySelector<HTMLButtonElement>(`[aria-controls="${folded.id}"]`)?.click();
    requestAnimationFrame(() => el.focus());
  };

  const layout = (
    <TimelineSubject value={target}>
      <RecordFrame
        banner={
          matter.deleted ? (
            <DeletedBanner target={target} name={`${matter.name} (${matter.number})`} deleted={matter.deleted} now={now} timeZone={timeZone} onRestored={reread} />
          ) : viewOnly ? (
            <ViewOnlyBanner object="matter" {...viewOnly} />
          ) : null
        }
        identity={
          <Identity
            record={record}
            taskContext={taskContext}
            deleted={matter.deleted !== null}
            viewing={viewOnly !== null}
            bills={BILLS.has(members.find((m) => m.id === logChoices.viewerId)?.role ?? "")}
            onChat={chat}
            onChanged={reread}
          />
        }
        details={
          <>
            <Section title="About this matter">
              <div ref={about}>
                <About matter={matter} leadCan={leadCan} choices={known} custom={custom} members={members} timeZone={timeZone} readOnly={readOnly} onSaved={reread} />
              </div>
            </Section>
            <Section title="Conflicts">
              <div ref={conflicts}>
                <ConflictsPanel matter={matter} choices={known} timeZone={timeZone} readOnly={readOnly} />
              </div>
            </Section>
          </>
        }
        connected={
          <Connected
            record={record}
            matterId={matter.id}
            client={client}
            parties={record.parties}
            changes={parties}
            choices={readOnly ? undefined : known}
            onAdd={
              readOnly
                ? undefined
                : (button) => {
                    opener.current = button;
                    setAddingParty(true);
                  }
            }
          />
        }
      >
        <StageTrack matter={matter} intake={record.intake} work={record.work} now={now} timeZone={timeZone} choices={known} readOnly={readOnly} onGoTo={goTo} />
        {nextStep && !readOnly ? <NextStep matterId={matter.id} viewerId={viewer.id} timeZone={timeZone} context={taskContext} className="mt-3" /> : null}
        <Tabs
          value={tab}
          onValueChange={setTab}
          aria-label="Matter record"
          className="mt-4"
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "activities", label: "Activities" },
            ...(events === undefined ? [] : [{ value: "events" as const, label: "Events" }]),
            { value: "records", label: "Records" },
            { value: "discovery", label: "Discovery" },
            { value: "negotiations", label: "Negotiations" },
          ]}
        >
          <TabPanel value="overview" className="pt-5">
            {brief && !matter.deleted ? <SpectorBrief object="matter" id={matter.id} viewerId={viewer.id} timeZone={timeZone} declined={client.aiConsent === false} onAsk={chat} className="mb-6" /> : null}
            {followThrough ? (
              <div className="mb-8">
                <MatterFollowThroughView
                  data={followThrough}
                  context={
                    {
                      matter: { id: matter.id, name: matter.name, clientId: client.id },
                      members: members.map((m) => ({ id: m.id, name: m.name })),
                      people: record.people.map((p) => ({ id: p.id, name: p.name })),
                      viewerId: viewer.id,
                      canReview: viewer.canReview,
                      timeZone,
                      now,
                    } satisfies FollowThroughContext
                  }
                  readOnly={readOnly}
                  onActivities={() => setTab("activities")}
                />
              </div>
            ) : null}
            <Overview
              record={record}
              now={now}
              timeZone={timeZone}
              taskContext={taskContext}
              onAllActivity={() => setTab("activities")}
              events={events}
              onAllEvents={() => setTab("events")}
            />
          </TabPanel>
          <TabPanel value="activities" className="pt-5">
            <RecordActivities target={target} first={{ items: record.timeline, next: record.timelineNext }} pinned={record.pinned} members={members} timeZone={timeZone} />
          </TabPanel>
          {events === undefined ? null : (
            <TabPanel value="events" className="pt-5">
              <RecordEventList
                events={events}
                own={matter.id}
                empty="No events on this matter yet."
                addHref={readOnly ? undefined : `/calendar/event/new?matter=${matter.id}`}
              />
            </TabPanel>
          )}
          <TabPanel value="records" className="pt-5">
            <MatterRecords matterId={matter.id} access={matter.access} aiDeclined={client.aiConsent === false} readOnly={readOnly} timeZone={timeZone} />
          </TabPanel>
          <TabPanel value="discovery" className="pt-5">
            <MatterDiscovery
              matterId={matter.id}
              readOnly={readOnly}
              canDecide={DECIDES.has(members.find((m) => m.id === logChoices.viewerId)?.role ?? "")}
              members={members.map((m) => ({ id: m.id, name: m.name }))}
            />
          </TabPanel>
          <TabPanel value="negotiations" className="pt-5">
            <MatterNegotiations
              matterId={matter.id}
              readOnly={readOnly}
              canDecide={DECIDES.has(members.find((m) => m.id === logChoices.viewerId)?.role ?? "")}
              timeZone={timeZone}
            />
          </TabPanel>
        </Tabs>
      </RecordFrame>
    </TimelineSubject>
  );

  // A deleted matter's record has nothing to log, assign or add to, and neither has one they only view: no sheets, and no menus.
  if (readOnly) return <RecordAnnouncer>{layout}</RecordAnnouncer>;
  return (
    <RecordAnnouncer>
      <ActivityProvider target={target} subject={{ name: matter.name, phone: client.phone }} choices={logChoices} timeZone={timeZone} onChanged={reread}>
        <TaskProvider members={logChoices.members} viewerId={logChoices.viewerId} timeZone={timeZone} onChanged={reread}>
          {layout}
          <AddPartySheet
            matter={{
              id: matter.id,
              number: matter.number,
              name: matter.name,
              searched: matter.conflictsCheckedAt !== null || matter.conflictsStatus === "cleared",
              cleared: matter.conflictsStatus === "cleared",
            }}
            open={addingParty}
            onOpenChange={(open) => {
              if (!open) setAddingParty(false);
            }}
            opener={opener}
            onAdded={() => setAddingParty(false)}
          />
        </TaskProvider>
      </ActivityProvider>
    </RecordAnnouncer>
  );
}

/* ───────────────────────────── left: what the matter is ───────────────────────────── */

function Identity({
  record,
  taskContext,
  deleted,
  viewing,
  bills,
  onChat,
  onChanged,
}: {
  record: MatterRecord;
  taskContext: TaskContext;
  /** Its actions are put away until it's restored. */
  deleted: boolean;
  /** The reader can only look: what's left is what they open, and what's their own (Follow, a chat). */
  viewing: boolean;
  /** The reader sees the firm's money: Create invoice is offered. */
  bills: boolean;
  onChat: () => void;
  onChanged: () => void;
}) {
  const listHref = useListHref("matters");
  const log = useActivityActions()?.log;
  const tasks = useTaskActions();
  const { matter, client } = record;
  const title = `${matter.number} ${matter.name}`;

  return (
    <header className="border-b border-line px-4 pt-4 pb-4">
      {/* The tab names the matter as the firm files it: its number, then its name. */}
      <title>{tabTitle(title)}</title>
      <RecordCrumbs root="matters" current={title} />

      {/* As HubSpot's record: Follow, Copy link and Delete, above what the matter is. */}
      {deleted ? null : (
        <div className="-mt-1.5 mb-1.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
          {/* The matter file (checks, team, access) is the record's second page. */}
          <Button asChild variant="ghost" size="sm">
            <Link href={`/matters/${matter.id}/file`}>Matter file</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href={`/matters/${matter.id}/outbox`}>Outbox</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href={`/matters/${matter.id}/theory`}>Theory</Link>
          </Button>
          <RecordActionsMenu
            target={{ object: "matter", id: matter.id }}
            name={matter.name}
            following={record.following}
            kept={null}
            leaveTo={listHref}
            deletable={!viewing}
            closing={
              viewing
                ? undefined
                : closesOrReopens(matter, "closed")
                ? { label: "Close matter…", href: closingHref(matter.id) }
                : closesOrReopens(matter, "open")
                  ? { label: "Reopen matter…", href: closingHref(matter.id) }
                  : undefined
            }
            onChanged={onChanged}
          />
        </div>
      )}

      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-md bg-cta-soft text-cta-ink">
          <Briefcase className="size-5" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="text-xl leading-tight font-semibold break-words text-ink">{matter.name}</h1>
          <p className="mt-1 text-sm text-muted">
            <span className="tabular-nums">{matter.number}</span> ·{" "}
            <Link
              href={`/clients/${client.id}`}
              className="rounded-sm text-ink-2 underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-cta-ink hover:decoration-current"
            >
              {client.name}
            </Link>
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2">
            <Badge tone={STATUS_TONE[matter.status]}>{MATTER_STATUS[matter.status]}</Badge>
            {matter.status === "closed" && matter.openedOn ? (
              <Link href={closingHref(matter.id)} className="rounded-sm text-sm text-cta-ink underline-offset-[3px] hover:underline">
                How it closed
              </Link>
            ) : null}
          </p>
        </div>
      </div>

      {/* As HubSpot's deal: log what happened on it, give it a task, or ask about it. Email waits for
          Messages, which files mail to matters. */}
      {deleted ? null : (
        <div role="group" aria-label="Quick actions" className="mt-4 grid auto-cols-fr grid-flow-col gap-1">
          {viewing ? null : (
            <>
              <QuickAction Icon={NotebookPen} label="Note" onClick={(el) => log?.("note", el)} />
              <QuickAction Icon={Phone} label="Call" onClick={(el) => log?.("call", el)} />
              <QuickAction Icon={ListTodo} label="Task" onClick={(el) => tasks?.create(taskContext, el)} />
              <QuickAction Icon={CalendarDays} label="Meeting" onClick={(el) => log?.("meeting", el)} />
            </>
          )}
          <QuickAction Icon={MessageSquarePlus} label="Chat" onClick={onChat} />
          {/* M5: start an invoice on this matter, for whoever sees the firm's money. */}
          {bills && !viewing ? <QuickAction Icon={ReceiptText} label="Invoice" href={`/invoices/new?matter=${matter.id}`} /> : null}
        </div>
      )}
    </header>
  );
}

const NOT_ADDED = {
  changed: "The lead attorney has changed. Nobody was added to the team.",
  denied: "You can't change this matter's team anymore.",
  failed: "Couldn't add them to the team. Try again.",
} as const;

/** Under a lead attorney who can't open the matter: puts them on its team, or says who can. */
function LeadShutOutNote({ matter, can }: { matter: MatterDetail; can: Exclude<LeadShutOut, null> }) {
  const { notify } = useShell();
  const [adding, setAdding] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  const add = async () => {
    if (adding || !matter.leadId) return;
    // This note goes once they're on the team, and the button in it: the keyboard stays with the property.
    const property = note.current?.closest("dd")?.parentElement;
    setAdding(true);
    const result = await addLeadToTeam({ id: matter.id, leadId: matter.leadId }).catch(() => "failed" as const);
    setAdding(false);
    if (result === "added") notify(joinedText(matter.leadName ?? "They"));
    else notify(NOT_ADDED[result], { tone: "danger" });
    if (result !== "failed") requestAnimationFrame(() => property?.querySelector("button")?.focus());
  };
  return (
    <p ref={note} className="flex flex-wrap items-center gap-x-2 text-xs text-warn">
      <span>{can === "add" ? "Can't open this matter." : "Can't open this matter. Whoever leads its team can add them."}</span>
      {can === "add" ? (
        <Button variant="link" size="sm" className="text-xs" loading={adding} onClick={() => void add()}>
          Add to the team
        </Button>
      ) : null}
    </p>
  );
}

function About({
  matter,
  leadCan,
  choices,
  custom,
  members,
  timeZone,
  readOnly,
  onSaved,
}: {
  matter: MatterDetail;
  leadCan: LeadShutOut;
  choices: PropertyChoices;
  custom: RecordCustom;
  members: Member[];
  timeZone: string;
  readOnly: boolean;
  onSaved: () => void;
}) {
  const property = (key: string, value: PropertyValue) =>
    readOnly ? (
      <ReadOnlyProperty key={key} def={propertyDef("matter", key)} value={value} choices={choices} />
    ) : (
      <EditableProperty
        key={key}
        object="matter"
        id={matter.id}
        def={propertyDef("matter", key)}
        value={value}
        choices={choices}
        timeZone={timeZone}
        onSaved={onSaved}
        note={key === "lead_id" && leadCan ? <LeadShutOutNote matter={matter} can={leadCan} /> : undefined}
      />
    );
  const shown: [string, PropertyValue][] = [
    ["name", matter.name],
    ["number", matter.number],
    ["practice_area", matter.practiceArea],
    ["jurisdiction", matter.jurisdiction],
    ["fee_terms", matter.feeTerms],
    ["lead_id", matter.leadId],
    ["originating_id", matter.originatingId],
    ["engagement_status", matter.engagementStatus],
  ];
  const shared = { object: "matter" as const, id: matter.id, custom, members, timeZone, readOnly, onSaved };
  return (
    <>
      <dl className="flex flex-col gap-3">
        {shown.map(([key, value]) => property(key, value))}
        <CustomAbout {...shared} />
        <Prop label="Opened">{matter.openedOn ? dateOnly(matter.openedOn) : <EmptyCell />}</Prop>
        <Prop label="Closed">{matter.closedOn ? dateOnly(matter.closedOn) : <EmptyCell />}</Prop>
        <Prop label="Created">
          <DateCell at={matter.createdAt} timeZone={timeZone} />
        </Prop>
      </dl>
      <AllProperties {...shared} name={matter.name} choices={choices} builtIn={shown.map(([key, value]) => ({ def: propertyDef("matter", key), value }))} />
    </>
  );
}

/* ───────────────────────────── middle: what's due and what happened ───────────────────────────── */

function Overview({
  record,
  now,
  timeZone,
  taskContext,
  onAllActivity,
  events,
  onAllEvents,
}: {
  record: MatterRecord;
  now: string;
  timeZone: string;
  taskContext: TaskContext;
  onAllActivity: () => void;
  events: RecordEvents | null | undefined;
  onAllEvents: () => void;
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

      <section aria-labelledby={upcomingId} id="upcoming">
        <SubHeading id={upcomingId}>Upcoming</SubHeading>
        <UpcomingTasks tasks={upcoming} now={at} timeZone={timeZone} context={taskContext} empty={<Quiet>No open tasks on this matter.</Quiet>} />
        {events === undefined ? null : <UpcomingEvents events={events} own={record.matter.id} onAll={onAllEvents} />}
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

const linkClass = "block truncate rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2";

function Connected({
  record,
  matterId,
  client,
  parties,
  changes,
  choices,
  onAdd,
}: {
  /** The record as the server last sent it: Billing reads again with each new one. */
  record: MatterRecord;
  matterId: string;
  client: MatterRecord["client"];
  parties: MatterParty[];
  changes: PartyChanges;
  /** For what the matter still needs before it opens. Absent on a deleted matter's record. */
  choices?: PropertyChoices;
  /** Absent on a deleted matter's record: nothing is added, and parties have no menu. */
  onAdd?: (button: HTMLButtonElement) => void;
}) {
  const shown = changes.visible(parties);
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

      <Section title="Parties" count={shown.length} action={onAdd ? <AddButton label="Add party" onClick={onAdd} /> : undefined}>
        {shown.length ? (
          <ul data-parties-root tabIndex={-1} className="flex flex-col outline-none">
            {shown.map((p) => {
              const role = changes.role(p);
              return (
                <li key={p.id} className="group/card flex items-start gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    {p.recordId ? (
                      <Link href={p.kind === "client" ? `/clients/${p.recordId}` : `/clients/people/${p.recordId}`} className={linkClass}>
                        {p.name}
                      </Link>
                    ) : (
                      <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                    )}
                    {/* The other side of the matter is marked, as the conflict search marks it. */}
                    <p className="text-xs text-muted">
                      {p.detail ? `${p.detail} · ` : null}
                      <span className={clsx(OPPOSED.has(role) && "font-medium text-warn")}>{PARTY_ROLE[role]}</span>
                    </p>
                    {p.aliases.length ? <p className="truncate text-xs text-muted">Also known as {p.aliases.map((a) => a.alias).join(", ")}</p> : null}
                  </div>
                  {onAdd ? <PartyMenu party={p} role={role} changes={changes} /> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">No parties on this matter yet.</p>
        )}
      </Section>

      <RecordDocuments kind="matter" id={matterId} readOnly={!onAdd} />
      <RecordAgreements kind="matter" id={matterId} choices={choices} readOnly={!onAdd} />
      <RecordBilling kind="matter" id={matterId} record={record} />
    </>
  );
}
