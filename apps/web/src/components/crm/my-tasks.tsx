"use client";

import { dueChoices, dueGroup, dueLabel, dueShort, exactTime, reminderFor, relativeTime, type DueGroup } from "@spector/core";
import { clsx } from "clsx";
import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { editTask } from "@/app/(paper)/(app)/clients/task-actions";
import type { MyTask } from "@/server/crm/tasks";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Skeleton, Tip } from "../ui";
import { RecordCount, RecordIndex } from "./record-index";
import { TaskCheck, TaskMenu, TaskProvider, useTaskActions, useTaskChecks, type EditableTask, type TaskContext } from "./task-sheet";
import { ViewTabs } from "./view-tabs";

/*
 * My tasks, as HubSpot's task list: open tasks grouped by when they're due, in the firm's days
 * (Overdue, Today, Tomorrow, This week, Later, No due date), and the ones finished. Start works
 * through the open ones one at a time beside each client's preview: Complete and next, Skip, or
 * Tomorrow, which moves the task to 9:00 AM tomorrow.
 */

const GROUPS: { key: DueGroup; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "this_week", label: "This week" },
  { key: "later", label: "Later" },
  { key: "none", label: "No due date" },
];

type Matters = Record<string, { id: string; number: string; name: string }[]>;

/** What editing a task from the list offers: its client, and the client's matters for About. */
const contextOf = (task: MyTask, matters: Matters): TaskContext => ({
  target: task.client ? { object: "client", id: task.client.id } : null,
  subject: task.client?.name ?? "No client",
  matters: task.client ? (matters[task.client.id] ?? []) : [],
});

const editable = (task: MyTask, viewerId: string): EditableTask => ({
  id: task.id,
  title: task.title,
  notes: task.notes,
  dueAt: task.dueAt,
  remindAt: task.remindAt,
  assigneeId: viewerId,
  matterId: task.matter?.id ?? null,
});

/** Overdue first, then by due time; no due date last (the order the server reads them in). */
const inQueueOrder = (tasks: MyTask[], now: Date, timeZone: string) =>
  GROUPS.flatMap((g) => tasks.filter((t) => dueGroup(t.dueAt, now, timeZone) === g.key));

export function MyTasks({
  view,
  open,
  done,
  matters,
  members,
  viewerId,
  timeZone,
  now,
}: {
  view: "open" | "completed";
  open: MyTask[];
  done: MyTask[];
  matters: Matters;
  members: { id: string; name: string }[];
  viewerId: string;
  timeZone: string;
  now: string;
}) {
  const router = useRouter();
  const [queue, setQueue] = useState<MyTask[] | null>(null);
  const reread = () => router.refresh();

  return (
    <TaskProvider members={members} viewerId={viewerId} timeZone={timeZone} onChanged={reread}>
      <RecordIndex
        logo={<ProductLogo product="clients" size={28} />}
        title="My tasks"
        count={<RecordCount value={open.length} />}
        actions={
          view === "open" && open.length && !queue ? (
            <Button variant="primary" onClick={() => setQueue(inQueueOrder(open, new Date(now), timeZone))}>
              Start
            </Button>
          ) : null
        }
      >
        <ViewTabs
          label="Tasks"
          current={queue ? "open" : view}
          tabs={[
            { key: "open", label: "Open", href: "/clients/tasks", count: open.length },
            { key: "completed", label: "Completed", href: "/clients/tasks?view=completed" },
          ]}
        />
        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
          {queue ? (
            <Queue
              tasks={queue}
              matters={matters}
              viewerId={viewerId}
              timeZone={timeZone}
              onExit={() => {
                setQueue(null);
                reread();
              }}
            />
          ) : view === "open" ? (
            <OpenTasks tasks={open} matters={matters} viewerId={viewerId} timeZone={timeZone} now={new Date(now)} />
          ) : (
            <CompletedTasks tasks={done} matters={matters} viewerId={viewerId} timeZone={timeZone} now={new Date(now)} />
          )}
        </div>
      </RecordIndex>
    </TaskProvider>
  );
}

/* ───────────────────────────── the lists ───────────────────────────── */

function OpenTasks({ tasks, matters, viewerId, timeZone, now }: { tasks: MyTask[]; matters: Matters; viewerId: string; timeZone: string; now: Date }) {
  const checks = useTaskChecks(tasks, false);
  if (!checks.rows.length) {
    return <p className="mx-auto max-w-sm py-16 text-center text-sm text-muted">No open tasks. Tasks assigned to you on any client show here.</p>;
  }
  return (
    <div data-tasks-root tabIndex={-1} className="flex flex-col gap-6 pt-5 outline-none">
      {GROUPS.map((g) => {
        const rows = checks.rows.filter((t) => dueGroup(t.dueAt, now, timeZone) === g.key);
        return rows.length ? (
          <Group key={g.key} label={g.label} count={rows.length} warn={g.key === "overdue"}>
            {rows.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                done={checks.isDone(t)}
                onToggle={(checked) => void checks.toggle(t, checked)}
                context={contextOf(t, matters)}
                viewerId={viewerId}
                when={
                  t.dueAt ? (
                    <Tip label={exactTime(new Date(t.dueAt), timeZone)} side="top">
                      <time dateTime={t.dueAt} className={clsx("cursor-default", g.key === "overdue" && !checks.isDone(t) && "font-medium text-warn")}>
                        {dueShort(t.dueAt, now, timeZone)}
                      </time>
                    </Tip>
                  ) : null
                }
              />
            ))}
          </Group>
        ) : null;
      })}
    </div>
  );
}

function CompletedTasks({ tasks, matters, viewerId, timeZone, now }: { tasks: MyTask[]; matters: Matters; viewerId: string; timeZone: string; now: Date }) {
  const checks = useTaskChecks(tasks, true);
  if (!checks.rows.length) return <p className="mx-auto max-w-sm py-16 text-center text-sm text-muted">No completed tasks yet.</p>;
  return (
    <div data-tasks-root tabIndex={-1} className="pt-5 outline-none">
      <ul className="divide-y divide-line rounded-md border border-line">
        {checks.rows.map((t) => (
          <TaskRow
            key={t.id}
            task={t}
            done={checks.isDone(t)}
            onToggle={(checked) => void checks.toggle(t, checked)}
            context={contextOf(t, matters)}
            viewerId={viewerId}
            when={t.completedAt ? <Completed at={t.completedAt} now={now} timeZone={timeZone} /> : null}
          />
        ))}
      </ul>
    </div>
  );
}

/** "Completed 2 hours ago", "Completed yesterday", "Completed Dec 4", with the exact time on hover. */
function Completed({ at, now, timeZone }: { at: string; now: Date; timeZone: string }) {
  const when = relativeTime(new Date(at), now, timeZone);
  return (
    <Tip label={exactTime(new Date(at), timeZone)} side="top">
      <time dateTime={at} className="cursor-default">
        Completed {/^[A-Z][a-z]{2} \d/.test(when) ? when : when.charAt(0).toLowerCase() + when.slice(1)}
      </time>
    </Tip>
  );
}

function Group({ label, count, warn, children }: { label: string; count: number; warn?: boolean; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={clsx("mb-2 flex items-baseline gap-1.5 text-sm font-semibold", warn ? "text-warn" : "text-ink")}>
        {label}
        <span className="text-xs font-normal text-muted tabular-nums">{count}</span>
      </h2>
      <ul className="divide-y divide-line rounded-md border border-line">{children}</ul>
    </section>
  );
}

/** A task: its check, its title (opens it), its client and matter, and when. */
function TaskRow({
  task,
  done,
  onToggle,
  context,
  viewerId,
  when,
}: {
  task: MyTask;
  done: boolean;
  onToggle: (checked: boolean) => void;
  context: TaskContext;
  viewerId: string;
  when: React.ReactNode;
}) {
  const actions = useTaskActions();
  const about = (
    <>
      {task.client ? (
        <Link href={`/clients/${task.client.id}`} className="min-w-0 truncate rounded-sm text-ink-2 hover:text-cta-ink hover:underline hover:underline-offset-2">
          {task.client.name}
        </Link>
      ) : null}
      {task.matter ? <Badge tone="outline">{task.matter.number}</Badge> : null}
    </>
  );
  return (
    <li className="group/card grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-3 py-2.5 text-sm md:grid-cols-[auto_minmax(0,1fr)_minmax(0,16rem)_9rem_auto]">
      <TaskCheck checked={done} label={`Complete ${task.title}`} onCheckedChange={onToggle} disabled={!actions} />
      <div className="min-w-0">
        <button
          type="button"
          onClick={(e) => actions?.edit(editable(task, viewerId), context, e.currentTarget)}
          className={clsx(
            "max-w-full rounded-sm text-left break-words transition-colors duration-[var(--dur-fast)] hover:text-cta-ink hover:underline hover:underline-offset-2",
            done ? "text-muted line-through" : "text-ink",
          )}
        >
          {task.title}
        </button>
        {/* Narrow screens: the client under the title. */}
        {task.client || task.matter ? <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs md:hidden">{about}</div> : null}
      </div>
      <div className="hidden min-w-0 items-center gap-2 md:flex">{about}</div>
      <div className="text-right text-xs whitespace-nowrap text-muted">{when}</div>
      <TaskMenu task={editable(task, viewerId)} context={context} />
    </li>
  );
}

/* ───────────────────────────── one at a time ───────────────────────────── */

function Queue({
  tasks,
  matters,
  viewerId,
  timeZone,
  onExit,
}: {
  tasks: MyTask[];
  matters: Matters;
  viewerId: string;
  timeZone: string;
  onExit: () => void;
}) {
  const { openRecord, notify } = useShell();
  const actions = useTaskActions();
  const [at, setAt] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const task = tasks[at];

  // Each task brings its client's preview beside it, and the keyboard to its title.
  useEffect(() => {
    if (task?.client) openRecord({ kind: "client", id: task.client.id, label: task.client.name });
    heading.current?.focus();
  }, [task, openRecord]);

  const next = () => setAt((i) => i + 1);
  const run = async (work: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    try {
      if (await work()) next();
    } finally {
      setBusy(false);
    }
  };

  if (!task) {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-center py-16 text-center">
        <CircleCheck aria-hidden className="size-8 text-ok-mark" />
        <h2 ref={heading} tabIndex={-1} className="mt-3 text-lg font-semibold text-ink outline-none">
          {skipped ? "That's the last one." : "All caught up."}
        </h2>
        {skipped ? (
          <p className="mt-1.5 text-sm text-muted">{skipped === 1 ? "You skipped 1 task. It's still open." : `You skipped ${skipped} tasks. They're still open.`}</p>
        ) : null}
        <Button className="mt-5" onClick={onExit}>
          Back to My tasks
        </Button>
      </div>
    );
  }

  const now = new Date();
  const due = task.dueAt ? dueLabel(new Date(task.dueAt), now, timeZone) : null;
  const tomorrow = dueChoices(now, timeZone).find((c) => c.key === "tomorrow")!.at!;

  return (
    <div className="mx-auto w-full max-w-2xl pt-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted tabular-nums">
          Task {at + 1} of {tasks.length}
        </p>
        <Button variant="ghost" size="sm" onClick={onExit}>
          Back to My tasks
        </Button>
      </div>
      <div aria-hidden className="mt-2 h-1 overflow-hidden rounded-xs bg-surface">
        <div className="h-full bg-cta transition-[width] duration-[var(--dur)]" style={{ width: `${(at / tasks.length) * 100}%` }} />
      </div>

      <article className="mt-5 rounded-md border border-line bg-paper p-5 shadow-xs">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold text-ink outline-none">
          {task.title}
        </h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className={due?.overdue ? "font-medium text-warn" : "text-muted"}>{due ? due.text : "No due date"}</span>
          {task.client ? (
            <Link href={`/clients/${task.client.id}`} className="rounded-sm text-ink-2 hover:text-cta-ink hover:underline hover:underline-offset-2">
              {task.client.name}
            </Link>
          ) : null}
          {task.matter ? (
            <Badge tone="outline">
              {task.matter.number} {task.matter.name}
            </Badge>
          ) : null}
        </p>
        {task.notes ? <p className="mt-3 text-sm whitespace-pre-line text-ink-2">{task.notes}</p> : null}
      </article>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" loading={busy} onClick={() => void run(async () => Boolean(await actions?.toggle(task, true)))}>
          Complete and next
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            setSkipped((n) => n + 1);
            next();
          }}
        >
          Skip
        </Button>
        <Tip label={`Move it to ${exactTime(new Date(tomorrow), timeZone)}`} side="bottom">
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await editTask(task.id, {
                  title: task.title,
                  notes: task.notes ?? undefined,
                  dueAt: tomorrow,
                  // The reminder keeps its distance from the due time.
                  reminder: reminderFor(task.dueAt, task.remindAt, timeZone),
                  assigneeId: viewerId,
                  target: contextOf(task, matters).target,
                  matterId: task.matter?.id ?? null,
                }).catch(() => ({ ok: false as const, message: "Couldn't reach Spector. Check your connection and try again." }));
                if (!result.ok) notify(result.message, { tone: "danger" });
                return result.ok;
              })
            }
          >
            Tomorrow
          </Button>
        </Tip>
      </div>
    </div>
  );
}

/* ───────────────────────────── loading and failing ───────────────────────────── */

export function MyTasksSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div className="flex items-center gap-3 px-4 pt-4 md:px-6">
        <Skeleton className="size-7 rounded-md" />
        <Skeleton className="h-5 w-28" />
      </div>
      <div className="mt-3 h-10 border-b border-line" />
      <div className="flex flex-col gap-2 px-4 pt-6 md:px-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-md" />
        ))}
      </div>
    </div>
  );
}

export function MyTasksLoadError() {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Couldn&apos;t load your tasks</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">Your tasks didn&apos;t load. Try again in a moment.</p>
      <Button variant="primary" className="mt-5" onClick={() => router.refresh()}>
        Try again
      </Button>
    </div>
  );
}
