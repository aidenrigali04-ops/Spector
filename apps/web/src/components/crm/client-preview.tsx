"use client";

import { ListTodo, MessageSquarePlus, NotebookPen, Phone } from "lucide-react";
import Link from "next/link";
import type { ClientSummary } from "@/server/crm/client-record";
import { useShell } from "../shell/shell-context";
import { Avatar, Badge, Button, Monogram } from "../ui";
import { EmptyCell, TimeCell } from "./cells";
import { FormWaiting, SendFormButton } from "./intake-form-link";
import { ActivityProvider, itemKey, useActivityActions } from "./log-sheets";
import { Consent, ContactLines, dateOnly, KIND_LABEL, MATTER_STATUS, PersonValue, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTasks } from "./record-parts";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineCard } from "./timeline";
import { Block, Empty, more, OpenRecordLink, PreviewLoad } from "./preview-parts";
import { summaryStore } from "./summary-store";

/*
 * A client beside the list, as HubSpot's record preview: who they are, how to reach them, the facts
 * a lawyer checks first, then what's due, their matters and people, and the latest activity. Open
 * record goes to the whole record. The summary is read from /api/crm/clients/[id] as the signed-in
 * person; one seen before in this tab shows at once and refreshes each time the preview opens.
 */

const clients = summaryStore<ClientSummary>((id) => `/api/crm/clients/${encodeURIComponent(id)}`);

export function ClientPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = clients.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="client" onRetry={() => clients.retry(id)}>
      {(summary) => <Summary summary={summary} nonce={nonce} />}
    </PreviewLoad>
  );
}

function Summary({ summary, nonce }: { summary: ClientSummary; nonce: number }) {
  const { client } = summary;
  return (
    <ActivityProvider
      target={{ object: "client", id: client.id }}
      subject={{ name: client.name, phone: client.phone }}
      choices={summary.choices}
      timeZone={summary.timeZone}
      // The list beside it keeps its rows where they are; the preview reads itself again.
      onChanged={() => clients.reread(client.id)}
    >
      <TaskProvider members={summary.choices.members} viewerId={summary.choices.viewerId} timeZone={summary.timeZone} onChanged={() => clients.reread(client.id)}>
        <SummaryBody summary={summary} nonce={nonce} />
      </TaskProvider>
    </ActivityProvider>
  );
}

function SummaryBody({ summary, nonce }: { summary: ClientSummary; nonce: number }) {
  const { startChat } = useShell();
  const actions = useActivityActions();
  const tasks = useTaskActions();
  const { client, timeZone } = summary;
  const taskContext: TaskContext = { target: { object: "client", id: client.id }, subject: client.name, matters: summary.choices.matters };
  const now = new Date(summary.asOf);
  const record = `/clients/${client.id}`;
  const recent = summary.recent.filter((i) => !actions?.hidden.has(itemKey(i)));

  return (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      <div>
        <header className="flex items-start gap-3">
          {client.kind === "person" ? (
            <Avatar name={client.name} size="lg" className="size-10! text-sm!" />
          ) : (
            <Monogram name={client.name} className="size-10 rounded-md text-base" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-tight font-semibold break-words text-ink">{client.name}</h2>
            <p className="mt-0.5 text-sm text-muted">
              {KIND_LABEL[client.kind]} · {STATUS_WORD[client.status]}
            </p>
          </div>
        </header>
        <ContactLines domain={client.domain} email={client.email} phone={client.phone} className="mt-3" />
        <div className="mt-4 flex flex-wrap gap-2">
          <OpenRecordLink href={record} />
          <SendFormButton client={client} nonce={nonce} />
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
          <Button size="sm" onClick={() => startChat("", [{ kind: "client", id: client.id, label: client.name }])}>
            <MessageSquarePlus aria-hidden />
            New chat
          </Button>
        </div>
      </div>

      <FormWaiting client={client} nonce={nonce} timeZone={timeZone} />

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <Prop label="Responsible attorney">
          <PersonValue name={client.responsibleName} empty="Unassigned" />
        </Prop>
        <Prop label="Practice area">{client.practiceArea ?? <EmptyCell />}</Prop>
        <Prop label="Client since">{client.clientSince ? dateOnly(client.clientSince) : <EmptyCell />}</Prop>
        <Prop label="Last activity">
          <TimeCell at={client.lastActivityAt} now={now} timeZone={timeZone} empty="No activity" />
        </Prop>
        <Prop label="AI use" className="col-span-2">
          <Consent value={client.aiConsent} />
        </Prop>
      </dl>

      <Block title="Upcoming" count={summary.upcomingCount} more={more(summary.upcomingCount, summary.upcoming.length, "open tasks", record)}>
        <UpcomingTasks tasks={summary.upcoming} now={now} timeZone={timeZone} context={taskContext} empty={<Empty>No open tasks.</Empty>} />
      </Block>

      <Block title="Matters" count={summary.matterCount} more={more(summary.matterCount, summary.matters.length, "matters", record)}>
        {summary.matters.length ? (
          <ul className="flex flex-col">
            {summary.matters.map((m) => (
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
          <Empty>No matters yet.</Empty>
        )}
      </Block>

      <Block title="People" count={summary.peopleCount} more={more(summary.peopleCount, summary.people.length, "people", record)}>
        {summary.people.length ? (
          <ul className="flex flex-col">
            {summary.people.map((p) => (
              <li key={p.id} className="flex items-start gap-2.5 py-1.5">
                <Avatar name={p.name} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">
                    <Link href={`/clients/people/${p.id}`} className="rounded-sm font-medium hover:text-cta-ink hover:underline hover:underline-offset-2">
                      {p.name}
                    </Link>
                    {p.title ? <span className="text-muted"> · {p.title}</span> : null}
                  </p>
                  {p.roles.length ? (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {p.roles.map((r) => (
                        <Badge key={r}>{ROLE_LABEL[r]}</Badge>
                      ))}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No one at this client is on file yet.</Empty>
        )}
      </Block>

      <Block title="Recent activity">
        <div data-timeline-root tabIndex={-1} className="flex flex-col gap-2 outline-none">
          {recent.length ? (
            recent.map((item) => <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />)
          ) : (
            <Empty>Nothing has happened with this client yet.</Empty>
          )}
        </div>
      </Block>
    </div>
  );
}
