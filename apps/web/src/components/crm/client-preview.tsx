"use client";

import { ListTodo, MessageSquarePlus, NotebookPen, Phone } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useSyncExternalStore } from "react";
import type { ClientSummary } from "@/server/crm/client-record";
import { useShell } from "../shell/shell-context";
import { Avatar, Badge, Button, buttonClass, Monogram, Skeleton } from "../ui";
import { EmptyCell, TimeCell } from "./cells";
import { ActivityProvider, itemKey, useActivityActions } from "./log-sheets";
import { Consent, ContactLines, dateOnly, KIND_LABEL, MATTER_STATUS, PersonValue, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTasks } from "./record-parts";
import { TaskProvider, useTaskActions, type TaskContext } from "./task-sheet";
import { TimelineCard } from "./timeline";

/*
 * A client beside the list, as HubSpot's record preview: who they are, how to reach them, the facts
 * a lawyer checks first, then what's due, their matters and people, and the latest activity. Open
 * record goes to the whole record. The summary is read from /api/crm/clients/[id] as the signed-in
 * person; one seen before in this tab shows at once and refreshes each time the preview opens.
 */

type Loaded =
  | { state: "found"; summary: ClientSummary }
  | { state: "missing" }
  | { state: "signed-out" }
  | { state: "failed" };

/** Summaries read in this tab, newest last. Signing out reloads the page, which clears them. */
const loaded = new Map<string, Loaded>();
const KEEP = 50;
const reading = new Set<string>();
/** Asked for again while a read was on its way: that read may predate a change. */
const again = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function settle(id: string, next: Loaded | undefined) {
  if (next) {
    loaded.delete(id);
    loaded.set(id, next);
    if (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!);
  } else {
    loaded.delete(id);
  }
  for (const listener of listeners) listener();
}

async function fetchSummary(id: string): Promise<Loaded> {
  try {
    const res = await fetch(`/api/crm/clients/${encodeURIComponent(id)}`, { cache: "no-store", headers: { accept: "application/json" } });
    if (res.ok) return { state: "found", summary: (await res.json()) as ClientSummary };
    if (res.status === 404) return { state: "missing" };
    if (res.status === 401) return { state: "signed-out" };
  } catch {
    // Offline, or the server went away: the same as an error answer.
  }
  return { state: "failed" };
}

function read(id: string) {
  if (reading.has(id)) return;
  reading.add(id);
  void fetchSummary(id).then((next) => {
    reading.delete(id);
    // A refresh that fails keeps the summary already on screen.
    if (!(next.state === "failed" && loaded.get(id)?.state === "found")) settle(id, next);
    if (again.delete(id)) read(id);
  });
}

/** Reads a summary again after something changed on the client. */
function reread(id: string) {
  if (reading.has(id)) again.add(id);
  else read(id);
}

/** The client's summary: undefined while the first read is on its way. Each new `nonce` refreshes it. */
function useClientSummary(id: string, nonce: number): Loaded | undefined {
  const current = useSyncExternalStore(subscribe, () => loaded.get(id), () => undefined);
  useEffect(() => {
    read(id);
  }, [id, nonce]);
  return current;
}

export function ClientPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = useClientSummary(id, nonce);
  if (!current) return <PreviewSkeleton />;
  switch (current.state) {
    case "found":
      return <Summary summary={current.summary} />;
    case "missing":
      return <Notice>This record was removed, or you no longer have access to it.</Notice>;
    case "signed-out":
      return (
        // Reloading the page takes the sign-in route, and brings you back here after.
        <Notice action={<Button onClick={() => window.location.reload()}>Sign in again</Button>}>Your session ended. Sign in again to see this client.</Notice>
      );
    case "failed":
      return (
        <Notice
          action={
            <Button
              onClick={() => {
                settle(id, undefined);
                read(id);
              }}
            >
              Try again
            </Button>
          }
        >
          Couldn&apos;t load this client.
        </Notice>
      );
  }
}

function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <p className="text-sm text-muted">{children}</p>
      {action}
    </div>
  );
}

function Summary({ summary }: { summary: ClientSummary }) {
  const { client } = summary;
  return (
    <ActivityProvider
      target={{ object: "client", id: client.id }}
      subject={{ name: client.name, phone: client.phone }}
      choices={summary.choices}
      timeZone={summary.timeZone}
      // The list beside it keeps its rows where they are; the preview reads itself again.
      onChanged={() => reread(client.id)}
    >
      <TaskProvider members={summary.choices.members} viewerId={summary.choices.viewerId} timeZone={summary.timeZone} onChanged={() => reread(client.id)}>
        <SummaryBody summary={summary} />
      </TaskProvider>
    </ActivityProvider>
  );
}

function SummaryBody({ summary }: { summary: ClientSummary }) {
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
          <Button size="sm" onClick={() => startChat("", [{ kind: "client", id: client.id, label: client.name }])}>
            <MessageSquarePlus aria-hidden />
            New chat
          </Button>
        </div>
      </div>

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

/** "See all 12 matters", when the preview lists only some of them. */
function more(total: number, shown: number, what: string, record: string) {
  if (total <= shown) return null;
  return (
    <Link href={record} className={buttonClass("link", "sm")}>
      See all {total} {what}
    </Link>
  );
}

function Block({ title, count, more, children }: { title: string; count?: number; more?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-line pt-4">
      <h3 id={id} className="mb-2 text-sm font-semibold text-ink">
        {title}
        {count !== undefined ? <span className="text-xs font-normal text-muted tabular-nums"> {count}</span> : null}
      </h3>
      {children}
      {more ? <div className="mt-1.5">{more}</div> : null}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

/** The preview's shape while the summary is on its way. */
function PreviewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5 p-4 md:p-5">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div>
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 rounded-md" />
          <div className="flex-1 pt-0.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-2 h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="mt-4 h-3.5 w-44" />
        <div className="mt-4 flex gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-md" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-1.5 h-4 w-32" />
          </div>
        ))}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="border-t border-line pt-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-3 h-20 rounded-md" />
        </div>
      ))}
    </div>
  );
}
