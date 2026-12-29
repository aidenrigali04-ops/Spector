"use client";

import type { PropertyValue } from "@spector/core";
import { CalendarDays, ListTodo, MessageSquarePlus, NotebookPen, Pencil, Phone, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import type { ClientDetail, ClientRecord, LogChoices, MatterSummary, PersonSummary } from "@/server/crm/client-record";
import type { ConflictHit } from "@/server/crm/conflicts";
import type { Member } from "@/server/crm/members";
import type { OtherName } from "@/server/crm/other-names";
import type { OutsideRecord } from "@/server/crm/outside-records";
import type { RecordCustom } from "@/server/crm/record-custom";
import type { InquiryView } from "@/server/intake";
import { tabTitle } from "@/lib/title";
import { RecordAgreements } from "../agreements/record-agreements";
import { RecordBilling } from "../billing/record-billing";
import { RecordDocuments } from "../docs/record-documents";
import { ClientPortal } from "../portal/client-portal";
import { AddPersonSheet } from "./add-person";
import { ContactMenu, useContactChanges, type ContactChanges } from "./contact-menu";
import { CreateMatterSheet } from "./create-matter-sheet";
import { useShell } from "../shell/shell-context";
import { Avatar, Badge, Button, EmptyState, IconButton, Monogram, TBody, TD, TH, THead, Table, TabPanel, Tabs } from "../ui";
import { DateCell, EmptyCell, StatusCell, TimeCell } from "./cells";
import { ConflictHitItem } from "./conflict-hits";
import { InquiryPanel } from "./inquiry-panel";
import { EmailAction } from "./email-action";
import { SpectorBrief } from "./spector-brief";
import { FormWaiting, SendFormButton } from "./intake-form-link";
import { TextEditor, useInlineSave } from "./inline-edit";
import { useClientListHref } from "./list-memory";
import { ActivityProvider, useActivityActions } from "./log-sheets";
import { OtherNames } from "./other-names";
import { OutsideRecords } from "./outside-records";
import {
  EditableProperty,
  ON_HOVER,
  PropertyHistory,
  propertyDef,
  ReadOnlyProperty,
  RecordAnnouncer,
  SaveMark,
  SaveNote,
  useAnnounceSaved,
  type PropertyChoices,
} from "./properties";
import { RecordEventList, UpcomingEvents } from "@/components/calendar/record-events";
import type { RecordEvents } from "@/server/calendar/search";
import { ContactLines, dateOnly, KIND_LABEL, MATTER_STATUS, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTasks } from "./record-parts";
import { DeletedBanner, RecordActionsMenu } from "./record-actions";
import { RecordActivities } from "./record-activities";
import { AllProperties, CustomAbout } from "./record-custom";
import { AddButton, Highlight, QuickAction, Quiet, RecentActivity, RecordCrumbs, RecordFrame, Section, SubHeading } from "./record-frame";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import type { ViewOnly } from "@/server/crm/view-only";
import { ViewOnlyBanner } from "./view-only-banner";

/*
 * A client's record, modeled on HubSpot's: who the client is and their properties on the left,
 * what is due and what has happened in the middle, their matters and people on the right (see
 * RecordFrame). A deleted client's record says so across the top, with Restore, and nothing in it
 * can be changed until it's restored.
 */

type RecordTab = "overview" | "activities" | "events" | "matters";

export function ClientRecordView({
  record,
  custom,
  inquiries = [],
  viewOnly = null,
  brief = false,
  followUps = false,
  paste = false,
  members,
  choices,
  logChoices,
  now,
  timeZone,
  events,
}: {
  record: ClientRecord;
  /** The inquiries that made this lead, each with its conflict check: none for a client added another way. */
  inquiries?: InquiryView[];
  /** The person reading it can work on none of the matters they open: nothing on it is theirs to change. */
  viewOnly?: ViewOnly | null;
  /** Whether Spector writes briefs here (its switch, `clients-brief`). */
  brief?: boolean;
  /** Whether Email opens a sheet Spector can draft in: its switch is on, and the client hasn't said no to AI use. */
  followUps?: boolean;
  /** Whether adding a person can start from something pasted (`clients-paste`, and the client hasn't said no to AI use). */
  paste?: boolean;
  /** The firm's own properties of clients, and this client's values of them. */
  custom: RecordCustom;
  members: Member[];
  /** Who can be picked as an attorney, and the firm's practice areas. */
  choices: Omit<PropertyChoices, "names">;
  /** What Note, Call and Meeting offer: the client's matters and people, and who can be mentioned. */
  logChoices: LogChoices;
  now: string;
  timeZone: string;
  /** The client's events and its matters' (Calendar); left out, the record has no Events tab. Null when they couldn't be read. */
  events?: RecordEvents | null;
}) {
  const [tab, setTab] = useState<RecordTab>("overview");
  const router = useRouter();
  const { startChat } = useShell();
  const { client, matters, people } = record;
  const chat = () => startChat(`About ${client.name}: `, [{ kind: "client", id: client.id, label: client.name }]);
  const readOnly = client.deleted !== null || viewOnly !== null;
  // A saved property can change the rest of the record (a new client gets a Client since date): read it again.
  const reread = () => router.refresh();
  // The cards show in two places (beside the record from 1440px, under About below it), so what
  // they open, and their contacts' changes, belong to the record.
  const [adding, setAdding] = useState<"person" | "matter" | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const contacts = useContactChanges({ id: client.id, name: client.name }, people, reread);
  const connected = (
    <Connected
      record={record}
      clientId={client.id}
      matters={matters}
      people={people}
      contacts={contacts}
      clientName={client.name}
      timeZone={timeZone}
      onAllMatters={() => setTab("matters")}
      onAdd={
        readOnly
          ? undefined
          : (what, from) => {
              opener.current = from;
              setAdding(what);
            }
      }
    />
  );
  // Attorneys no longer on the list keep their names on the record.
  const known: PropertyChoices = {
    ...choices,
    names: {
      ...(client.responsibleId ? { [client.responsibleId]: client.responsibleName } : {}),
      ...(client.originatingId ? { [client.originatingId]: client.originatingName } : {}),
    },
  };

  // What a task made here is on, and the matters its About offers.
  const taskContext: TaskContext = { target: { object: "client", id: client.id }, subject: client.name, matters: logChoices.matters };

  const layout = (
    <RecordFrame
      banner={client.deleted ? <DeletedBanner target={{ object: "client", id: client.id }} name={client.name} deleted={client.deleted} now={now} timeZone={timeZone} onRestored={reread} /> : viewOnly ? <ViewOnlyBanner object="client" {...viewOnly} /> : null}
      identity={
        <Identity
          client={client}
          choices={known}
          timeZone={timeZone}
          taskContext={taskContext}
          following={record.following}
          matterCount={matters.length}
          emails={{ viewerId: logChoices.viewerId, drafts: followUps }}
          readOnly={readOnly}
          deleted={client.deleted !== null}
          onChat={chat}
          onSaved={reread}
        />
      }
      details={
        <Section title="About this client">
          <About client={client} names={record.otherNames} outside={record.outside} choices={known} custom={custom} members={members} timeZone={timeZone} readOnly={readOnly} onSaved={reread} />
        </Section>
      }
      connected={connected}
    >
      <Tabs
        value={tab}
        onValueChange={setTab}
        aria-label="Client record"
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "activities", label: "Activities" },
          ...(events === undefined ? [] : [{ value: "events" as const, label: "Events" }]),
          { value: "matters", label: "Matters", count: matters.length },
        ]}
      >
        <TabPanel value="overview" className="pt-5">
          {brief && !client.deleted ? (
            <SpectorBrief object="client" id={client.id} viewerId={logChoices.viewerId} timeZone={timeZone} declined={client.aiConsent === false} onAsk={chat} className="mb-6" />
          ) : null}
          <FormWaiting client={client} nonce={0} timeZone={timeZone} readOnly={readOnly} className="mb-6" />
          {readOnly || inquiries.length ? null : (
            <div className="mb-4 empty:hidden">
              <SendFormButton client={client} nonce={0} />
            </div>
          )}
          {inquiries.map((i) => (
            <InquiryPanel key={i.id} inquiry={i} timeZone={timeZone} readOnly={readOnly} onChanged={reread} />
          ))}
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
          <RecordActivities
            target={{ object: "client", id: client.id }}
            first={{ items: record.timeline, next: record.timelineNext }}
            pinned={record.pinned}
            members={members}
            timeZone={timeZone}
          />
        </TabPanel>
        {events === undefined ? null : (
          <TabPanel value="events" className="pt-5">
            <RecordEventList events={events} own={client.id} empty="No events for this client or its matters yet." />
          </TabPanel>
        )}
        <TabPanel value="matters" className="pt-5">
          <MattersTable matters={matters} />
        </TabPanel>
      </Tabs>
    </RecordFrame>
  );

  // A deleted client's record has nothing to log, assign or add to, and neither has one they only view: no sheets, and no menus.
  if (readOnly) return <RecordAnnouncer>{layout}</RecordAnnouncer>;
  return (
    <RecordAnnouncer>
    <ActivityProvider
      target={{ object: "client", id: client.id }}
      subject={{ name: client.name, phone: client.phone }}
      choices={logChoices}
      timeZone={timeZone}
      onChanged={reread}
    >
    <TaskProvider members={logChoices.members} viewerId={logChoices.viewerId} timeZone={timeZone} onChanged={reread}>
      {layout}
      <AddPersonSheet
        client={{ id: client.id, name: client.name }}
        open={adding === "person"}
        onOpenChange={(open) => {
          if (!open) setAdding(null);
        }}
        opener={opener}
        paste={paste}
        onAdded={() => {
          setAdding(null);
          reread();
        }}
      />
      <CreateMatterSheet
        client={{ id: client.id, name: client.name, practiceArea: client.practiceArea, responsibleId: client.responsibleId }}
        attorneys={choices.attorneys}
        practices={choices.practices}
        viewerId={logChoices.viewerId}
        open={adding === "matter"}
        onOpenChange={(open) => {
          if (!open) setAdding(null);
        }}
        opener={opener}
        onCreated={() => {
          setAdding(null);
          reread();
        }}
      />
    </TaskProvider>
    </ActivityProvider>
    </RecordAnnouncer>
  );
}

/* ───────────────────────────── left: who the client is ───────────────────────────── */

function Identity({
  client,
  choices,
  timeZone,
  taskContext,
  following,
  matterCount,
  emails,
  readOnly,
  deleted,
  onChat,
  onSaved,
}: {
  client: ClientDetail;
  choices: PropertyChoices;
  timeZone: string;
  taskContext: TaskContext;
  following: boolean;
  matterCount: number;
  /** Who is writing, and whether Spector can draft for them. */
  emails: { viewerId: string; drafts: boolean };
  /** Deleted, or only theirs to view: the name stays as it is, and there's nothing to log. */
  readOnly: boolean;
  /** A deleted client's: the actions are put away until it's restored. */
  deleted: boolean;
  onChat: () => void;
  onSaved: () => void;
}) {
  const listHref = useClientListHref();
  const log = useActivityActions()?.log;
  const tasks = useTaskActions();
  const trigger = useRef<HTMLButtonElement>(null);
  const nameDef = propertyDef("client", "name");
  const rename = useInlineSave({ object: "client", id: client.id, property: "name", value: client.name, trigger, onSaved });
  useAnnounceSaved(rename.state, "name");
  const name = typeof rename.shown === "string" ? rename.shown : client.name;

  return (
    <header className="border-b border-line px-4 pt-4 pb-4">
      {/* The tab says whose record this is, renamed the moment the name is saved. */}
      <title>{tabTitle(name)}</title>
      {/* In the top bar, as a chat shows its client: back to the list as it was left. */}
      <RecordCrumbs current={name} />

      {/* As HubSpot's record: Follow, Copy link and Delete, above who the client is. */}
      {deleted ? null : (
        <div className="-mt-1.5 mb-1.5 flex justify-end">
          <RecordActionsMenu
            target={{ object: "client", id: client.id }}
            name={client.name}
            following={following}
            kept={matterCount > 0 ? { reason: "has_matters", count: matterCount } : null}
            leaveTo={listHref}
            former={{ id: client.id, status: client.status }}
            deletable={!readOnly}
            merge={readOnly ? undefined : { timeZone }}
            onChanged={onSaved}
          />
        </div>
      )}

      <div className="flex items-start gap-3">
        {client.kind === "person" ? (
          <Avatar name={name} size="xl" className="size-12! text-base!" />
        ) : (
          <Monogram name={name} className="size-12 rounded-md text-lg" />
        )}
        <div className="group/prop min-w-0 flex-1 pt-0.5">
          {readOnly ? (
            <h1 className="text-xl leading-tight font-semibold break-words text-ink">{client.name}</h1>
          ) : rename.state === "editing" ? (
            <>
              <h1 className="sr-only">{client.name}</h1>
              <TextEditor
                label="Name"
                initial={typeof rename.draft === "string" ? rename.draft : name}
                error={rename.error}
                onSave={(draft, refocus) => rename.save(draft, refocus)}
                onCancel={rename.cancel}
                inputClassName="h-8! w-full text-lg! font-semibold"
              />
            </>
          ) : (
            <div className="flex items-start gap-0.5">
              {/* A click on the name edits it, as in HubSpot; the pencil is the way in from the keyboard. */}
              <h1 onClick={rename.start} className="min-w-0 flex-1 cursor-text text-xl leading-tight font-semibold break-words text-ink">
                {name}
              </h1>
              <SaveMark state={rename.state} className="mt-1.5" />
              <IconButton ref={trigger} label="Edit name" size="xs" onClick={rename.start} className={ON_HOVER}>
                <Pencil aria-hidden />
              </IconButton>
              <PropertyHistory object="client" id={client.id} def={nameDef} choices={choices} timeZone={timeZone} className={ON_HOVER} />
            </div>
          )}
          <p className="mt-1 text-sm text-muted">
            {KIND_LABEL[client.kind]} · {STATUS_WORD[client.status]}
          </p>
          <SaveNote inline={rename} def={nameDef} choices={choices} timeZone={timeZone} className="mt-2" />
        </div>
      </div>

      {rename.conflicts ? <RenameConflicts hits={rename.conflicts} onDismiss={rename.dismissConflicts} /> : null}

      <ContactLines domain={client.domain} email={client.email} phone={client.phone} className="mt-3" />

      {/* As HubSpot's record: log what happened, or reach the client. Call opens Log call, which dials
          from the sheet; Email opens one to write in, where Spector can draft. Six share 268px, so
          each label is one short word: "New chat" beside "Meeting" read as "MeetingNew chat". */}
      {deleted ? null : (
        <div role="group" aria-label="Quick actions" className="mt-4 grid auto-cols-fr grid-flow-col gap-1">
          {readOnly ? null : (
            <>
              <QuickAction Icon={NotebookPen} label="Note" onClick={(el) => log?.("note", el)} />
              <EmailAction object="client" id={client.id} name={name} email={client.email} {...emails} />
              <QuickAction Icon={Phone} label="Call" onClick={(el) => log?.("call", el)} />
              <QuickAction Icon={ListTodo} label="Task" onClick={(el) => tasks?.create(taskContext, el)} />
              <QuickAction Icon={CalendarDays} label="Meeting" onClick={(el) => log?.("meeting", el)} />
            </>
          )}
          <QuickAction Icon={MessageSquarePlus} label="Chat" onClick={onChat} />
        </div>
      )}
    </header>
  );
}

/** A rename's conflict check, under the name: what the new name matches, listed as Create client lists it. */
function RenameConflicts({ hits, onDismiss }: { hits: ConflictHit[]; onDismiss: () => void }) {
  const count = hits.length >= 50 ? "50 or more records" : `${hits.length} ${hits.length === 1 ? "record" : "records"}`;
  return (
    <section aria-label="Conflict check" className="mt-3 rounded-md border border-line bg-surface/40 px-3 pt-2.5 pb-2">
      <p role="status" className="flex items-start gap-1.5 text-sm font-medium text-warn">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        The new name matches {count} in the conflict check
      </p>
      <ul className="mt-1.5 flex max-h-56 flex-col overflow-y-auto">
        {hits.map((h, i) => (
          <ConflictHitItem key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
        ))}
      </ul>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-xs text-muted">The audit log keeps this check with the rename.</p>
        <Button variant="link" size="sm" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </section>
  );
}

function About({
  client,
  names,
  outside,
  choices,
  custom,
  members,
  timeZone,
  readOnly,
  onSaved,
}: {
  client: ClientDetail;
  names: OtherName[];
  outside: OutsideRecord[];
  choices: PropertyChoices;
  custom: RecordCustom;
  members: Member[];
  timeZone: string;
  readOnly: boolean;
  onSaved: () => void;
}) {
  const property = (key: string, value: PropertyValue) =>
    readOnly ? (
      <ReadOnlyProperty key={key} def={propertyDef("client", key)} value={value} choices={choices} />
    ) : (
      <EditableProperty key={key} object="client" id={client.id} def={propertyDef("client", key)} value={value} choices={choices} timeZone={timeZone} onSaved={onSaved} />
    );
  const shown: [string, PropertyValue][] = [
    ["status", client.status],
    ["responsible_id", client.responsibleId],
    ["originating_id", client.originatingId],
    ["practice_area", client.practiceArea],
    ["client_since", client.clientSince],
    ["email", client.email],
    ["phone", client.phone],
    ["domain", client.domain],
    ["source", client.source],
    ...(client.kind === "organization" ? ([["industry", client.industry]] as [string, PropertyValue][]) : []),
    ["address", client.address],
    ["ai_consent", client.aiConsent],
  ];
  const shared = { object: "client" as const, id: client.id, custom, members, timeZone, readOnly, onSaved };
  return (
    <>
      <dl className="flex flex-col gap-3">
        {shown.map(([key, value]) => property(key, value))}
        <OtherNames of={{ kind: "client", id: client.id, name: client.name }} names={names} readOnly={readOnly} />
        <CustomAbout {...shared} />
        <Prop label="Created">
          <DateCell at={client.createdAt} timeZone={timeZone} />
        </Prop>
        <OutsideRecords records={outside} />
      </dl>
      <AllProperties
        {...shared}
        name={client.name}
        choices={choices}
        builtIn={[["name", client.name] as [string, PropertyValue], ...shown].map(([key, value]) => ({ def: propertyDef("client", key), value }))}
      />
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
  record: ClientRecord;
  now: string;
  timeZone: string;
  taskContext: TaskContext;
  onAllActivity: () => void;
  events: RecordEvents | null | undefined;
  onAllEvents: () => void;
}) {
  const upcomingId = useId();
  const at = new Date(now);
  const { client, upcoming } = record;
  const overdue = upcoming.filter((t) => t.dueAt && new Date(t.dueAt) < at).length;

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
        <Highlight label="Status">
          <StatusCell status={client.status} />
        </Highlight>
        <Highlight label="Open matters">
          {client.openMatters}
          {client.intakeMatters ? <span className="font-normal text-muted">, {client.intakeMatters} in intake</span> : null}
        </Highlight>
        <Highlight label="Open tasks">
          {upcoming.length}
          {overdue ? <span className="text-warn">, {overdue} overdue</span> : null}
        </Highlight>
        <Highlight label="Last activity">
          <TimeCell at={client.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />
        </Highlight>
      </dl>

      <section aria-labelledby={upcomingId}>
        <SubHeading id={upcomingId}>Upcoming</SubHeading>
        <UpcomingTasks tasks={upcoming} now={at} timeZone={timeZone} context={taskContext} empty={<Quiet>No open tasks for this client.</Quiet>} />
        {events === undefined ? null : <UpcomingEvents events={events} own={client.id} onAll={onAllEvents} />}
      </section>

      <RecentActivity
        timeline={record.timeline}
        pinned={record.pinned}
        more={record.timelineNext !== null}
        timeZone={timeZone}
        onAll={onAllActivity}
        empty="Nothing has happened with this client yet."
      />
    </div>
  );
}

function MattersTable({ matters }: { matters: MatterSummary[] }) {
  if (!matters.length) return <EmptyState title="No matters yet">This client&apos;s matters will show here once one is opened.</EmptyState>;
  return (
    <Table className="rounded-md border border-line">
      <THead>
        <tr>
          <TH>Number</TH>
          <TH>Matter</TH>
          <TH>Status</TH>
          <TH>Stage</TH>
          <TH>Lead</TH>
          <TH>Opened</TH>
        </tr>
      </THead>
      <TBody>
        {matters.map((m) => (
          <tr key={m.id}>
            <TD className="whitespace-nowrap text-ink-2 tabular-nums">{m.number}</TD>
            <TD className="font-medium">
              <Link href={`/matters/${m.id}`} className="rounded-sm text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                {m.name}
              </Link>
            </TD>
            <TD>{MATTER_STATUS[m.status]}</TD>
            <TD>{m.stage ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap">{m.leadName ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap tabular-nums">{m.openedOn ? dateOnly(m.openedOn) : <EmptyCell />}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

/* ───────────────────────────── right: connected records ───────────────────────────── */

const CARD_LIMIT = 5;

function Connected({
  record,
  clientId,
  matters,
  people,
  contacts,
  clientName,
  timeZone,
  onAllMatters,
  onAdd,
}: {
  /** The record as the server last sent it: Billing reads again with each new one. */
  record: ClientRecord;
  clientId: string;
  matters: MatterSummary[];
  people: PersonSummary[];
  contacts: ContactChanges;
  clientName: string;
  timeZone: string;
  onAllMatters: () => void;
  /** Absent on a deleted client's record: nothing is added, and contacts have no menu. */
  onAdd?: (what: "person" | "matter", from: HTMLElement) => void;
}) {
  const shown = contacts.visible(people);
  return (
    <>
      <Section title="Matters" count={matters.length} action={onAdd ? <AddButton label="Add matter" onClick={(el) => onAdd("matter", el)} /> : null}>
        {matters.length ? (
          <ul className="flex flex-col">
            {matters.slice(0, CARD_LIMIT).map((m) => (
              <li key={m.id} className="py-1.5">
                <p className="flex min-w-0 gap-1.5 text-sm">
                  <span className="shrink-0 text-muted tabular-nums">{m.number}</span>
                  <Link href={`/matters/${m.id}`} className="truncate rounded-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                    {m.name}
                  </Link>
                </p>
                <p className="text-xs text-muted">
                  {MATTER_STATUS[m.status]}
                  {m.stage ? ` · ${m.stage}` : null}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No matters yet.</p>
        )}
        {matters.length > CARD_LIMIT ? (
          <Button variant="link" size="sm" onClick={onAllMatters} className="mt-1">
            See all {matters.length} matters
          </Button>
        ) : null}
      </Section>

      <RecordDocuments kind="client" id={clientId} readOnly={!onAdd} />
      <RecordAgreements kind="client" id={clientId} readOnly={!onAdd} />
      <RecordBilling kind="client" id={clientId} record={record} />
      <ClientPortal clientId={clientId} clientName={clientName} contacts={shown} timeZone={timeZone} readOnly={!onAdd} />

      <Section title="People" count={shown.length} action={onAdd ? <AddButton label="Add person" onClick={(el) => onAdd("person", el)} /> : null}>
        {shown.length ? (
          <ul data-people-root tabIndex={-1} className="flex flex-col outline-none">
            {shown.map((p) => (
              <li key={p.id} className="group/card flex items-start gap-2.5 py-1.5">
                <Avatar name={p.name} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/clients/people/${p.id}`}
                    className="block truncate rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
                  >
                    {p.name}
                  </Link>
                  {p.title ? <p className="truncate text-xs text-muted">{p.title}</p> : null}
                  {contacts.roles(p).length ? (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {contacts.roles(p).map((r) => (
                        <Badge key={r}>{ROLE_LABEL[r]}</Badge>
                      ))}
                    </p>
                  ) : null}
                  {p.email ? (
                    <a href={`mailto:${p.email}`} className="mt-0.5 block truncate text-xs text-ink-2 hover:text-cta-ink hover:underline">
                      {p.email}
                    </a>
                  ) : null}
                </div>
                {onAdd ? <ContactMenu person={p} clientName={clientName} changes={contacts} /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No one at this client is on file yet.</p>
        )}
      </Section>
    </>
  );
}
