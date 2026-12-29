"use client";

import type { PropertyValue } from "@spector/core";
import { clsx } from "clsx";
import { CalendarDays, ListTodo, NotebookPen, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { LogChoices } from "@/server/crm/client-record";
import type { Member } from "@/server/crm/members";
import type { OtherName } from "@/server/crm/other-names";
import type { OutsideRecord } from "@/server/crm/outside-records";
import type { RecordCustom } from "@/server/crm/record-custom";
import type { PersonDetail, PersonRecord } from "@/server/crm/person-record";
import type { RecordRef } from "@/server/crm/timeline";
import { tabTitle } from "@/lib/title";
import { Avatar, Monogram, TabPanel, Tabs } from "../ui";
import { DateCell } from "./cells";
import { useListHref } from "./list-memory";
import { ActivityProvider, useActivityActions } from "./log-sheets";
import { OtherNames } from "./other-names";
import { OutsideRecords } from "./outside-records";
import { EditableProperty, propertyDef, ReadOnlyProperty, RecordAnnouncer, type PropertyChoices } from "./properties";
import { ContactLines, OPPOSED, PARTY_ROLE, Prop, STATUS_WORD, UpcomingTasks, WorkLine } from "./record-parts";
import { DeletedBanner, RecordActionsMenu } from "./record-actions";
import { RecordActivities } from "./record-activities";
import { AllProperties, CustomAbout } from "./record-custom";
import { EmailAction } from "./email-action";
import { QuickAction, Quiet, RecentActivity, RecordCrumbs, RecordFrame, Section, SubHeading } from "./record-frame";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineSubject } from "./timeline";

/*
 * A person's record, as HubSpot's contact record: who they are, how to reach them and their
 * properties on the left; what's due and what happened with them in the middle; the client they're
 * a contact at and the matters they're a party on at the right. Delete goes back to their client, or
 * to People for someone at none.
 * Someone who is a party on a matter is kept for conflict checks, so Delete says so instead.
 */

type PersonTab = "overview" | "activities";

/** A person's properties pick no one and no practice: their choices are empty. */
const NO_CHOICES: PropertyChoices = { attorneys: [], practices: [] };

export function PersonRecordView({
  record,
  custom,
  members,
  logChoices,
  followUps = false,
  now,
  timeZone,
}: {
  record: PersonRecord;
  /** The firm's own properties of people, and this person's values of them. */
  custom: RecordCustom;
  members: Member[];
  /** What Note, Call, Meeting and Task offer: the matters they can be about, and who can be mentioned. */
  logChoices: LogChoices;
  /** Whether Email opens a sheet Spector can draft in: its switch is on, and they're at a client who hasn't said no to AI use. */
  followUps?: boolean;
  now: string;
  timeZone: string;
}) {
  const [tab, setTab] = useState<PersonTab>("overview");
  const router = useRouter();
  const { person, deleted } = record;
  const readOnly = deleted !== null;
  const reread = () => router.refresh();
  const target: RecordRef = { object: "person", id: person.id };
  const taskContext: TaskContext = { target, subject: person.name, matters: logChoices.matters };

  const layout = (
    <TimelineSubject value={target}>
      <RecordFrame
        banner={deleted ? <DeletedBanner target={target} name={person.name} deleted={deleted} now={now} timeZone={timeZone} onRestored={reread} /> : null}
        identity={<Identity record={record} taskContext={taskContext} timeZone={timeZone} emails={{ viewerId: logChoices.viewerId, drafts: followUps }} readOnly={readOnly} onSaved={reread} />}
        details={
          <Section title="About this person">
            <About person={person} names={record.otherNames} outside={record.outside} hasClient={record.client !== null} custom={custom} members={members} timeZone={timeZone} readOnly={readOnly} onSaved={reread} />
          </Section>
        }
        connected={<Connected record={record} />}
      >
        <Tabs
          value={tab}
          onValueChange={setTab}
          aria-label="Person record"
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "activities", label: "Activities" },
          ]}
        >
          <TabPanel value="overview" className="pt-5">
            <Overview record={record} now={now} timeZone={timeZone} taskContext={taskContext} onAllActivity={() => setTab("activities")} />
          </TabPanel>
          <TabPanel value="activities" className="pt-5">
            <RecordActivities target={target} first={{ items: record.timeline, next: record.timelineNext }} pinned={record.pinned} members={members} timeZone={timeZone} />
          </TabPanel>
        </Tabs>
      </RecordFrame>
    </TimelineSubject>
  );

  // A deleted person's record has nothing to log or assign: no sheets, and no menus.
  if (readOnly) return <RecordAnnouncer>{layout}</RecordAnnouncer>;
  return (
    <RecordAnnouncer>
      <ActivityProvider target={target} subject={{ name: person.name, phone: person.phone }} choices={logChoices} timeZone={timeZone} onChanged={reread}>
        <TaskProvider members={logChoices.members} viewerId={logChoices.viewerId} timeZone={timeZone} onChanged={reread}>
          {layout}
        </TaskProvider>
      </ActivityProvider>
    </RecordAnnouncer>
  );
}

/* ───────────────────────────── left: who they are ───────────────────────────── */

function Identity({
  record,
  taskContext,
  timeZone,
  emails,
  readOnly,
  onSaved,
}: {
  record: PersonRecord;
  taskContext: TaskContext;
  timeZone: string;
  /** Who is writing, and whether Spector can draft for them. */
  emails: { viewerId: string; drafts: boolean };
  readOnly: boolean;
  onSaved: () => void;
}) {
  const peopleHref = useListHref("people");
  const log = useActivityActions()?.log;
  const tasks = useTaskActions();
  const { person, client, matters } = record;
  // Each matter once, however many roles they have on it.
  const partyOn = new Set(matters.map((m) => m.id)).size;

  return (
    <header className="border-b border-line px-4 pt-4 pb-4">
      {/* The tab says whose record this is; a saved name renames it as the record reads again. */}
      <title>{tabTitle(person.name)}</title>
      {/* In the top bar: back to People as it was. Their client is one click away under their name. */}
      <RecordCrumbs between={[{ href: peopleHref, label: "People" }]} current={person.name} />

      {/* As HubSpot's record: Follow, Copy link and Delete, above who they are. */}
      {readOnly ? null : (
        <div className="-mt-1.5 mb-1.5 flex justify-end">
          <RecordActionsMenu
            target={{ object: "person", id: person.id }}
            name={person.name}
            following={record.following}
            kept={partyOn ? { reason: "is_party", count: partyOn } : null}
            leaveTo={client && !client.deleted ? `/clients/${client.id}` : peopleHref}
            merge={{ timeZone }}
            onChanged={onSaved}
          />
        </div>
      )}

      <div className="flex items-start gap-3">
        <Avatar name={person.name} size="xl" className="size-12! text-base!" />
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="text-xl leading-tight font-semibold break-words text-ink">{person.name}</h1>
          <WorkLine title={person.title} client={client} company={person.company} className="mt-1" />
        </div>
      </div>

      <ContactLines email={person.email} phone={person.phone} className="mt-3" />

      {/* As HubSpot's contact: log what happened with them, or reach them. Call opens Log call, which
          dials from the sheet; Email opens one to write in, where Spector can draft. */}
      {readOnly ? null : (
        <div role="group" aria-label="Quick actions" className="mt-4 grid auto-cols-fr grid-flow-col gap-1">
          <QuickAction Icon={NotebookPen} label="Note" onClick={(el) => log?.("note", el)} />
          <EmailAction object="person" id={person.id} name={person.name} email={person.email} {...emails} />
          <QuickAction Icon={Phone} label="Call" onClick={(el) => log?.("call", el)} />
          <QuickAction Icon={ListTodo} label="Task" onClick={(el) => tasks?.create(taskContext, el)} />
          <QuickAction Icon={CalendarDays} label="Meeting" onClick={(el) => log?.("meeting", el)} />
        </div>
      )}
    </header>
  );
}

function About({
  person,
  names,
  outside,
  hasClient,
  custom,
  members,
  timeZone,
  readOnly,
  onSaved,
}: {
  person: PersonDetail;
  names: OtherName[];
  outside: OutsideRecord[];
  /** Contact roles are roles at a client: someone at none has none to set. */
  hasClient: boolean;
  custom: RecordCustom;
  members: Member[];
  timeZone: string;
  readOnly: boolean;
  onSaved: () => void;
}) {
  const property = (key: string, value: PropertyValue) =>
    readOnly ? (
      <ReadOnlyProperty key={key} def={propertyDef("person", key)} value={value} choices={NO_CHOICES} />
    ) : (
      <EditableProperty key={key} object="person" id={person.id} def={propertyDef("person", key)} value={value} choices={NO_CHOICES} timeZone={timeZone} onSaved={onSaved} />
    );
  const shown: [string, PropertyValue][] = [
    ["first_name", person.firstName],
    ["last_name", person.lastName],
    ["email", person.email],
    ["phone", person.phone],
    ["title", person.title],
    ["company", person.company],
    ...(hasClient ? ([["client_roles", person.roles]] as [string, PropertyValue][]) : []),
  ];
  const shared = { object: "person" as const, id: person.id, custom, members, timeZone, readOnly, onSaved };
  return (
    <>
      <dl className="flex flex-col gap-3">
        {shown.map(([key, value]) => property(key, value))}
        <OtherNames of={{ kind: "person", id: person.id, name: person.name }} names={names} readOnly={readOnly} />
        <CustomAbout {...shared} />
        <Prop label="Created">
          <DateCell at={person.createdAt} timeZone={timeZone} />
        </Prop>
        <OutsideRecords records={outside} />
      </dl>
      <AllProperties {...shared} name={person.name} choices={NO_CHOICES} builtIn={shown.map(([key, value]) => ({ def: propertyDef("person", key), value }))} />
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
}: {
  record: PersonRecord;
  now: string;
  timeZone: string;
  taskContext: TaskContext;
  onAllActivity: () => void;
}) {
  const upcomingId = useId();
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby={upcomingId}>
        <SubHeading id={upcomingId}>Upcoming</SubHeading>
        <UpcomingTasks tasks={record.upcoming} now={new Date(now)} timeZone={timeZone} context={taskContext} empty={<Quiet>No open tasks for this person.</Quiet>} />
      </section>
      <RecentActivity
        timeline={record.timeline}
        pinned={record.pinned}
        more={record.timelineNext !== null}
        timeZone={timeZone}
        onAll={onAllActivity}
        empty="Nothing has happened with this person yet."
      />
    </div>
  );
}

/* ───────────────────────────── right: their client and matters ───────────────────────────── */

function Connected({ record }: { record: PersonRecord }) {
  const { client, matters } = record;
  return (
    <>
      <Section title="Client">
        {client ? (
          <div className="flex items-start gap-2.5 py-1.5">
            <Monogram name={client.name} className="mt-0.5 size-7 shrink-0 rounded-sm text-xs" />
            <div className="min-w-0 flex-1">
              <Link
                href={`/clients/${client.id}`}
                className="block truncate rounded-sm text-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2"
              >
                {client.name}
              </Link>
              <p className="text-xs text-muted">{client.deleted ? "Deleted" : STATUS_WORD[client.status]}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">Not a contact at any client.</p>
        )}
      </Section>

      <Section title="Matters" count={matters.length}>
        {matters.length ? (
          <ul className="flex flex-col">
            {matters.map((m) => (
              <li key={`${m.id}:${m.role}`} className="py-1.5">
                <p className="flex min-w-0 gap-1.5 text-sm">
                  <span className="shrink-0 text-muted tabular-nums">{m.number}</span>
                  <Link href={`/matters/${m.id}`} className="truncate rounded-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                    {m.name}
                  </Link>
                </p>
                {/* The other side of a matter is marked, as the conflict check marks it. */}
                <p className={clsx("text-xs", OPPOSED.has(m.role) ? "font-medium text-warn" : "text-muted")}>{PARTY_ROLE[m.role]}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Not a party on any matter.</p>
        )}
      </Section>
    </>
  );
}
