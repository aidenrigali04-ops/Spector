"use client";

import { fold, zonedParts, zonedTime } from "@spector/core";
import { textOf, whenDue } from "@spector/core/messages";
import { useEffect, useState } from "react";
import { Button, Dialog, Field, Input, Segmented, Select } from "@/components/ui";
import { linkTask, loadTaskOptions, makeTask, shareTask } from "@/server/messages/task-actions";
import type { TaskOptions } from "@/server/messages/tasks";
import type { Result } from "@/server/messages/write";
import { titleFrom } from "./from-message";
import type { DialogProps } from "./message-dialogs";
import { offline, useMessages, type Asking } from "./use-messages";

/** A task's due time when only its day is chosen, on the firm's clocks, as everywhere tasks are made. */
const DUE_TIME = "09:00";

/**
 * Makes a task from a message, or links one that's already there. The person says what it is, who does it and when.
 * Then they're asked, apart, whether to tell the thread.
 */
export function TaskDialog({ message: m, onClose, onCloseAutoFocus, proposed, onMade }: DialogProps & Pick<Asking, "proposed" | "onMade">) {
  const { me, names, timeZone, now, place, learn } = useMessages();
  const where = place(m.channelId);
  const isPrivate = where?.kind === "private";
  const [options, setOptions] = useState<Result<TaskOptions> | null>(null);
  const [mode, setMode] = useState<"new" | "existing">("new");
  // Fewer people read a private channel than may see the task, so its words aren't copied for them.
  const [title, setTitle] = useState(() => (isPrivate ? "" : (proposed?.title ?? titleFrom(m, where?.matterId))));
  const [owner, setOwner] = useState(proposed?.ownerId ?? me.id);
  // A day that has passed is nothing to be due on.
  const [due, setDue] = useState(() => (proposed?.day && proposed.day >= zonedParts(now, timeZone).date ? proposed.day : ""));
  const [picked, setPicked] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Made here, so a task asked for twice is made once, and a reply about it is posted once.
  const [ids] = useState(() => ({ task: crypto.randomUUID(), reply: crypto.randomUUID() }));
  useEffect(() => {
    let here = true;
    void loadTaskOptions(m.id)
      .catch(offline("The firm's people and tasks can't be shown."))
      .then((r) => here && setOptions(r));
    return () => {
      here = false;
    };
  }, [m.id]);

  const { open = [], people = [], record = null } = options?.ok ? options.data : {};
  /** The version of the message on screen. If it was edited since, the server says so and it's read again. */
  const seen = m.editedAt ?? m.createdAt;
  const run = async (write: () => ReturnType<typeof linkTask>, then: () => void) => {
    setBusy(true);
    setProblem(null);
    const r = await write().catch(offline("Nothing was saved."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    // Whoever it's for may not have written here yet.
    learn([r.data], people);
    then();
  };
  // A thread is told where someone may post; the task is made either way.
  const done = (task: string) => {
    onMade?.(task);
    if (where?.canPost) setLinked(task);
    else onClose();
  };
  const make = () =>
    run(
      () => makeTask(m.id, seen, { id: ids.task, title, ownerId: owner, dueAt: due ? zonedTime(due, DUE_TIME, timeZone) : null }),
      () => done(ids.task),
    );
  const link = (task: string) => run(() => linkTask(m.id, seen, task), () => done(task));

  const named = (t: { title: string }) => fold(t.title.trim()) === fold(title.trim());
  const twin = open.find(named);
  /** The message's own open task by this name. What could be linked leaves out what already is. */
  const already = m.tasks?.find((t) => !t.doneAt && named(t));
  const today = zonedParts(now, timeZone).date;
  const about = (owner: string, dueAt: string | null) => `${owner}${dueAt ? `, due ${whenDue(dueAt, now, timeZone)}` : ""}`;

  if (linked)
    return (
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        onCloseAutoFocus={onCloseAutoFocus}
        title="Tell the thread?"
        description="The task is on the message. A reply can say so. It names no details, and only people who may open the task see its card."
        footer={
          <>
            <Button onClick={onClose}>Not now</Button>
            <Button variant="primary" loading={busy} onClick={() => void run(() => shareTask(m.id, linked, ids.reply), onClose)}>
              Post in the thread
            </Button>
          </>
        }
      >
        {problem ? <Problem>{problem}</Problem> : null}
      </Dialog>
    );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Create or link a task"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {mode === "new" ? (
            <Button variant="primary" loading={busy} disabled={!options?.ok || !title.trim()} onClick={() => void make()}>
              Create task
            </Button>
          ) : (
            <Button variant="primary" loading={busy} disabled={!picked} onClick={() => picked && void link(picked)}>
              Link task
            </Button>
          )}
        </>
      }
    >
      {m.bodyText ? <blockquote className="mb-4 line-clamp-3 border-l-2 border-line-strong pl-3 text-sm whitespace-pre-line text-ink-2">{textOf(m)}</blockquote> : null}
      {open.length ? (
        <Segmented<"new" | "existing">
          aria-label="Which task"
          className="mb-4"
          value={mode}
          onValueChange={setMode}
          options={[
            { value: "new", label: "New task" },
            { value: "existing", label: "Existing task" },
          ]}
        />
      ) : null}
      {mode === "new" ? (
        <div className="flex flex-col gap-4">
          <Field label="Title" hint={isPrivate ? "This channel is private and the task isn’t, so its words weren’t copied." : undefined}>
            {(f) => <Input id={f.id} aria-describedby={f.describedBy} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          {already ? (
            <p role="status" className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2">
              This message already has this task: {about(names.get(already.ownerId ?? "") ?? "no owner", already.dueAt)}.
            </p>
          ) : twin ? (
            <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2">
              An open task has this title: {about(twin.owner, twin.dueAt)}.
              <Button variant="link" size="sm" disabled={busy} onClick={() => void link(twin.id)}>
                Link that one
              </Button>
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner">
              {(f) => <Select id={f.id} value={owner} onValueChange={setOwner} options={(people.length ? people : [me]).map((p) => ({ value: p.id, label: p.id === me.id ? `${p.name} (you)` : p.name }))} />}
            </Field>
            <Field label="Due" optional>
              {(f) => <Input id={f.id} type="date" min={today} value={due} onChange={(e) => setDue(e.target.value)} />}
            </Field>
          </div>
          {options?.ok ? (
            <p className="text-xs text-muted">{record ? `It goes on ${record.label}. Everyone who may open the ${record.kind} can see it.` : "Everyone in the firm can see it."}</p>
          ) : null}
        </div>
      ) : (
        <ul aria-label="Open tasks" className="-mx-2 max-h-72 overflow-y-auto">
          {open.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={picked === t.id}
                onClick={() => setPicked(t.id)}
                className="flex w-full flex-col rounded-md px-2 py-1.5 text-left outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-cta-soft"
              >
                <span className="text-sm font-medium text-ink">{t.title}</span>
                <span className="text-xs text-muted">{about(t.owner, t.dueAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {options && !options.ok ? <Problem>{options.error}</Problem> : problem ? <Problem>{problem}</Problem> : null}
    </Dialog>
  );
}

const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="mt-4 text-sm text-danger">
    {children}
  </p>
);
