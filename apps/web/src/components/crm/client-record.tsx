"use client";

import { clsx } from "clsx";
import type { PropertyValue } from "@specter/core";
import { CalendarDays, ChevronDown, ListTodo, Mail, MessageSquarePlus, NotebookPen, Pencil, Phone, Plus, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import type { ClientDetail, ClientRecord, LogChoices, MatterSummary, PersonSummary } from "@/server/crm/client-record";
import type { ConflictHit } from "@/server/crm/conflicts";
import type { Member } from "@/server/crm/members";
import { tabTitle } from "@/lib/title";
import { ProductLogo } from "../brand/logos";
import { AddPersonSheet } from "./add-person";
import { ContactMenu, useContactChanges, type ContactChanges } from "./contact-menu";
import { CreateMatterSheet } from "./create-matter-sheet";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Avatar, Badge, Button, buttonClass, EmptyState, IconButton, Monogram, Skeleton, TBody, TD, TH, THead, Table, TabPanel, Tabs, Tip } from "../ui";
import { DateCell, EmptyCell, StatusCell, TimeCell } from "./cells";
import { ConflictHitItem } from "./conflict-hits";
import { TextEditor, useInlineSave } from "./inline-edit";
import { useClientListHref } from "./list-memory";
import { ActivityProvider, itemKey, useActivityActions } from "./log-sheets";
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
import { ContactLines, dateOnly, isPinned, KIND_LABEL, MATTER_STATUS, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTasks } from "./record-parts";
import { ClientActionsMenu, DeletedBanner } from "./record-actions";
import { RecordActivities } from "./record-activities";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineCard } from "./timeline";

/*
 * A client's record, modeled on HubSpot's: who the client is and their properties on the left,
 * what is due and what has happened in the middle, their matters and people on the right. From
 * 1024px the left column and the middle scroll on their own; from 1440px the connected records get
 * their own column, and below that they sit under About. A deleted client's record says so across
 * the top, with Restore, and nothing in it can be changed until it's restored.
 */

type RecordTab = "overview" | "activities" | "matters";

export function ClientRecordView({
  record,
  members,
  choices,
  logChoices,
  now,
  timeZone,
}: {
  record: ClientRecord;
  members: Member[];
  /** Who can be picked as an attorney, and the firm's practice areas. */
  choices: Omit<PropertyChoices, "names">;
  /** What Note, Call and Meeting offer: the client's matters and people, and who can be mentioned. */
  logChoices: LogChoices;
  now: string;
  timeZone: string;
}) {
  const [tab, setTab] = useState<RecordTab>("overview");
  const router = useRouter();
  const { client, matters, people } = record;
  const readOnly = client.deleted !== null;
  // A saved property can change the rest of the record (a new client gets a Client since date): read it again.
  const reread = () => router.refresh();
  // The cards show in two places (beside the record from 1440px, under About below it), so what
  // they open, and their contacts' changes, belong to the record.
  const [adding, setAdding] = useState<"person" | "matter" | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const contacts = useContactChanges({ id: client.id, name: client.name }, people, reread);
  const connected = (
    <Connected
      matters={matters}
      people={people}
      contacts={contacts}
      clientName={client.name}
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
    <div className="flex min-h-0 flex-1 flex-col">
    {readOnly ? <DeletedBanner client={client} now={now} timeZone={timeZone} onRestored={reread} /> : null}
    <div className="scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <div className="scroll-quiet shrink-0 border-line lg:w-[300px] lg:overflow-y-auto lg:border-r">
        <Identity
          client={client}
          choices={known}
          timeZone={timeZone}
          taskContext={taskContext}
          following={record.following}
          matterCount={matters.length}
          readOnly={readOnly}
          onSaved={reread}
        />
        <Section title="About this client">
          <About client={client} choices={known} timeZone={timeZone} readOnly={readOnly} onSaved={reread} />
        </Section>
        <div className="min-[1440px]:hidden">{connected}</div>
      </div>

      <div className="scroll-quiet @container min-w-0 flex-1 px-4 pt-2 pb-10 md:px-6 lg:overflow-y-auto">
        <Tabs
          value={tab}
          onValueChange={setTab}
          aria-label="Client record"
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "activities", label: "Activities" },
            { value: "matters", label: "Matters", count: matters.length },
          ]}
        >
          <TabPanel value="overview" className="pt-5">
            <Overview record={record} now={now} timeZone={timeZone} taskContext={taskContext} onAllActivity={() => setTab("activities")} />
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
          <TabPanel value="matters" className="pt-5">
            <MattersTable matters={matters} />
          </TabPanel>
        </Tabs>
      </div>

      <div className="scroll-quiet hidden w-[300px] shrink-0 overflow-y-auto border-l border-line min-[1440px]:block">{connected}</div>
    </div>
    </div>
  );

  // A deleted client's record has nothing to log, assign or add to: no sheets, and no menus.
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
        onAdded={() => {
          setAdding(null);
          reread();
        }}
      />
      <CreateMatterSheet
        client={{ id: client.id, name: client.name, practiceArea: client.practiceArea, responsibleId: client.responsibleId }}
        numbers={[...matters].sort((a, b) => a.openedOn.localeCompare(b.openedOn) || a.number.localeCompare(b.number)).map((m) => m.number)}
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
  readOnly,
  onSaved,
}: {
  client: ClientDetail;
  choices: PropertyChoices;
  timeZone: string;
  taskContext: TaskContext;
  following: boolean;
  matterCount: number;
  /** A deleted client's: the name and the actions are put away until it's restored. */
  readOnly: boolean;
  onSaved: () => void;
}) {
  const listHref = useClientListHref();
  const { startChat } = useShell();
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
      <TopBarCrumbs>
        <li className="shrink-0">
          <Link href={listHref} className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
            <ProductLogo product="clients" size={16} />
            Clients
          </Link>
        </li>
        <li aria-hidden className="text-muted">
          /
        </li>
        <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
          {name}
        </li>
      </TopBarCrumbs>

      {/* As HubSpot's record: Follow, Copy link and Delete, above who the client is. */}
      {readOnly ? null : (
        <div className="-mt-1.5 mb-1.5 flex justify-end">
          <ClientActionsMenu client={client} following={following} matterCount={matterCount} onChanged={onSaved} />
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
                initial={name}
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

      <ContactLines client={client} className="mt-3" />

      {/* As HubSpot's record: log what happened, or reach the client. Call opens Log call, which dials
          from the sheet; Email stays a mail link until Messages can write one. Six share 268px, so
          each label is one short word: "New chat" beside "Meeting" read as "MeetingNew chat". */}
      {readOnly ? null : (
        <div role="group" aria-label="Quick actions" className="mt-4 grid auto-cols-fr grid-flow-col gap-1">
          <QuickAction Icon={NotebookPen} label="Note" onClick={(el) => log?.("note", el)} />
          <QuickAction Icon={Mail} label="Email" href={client.email ? `mailto:${client.email}` : undefined} unavailable="No email on file" />
          <QuickAction Icon={Phone} label="Call" onClick={(el) => log?.("call", el)} />
          <QuickAction Icon={ListTodo} label="Task" onClick={(el) => tasks?.create(taskContext, el)} />
          <QuickAction Icon={CalendarDays} label="Meeting" onClick={(el) => log?.("meeting", el)} />
          <QuickAction Icon={MessageSquarePlus} label="Chat" onClick={() => startChat("", [{ kind: "client", id: client.id, label: client.name }])} />
        </div>
      )}
    </header>
  );
}

function QuickAction({
  Icon,
  label,
  href,
  onClick,
  unavailable,
}: {
  Icon: LucideIcon;
  label: string;
  href?: string;
  /** Given the button, so a sheet it opens can hand the keyboard back to it. */
  onClick?: (button: HTMLButtonElement) => void;
  unavailable?: string;
}) {
  const body = (
    <>
      <span className="flex size-9 items-center justify-center rounded-md border border-line bg-paper text-ink-2 shadow-xs transition-colors group-hover:border-line-strong group-hover:bg-surface group-hover:text-ink [&>svg]:size-4">
        <Icon aria-hidden />
      </span>
      <span className="text-[11px] leading-4 whitespace-nowrap text-ink-2">{label}</span>
    </>
  );
  const shape = "group flex min-w-0 flex-col items-center gap-1 rounded-md py-1";
  if (href) {
    return (
      <a href={href} className={shape}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={(e) => onClick(e.currentTarget)} className={shape}>
        {body}
      </button>
    );
  }
  // Present but not possible: it says why, rather than vanishing.
  return (
    <Tip label={unavailable} side="bottom">
      <button type="button" aria-disabled="true" className={clsx(shape, "cursor-not-allowed opacity-50")}>
        {body}
      </button>
    </Tip>
  );
}

/** A part of a record's side column, opened or folded from its heading, as in HubSpot; `action` sits beside it (+ Add). */
function Section({ title, count, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(true);
  return (
    <section aria-labelledby={`${id}-heading`} className="border-b border-line px-4 py-3">
      <div className="flex items-center gap-1">
        <h2 id={`${id}-heading`} className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={() => setOpen(!open)}
            className={clsx(
              "-ml-1.5 flex items-center gap-1.5 rounded-sm py-1 pr-1.5 pl-1.5 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface",
              action ? "w-[calc(100%+0.375rem)]" : "-mr-1.5 w-[calc(100%+0.75rem)]",
            )}
          >
            <ChevronDown aria-hidden className={clsx("size-4 shrink-0 text-icon transition-transform duration-[var(--dur-fast)]", !open && "-rotate-90")} />
            {title}
            {count !== undefined ? <span className="text-xs font-normal text-muted tabular-nums"> {count}</span> : null}
          </button>
        </h2>
        {action}
      </div>
      <div id={`${id}-body`} hidden={!open} className="pt-2">
        {children}
      </div>
    </section>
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
  choices,
  timeZone,
  readOnly,
  onSaved,
}: {
  client: ClientDetail;
  choices: PropertyChoices;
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
  return (
    <dl className="flex flex-col gap-3">
      {property("status", client.status)}
      {property("responsible_id", client.responsibleId)}
      {property("originating_id", client.originatingId)}
      {property("practice_area", client.practiceArea)}
      {property("client_since", client.clientSince)}
      {property("email", client.email)}
      {property("phone", client.phone)}
      {property("domain", client.domain)}
      {property("source", client.source)}
      {client.kind === "organization" ? property("industry", client.industry) : null}
      {property("address", client.address)}
      {property("ai_consent", client.aiConsent)}
      <Prop label="Created">
        <DateCell at={client.createdAt} timeZone={timeZone} />
      </Prop>
    </dl>
  );
}

/* ───────────────────────────── middle: what's due and what happened ───────────────────────────── */

function Highlight({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line px-3 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function SubHeading({ id, children, action }: { id?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 id={id} className="text-sm font-semibold text-ink">
        {children}
      </h2>
      {action}
    </div>
  );
}

function Overview({
  record,
  now,
  timeZone,
  taskContext,
  onAllActivity,
}: {
  record: ClientRecord;
  now: string;
  timeZone: string;
  taskContext: TaskContext;
  onAllActivity: () => void;
}) {
  const upcomingId = useId();
  const at = new Date(now);
  const { client, upcoming, timeline, pinned } = record;
  const hidden = useActivityActions()?.hidden;
  const overdue = upcoming.filter((t) => t.dueAt && new Date(t.dueAt) < at).length;
  const recent = timeline.filter((i) => !isPinned(i) && !hidden?.has(itemKey(i))).slice(0, 3);
  const shown = pinned && !hidden?.has(itemKey(pinned)) ? [pinned, ...recent] : recent;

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
        <UpcomingTasks
          tasks={upcoming}
          now={at}
          timeZone={timeZone}
          context={taskContext}
          empty={<p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">No open tasks for this client.</p>}
        />
      </section>

      <div>
        <SubHeading
          action={
            record.timelineNext || timeline.length > recent.length + (pinned ? 1 : 0) ? (
              <Button variant="link" size="sm" onClick={onAllActivity}>
                See all activity
              </Button>
            ) : null
          }
        >
          Recent activity
        </SubHeading>
        <div data-timeline-root tabIndex={-1} className="flex flex-col gap-2 outline-none">
          {shown.length ? (
            shown.map((item) => <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />)
          ) : (
            <p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Nothing has happened with this client yet.</p>
          )}
        </div>
      </div>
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
            <TD className="font-medium">{m.name}</TD>
            <TD>{MATTER_STATUS[m.status]}</TD>
            <TD>{m.stage ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap">{m.leadName ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap tabular-nums">{dateOnly(m.openedOn)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

/* ───────────────────────────── right: connected records ───────────────────────────── */

const CARD_LIMIT = 5;

function Connected({
  matters,
  people,
  contacts,
  clientName,
  onAllMatters,
  onAdd,
}: {
  matters: MatterSummary[];
  people: PersonSummary[];
  contacts: ContactChanges;
  clientName: string;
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
                  <span className="truncate text-ink">{m.name}</span>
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

      <Section title="People" count={shown.length} action={onAdd ? <AddButton label="Add person" onClick={(el) => onAdd("person", el)} /> : null}>
        {shown.length ? (
          <ul data-people-root tabIndex={-1} className="flex flex-col outline-none">
            {shown.map((p) => (
              <li key={p.id} className="group/card flex items-start gap-2.5 py-1.5">
                <Avatar name={p.name} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{p.name}</p>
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

/** A card's + Add, as in HubSpot: "Add" on screen, what it adds for a screen reader. */
function AddButton({ label, onClick }: { label: string; onClick: (button: HTMLButtonElement) => void }) {
  return (
    <Button variant="ghost" size="xs" aria-label={label} onClick={(e) => onClick(e.currentTarget)} className="shrink-0">
      <Plus aria-hidden />
      Add
    </Button>
  );
}

/* ───────────────────────────── loading and not found ───────────────────────────── */

/** The record's shape while it loads. */
export function ClientRecordSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div className="shrink-0 border-line px-4 pt-4 lg:w-[300px] lg:border-r">
        <Skeleton className="h-4 w-16" />
        <div className="mt-5 flex items-start gap-3">
          <Skeleton className="size-12 rounded-md" />
          <div className="flex-1 pt-1">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="mt-2 h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="mt-4 h-3.5 w-44" />
        <Skeleton className="mt-2 h-3.5 w-32" />
        <div className="mt-5 flex gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="size-9 rounded-md" />
          ))}
        </div>
        <div className="mt-6 flex flex-col gap-4 border-t border-line pt-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-1.5 h-4 w-36" />
            </div>
          ))}
        </div>
      </div>
      <div className="min-w-0 flex-1 px-4 pt-3 md:px-6">
        <div className="flex gap-5 border-b border-line pb-3">
          {["w-16", "w-16", "w-14"].map((w, i) => (
            <Skeleton key={i} className={clsx("h-4", w)} />
          ))}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-md" />
          ))}
        </div>
        <Skeleton className="mt-8 h-4 w-24" />
        <Skeleton className="mt-3 h-24 rounded-md" />
        <Skeleton className="mt-8 h-4 w-28" />
        <Skeleton className="mt-3 h-28 rounded-md" />
      </div>
    </div>
  );
}

/** Where a record that isn't there sends you: back to the list as you left it. */
export function BackToClients() {
  const listHref = useClientListHref();
  return (
    <Link href={listHref} className={buttonClass("secondary")}>
      Back to clients
    </Link>
  );
}

/** When the record couldn't be read: what happened, and a way to try again. */
export function ClientRecordLoadError() {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Couldn&apos;t load this client</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">The record didn&apos;t load. Try again in a moment.</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => router.refresh()}>
          Try again
        </Button>
        <BackToClients />
      </div>
    </div>
  );
}
