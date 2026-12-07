"use client";

import { clsx } from "clsx";
import { ListTodo, MessageSquarePlus, NotebookPen, Phone } from "lucide-react";
import Link from "next/link";
import type { PersonSummary } from "@/server/crm/people";
import type { RecordRef } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { Avatar, Badge, Button, buttonClass } from "../ui";
import { DateCell, EmptyCell, TimeCell } from "./cells";
import { ActivityProvider, itemKey, useActivityActions } from "./log-sheets";
import { Block, Empty, more, PreviewLoad } from "./preview-parts";
import { ContactLines, OPPOSED, PARTY_ROLE, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTasks, WorkLine } from "./record-parts";
import { summaryStore } from "./summary-store";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineCard, TimelineSubject } from "./timeline";

/*
 * A person beside People, as HubSpot's contact preview: who they are and how to reach them, the
 * client they're at and their roles there, then what's due, the matters they're a party on and the
 * latest activity. Open record goes to the whole record. Read from /api/crm/people/[id] as the
 * signed-in person; one seen before in this tab shows at once and refreshes each time it opens.
 */

const people = summaryStore<PersonSummary>((id) => `/api/crm/people/${encodeURIComponent(id)}`);

export function PersonPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = people.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="person" onRetry={() => people.retry(id)}>
      {(summary) => <Summary summary={summary} />}
    </PreviewLoad>
  );
}

function Summary({ summary }: { summary: PersonSummary }) {
  const { person } = summary;
  const target: RecordRef = { object: "person", id: person.id };
  return (
    <TimelineSubject value={target}>
      <ActivityProvider
        target={target}
        subject={{ name: person.name, phone: person.phone }}
        choices={summary.choices}
        timeZone={summary.timeZone}
        // The list beside it keeps its rows where they are; the preview reads itself again.
        onChanged={() => people.reread(person.id)}
      >
        <TaskProvider members={summary.choices.members} viewerId={summary.choices.viewerId} timeZone={summary.timeZone} onChanged={() => people.reread(person.id)}>
          <SummaryBody summary={summary} />
        </TaskProvider>
      </ActivityProvider>
    </TimelineSubject>
  );
}

function SummaryBody({ summary }: { summary: PersonSummary }) {
  const { startChat } = useShell();
  const actions = useActivityActions();
  const tasks = useTaskActions();
  const { person, client, timeZone } = summary;
  const taskContext: TaskContext = { target: { object: "person", id: person.id }, subject: person.name, matters: summary.choices.matters };
  const now = new Date(summary.asOf);
  const record = `/clients/people/${person.id}`;
  const recent = summary.recent.filter((i) => !actions?.hidden.has(itemKey(i)));

  return (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      <div>
        <header className="flex items-start gap-3">
          <Avatar name={person.name} size="lg" className="size-10! text-sm!" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-semibold break-words text-ink">{person.name}</h2>
            <WorkLine title={person.title} client={client} company={person.company} linked={false} className="mt-0.5" />
          </div>
        </header>
        <ContactLines email={person.email} phone={person.phone} className="mt-3" />
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={record} className={buttonClass("primary", "sm")}>
            Open record
          </Link>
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
          <Button size="sm" onClick={() => startChat("", [{ kind: "person", id: person.id, label: person.name }])}>
            <MessageSquarePlus aria-hidden />
            New chat
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <Prop label="Client" className="col-span-2">
          {client ? (
            <span className="flex min-w-0 items-baseline gap-1.5">
              <Link href={`/clients/${client.id}`} className="truncate rounded-sm font-medium text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
                {client.name}
              </Link>
              <span className="shrink-0 text-xs text-muted">{client.deleted ? "Deleted" : STATUS_WORD[client.status]}</span>
            </span>
          ) : (
            <span className="text-muted">Not a contact at any client.</span>
          )}
        </Prop>
        {client ? (
          <Prop label="Contact roles" className="col-span-2">
            {person.roles.length ? (
              <span className="flex flex-wrap gap-1">
                {person.roles.map((r) => (
                  <Badge key={r}>{ROLE_LABEL[r]}</Badge>
                ))}
              </span>
            ) : (
              <EmptyCell />
            )}
          </Prop>
        ) : null}
        <Prop label="Last activity">
          <TimeCell at={person.lastActivityAt} now={now} timeZone={timeZone} empty="No activity" />
        </Prop>
        <Prop label="Created">
          <DateCell at={person.createdAt} timeZone={timeZone} />
        </Prop>
      </dl>

      <Block title="Upcoming" count={summary.upcomingCount} more={more(summary.upcomingCount, summary.upcoming.length, "open tasks", record)}>
        <UpcomingTasks tasks={summary.upcoming} now={now} timeZone={timeZone} context={taskContext} empty={<Empty>No open tasks.</Empty>} />
      </Block>

      <Block title="Matters" count={summary.matterCount} more={more(summary.matterCount, summary.matters.length, "matters", record)}>
        {summary.matters.length ? (
          <ul className="flex flex-col">
            {summary.matters.map((m) => (
              <li key={`${m.id}:${m.role}`} className="py-1.5">
                <p className="flex min-w-0 gap-1.5 text-sm">
                  <span className="shrink-0 text-muted tabular-nums">{m.number}</span>
                  <span className="truncate text-ink">{m.name}</span>
                </p>
                {/* The other side of a matter is marked, as the conflict check marks it. */}
                <p className={clsx("text-xs", OPPOSED.has(m.role) ? "font-medium text-warn" : "text-muted")}>{PARTY_ROLE[m.role]}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Not a party on any matter.</Empty>
        )}
      </Block>

      <Block title="Recent activity">
        <div data-timeline-root tabIndex={-1} className="flex flex-col gap-2 outline-none">
          {recent.length ? (
            recent.map((item) => <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />)
          ) : (
            <Empty>Nothing has happened with this person yet.</Empty>
          )}
        </div>
      </Block>
    </div>
  );
}
