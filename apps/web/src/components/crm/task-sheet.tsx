"use client";

import { DEFAULT_DUE, dueChoices, dueWhen, reminderFor, REMINDERS, zonedParts, zonedTime, type DueKey, type Reminder } from "@spector/core";
import { clsx } from "clsx";
import { Check, MoreHorizontal } from "lucide-react";
import { Checkbox as RadixCheckbox, DropdownMenu } from "radix-ui";
import { createContext, useContext, useId, useRef, useState } from "react";
import { createTask, deleteTask, editTask, restoreTask, setTaskDone, type TaskField, type TaskInput, type TaskResult } from "@/app/(paper)/(app)/clients/task-actions";
import type { RecordRef } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { Button, Callout, DialogClose, Field, floating, Input, menuItem, menuItemDanger, menuSeparator, Select, Sheet, Textarea, Tip } from "../ui";
import { ON_CARD_HOVER, WhenNote } from "./log-sheets";

/*
 * Tasks, as HubSpot's record makes them: Create task opens a sheet with a title, when it's due
 * (Today, Tomorrow, In 3 business days, Next week, a custom date, or none, all on the firm's
 * clocks), a reminder, who does it, the matter it's about and notes. The same sheet edits a task.
 * A task's round check completes it; its ⋯ menu edits or deletes it, and a delete can be undone.
 * The record, the preview and My tasks each wrap what they show in a TaskProvider.
 */

/** What a task is on: the record, its name for the sheet's heading, and its matters for About. */
export interface TaskContext {
  /** Null for a task on no record (from an import): it can be edited, not created. */
  target: RecordRef | null;
  subject: string;
  matters: { id: string; number: string; name: string }[];
}

/** A task as its sheet edits it. */
export interface EditableTask {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  assigneeId: string;
  matterId: string | null;
}

/** What a new task starts with, when something suggested it. */
export interface TaskStart {
  title: string;
  notes: string;
}

interface TaskActions {
  create: (context: TaskContext, from?: HTMLElement | null, start?: TaskStart) => void;
  /** Creates one at once: whoever asked has it, due when a new task is due by default. Says whether it's there. */
  add: (context: TaskContext, start: TaskStart) => Promise<boolean>;
  edit: (task: EditableTask, context: TaskContext, from?: HTMLElement | null) => void;
  /** Checks a task off or reopens it. False when that failed, which was said. */
  toggle: (task: { id: string }, done: boolean) => Promise<boolean>;
  remove: (task: { id: string }, from?: HTMLElement | null) => void;
  /** Deleted here and not yet gone from what's shown: kept out of the lists meanwhile. */
  hidden: ReadonlySet<string>;
}

const TaskActionsContext = createContext<TaskActions | null>(null);

/** The surrounding TaskProvider's actions, or null where tasks can't be changed. */
export const useTaskActions = () => useContext(TaskActionsContext);

/** About the record itself, rather than one of its matters. */
const RECORD = "record";

export function TaskProvider({
  members,
  viewerId,
  timeZone,
  onChanged,
  children,
}: {
  /** Who a task can be assigned to. */
  members: { id: string; name: string }[];
  viewerId: string;
  timeZone: string;
  /** A task was created, changed, completed, reopened, deleted or restored: read it again. */
  onChanged: () => void;
  children: React.ReactNode;
}) {
  const { notify } = useShell();
  const [opened, setOpened] = useState<{ context: TaskContext; task?: EditableTask; start?: TaskStart } | null>(null);
  const [saving, setSaving] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  /** What opened the sheet, so closing it puts the keyboard back there. */
  const opener = useRef<HTMLElement | null>(null);
  const formId = useId();

  const hide = (id: string, on: boolean) =>
    setHidden((all) => {
      const next = new Set(all);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const focused = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  const actions: TaskActions = {
    create: (context, from, start) => {
      opener.current = from ?? focused();
      setOpened({ context, start });
    },
    add: async (context, start) => {
      const due = defaultDue(timeZone);
      let result: TaskResult;
      try {
        result = await createTask({ title: start.title, dueAt: due, reminder: "none", assigneeId: viewerId, target: context.target, matterId: null, notes: start.notes });
      } catch {
        result = { ok: false, message: "Couldn't create the task. Try again." };
      }
      if (!result.ok) {
        notify(result.message, { tone: "danger" });
        return false;
      }
      const { id } = result;
      onChanged();
      notify(`Task created for you, due ${dueWhen(due, timeZone)}`, {
        undo: {
          run: async () => {
            const gone = await deleteTask(id);
            if (gone.ok) onChanged();
            return gone.ok;
          },
          done: "Task deleted",
        },
      });
      return true;
    },
    edit: (task, context, from) => {
      opener.current = from ?? focused();
      setOpened({ context, task });
    },
    toggle: async (task, done) => {
      try {
        const result = await setTaskDone(task.id, done);
        if (!result.ok) {
          notify(result.message, { tone: "danger" });
          return false;
        }
      } catch {
        notify(done ? "Couldn't complete the task. Try again." : "Couldn't reopen the task. Try again.", { tone: "danger" });
        return false;
      }
      onChanged();
      return true;
    },
    remove: async (task, from) => {
      // The keyboard stays in the list the task was in, rather than falling to the page.
      from?.closest<HTMLElement>("[data-tasks-root]")?.focus();
      hide(task.id, true);
      let result: Awaited<ReturnType<typeof deleteTask>>;
      try {
        result = await deleteTask(task.id);
      } catch {
        result = { ok: false, message: "Couldn't delete the task. Try again." };
      }
      if (!result.ok) {
        hide(task.id, false);
        return notify(result.message, { tone: "danger" });
      }
      onChanged();
      notify("Task deleted", {
        undo: {
          run: async () => {
            const back = await restoreTask(task.id);
            if (!back.ok) return false;
            hide(task.id, false);
            onChanged();
            return true;
          },
          done: "Task restored",
        },
      });
    },
    hidden,
  };

  const editing = Boolean(opened?.task);

  return (
    <TaskActionsContext value={actions}>
      {children}
      <Sheet
        open={opened !== null}
        onOpenChange={(open) => {
          if (!open) setOpened(null);
        }}
        title={editing ? "Edit task" : "Create task"}
        description={opened?.context.subject}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener.current?.isConnected) opener.current.focus();
        }}
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" type="submit" form={formId} loading={saving}>
              {editing ? "Save task" : "Create task"}
            </Button>
          </>
        }
      >
        {opened ? (
          <TaskForm
            id={formId}
            context={opened.context}
            task={opened.task}
            start={opened.start}
            members={members}
            viewerId={viewerId}
            timeZone={timeZone}
            onSaving={setSaving}
            onSaved={() => {
              setOpened(null);
              notify(editing ? "Task saved" : "Task created");
              onChanged();
            }}
          />
        ) : null}
      </Sheet>
    </TaskActionsContext>
  );
}

/**
 * A list's checks: a task checked off or reopened here stays in its list, struck through or not,
 * until the list is next read from the start, so a slip can be undone where it was made.
 * `listedDone` says whether the list shows finished tasks (Completed) or open ones.
 */
export function useTaskChecks<T extends { id: string }>(listed: T[], listedDone: boolean) {
  const actions = useTaskActions();
  const [kept, setKept] = useState<ReadonlyMap<string, T>>(new Map());
  const [checked, setChecked] = useState<ReadonlyMap<string, boolean>>(new Map());
  const mark = (id: string, done: boolean) => setChecked((all) => new Map(all).set(id, done));
  const ids = new Set(listed.map((t) => t.id));
  return {
    rows: [...listed, ...[...kept.values()].filter((t) => !ids.has(t.id))].filter((t) => !actions?.hidden.has(t.id)),
    isDone: (task: T) => checked.get(task.id) ?? listedDone,
    toggle: async (task: T, done: boolean) => {
      if (!actions) return;
      setKept((all) => new Map(all).set(task.id, task));
      mark(task.id, done);
      if (!(await actions.toggle(task, done))) mark(task.id, !done);
    },
  };
}

/* ───────────────────────────── the sheet's form ───────────────────────────── */

interface Values {
  title: string;
  due: DueKey;
  /** Custom date's fields, on the firm's clocks. */
  date: string;
  time: string;
  reminder: Reminder;
  assignee: string;
  /** RECORD, or a matter's id. */
  about: string;
  notes: string;
}

/** When a new task is due unless someone says otherwise. */
const defaultDue = (timeZone: string): string => dueChoices(new Date(), timeZone).find((c) => c.key === DEFAULT_DUE)!.at!;

function startingValues(task: EditableTask | undefined, start: TaskStart | undefined, viewerId: string, timeZone: string): Values {
  // Custom date starts where the default choice falls, or at the saved time.
  const when = zonedParts(new Date(task?.dueAt ?? defaultDue(timeZone)), timeZone);
  return {
    title: task?.title ?? start?.title ?? "",
    // A saved time opens as the date and time it is: "Tomorrow" would mean another day next week.
    due: task ? (task.dueAt ? "custom" : "none") : DEFAULT_DUE,
    date: when.date,
    time: when.time,
    reminder: task ? reminderFor(task.dueAt, task.remindAt, timeZone) : "none",
    assignee: task?.assigneeId ?? viewerId,
    about: task?.matterId ?? RECORD,
    notes: task?.notes ?? start?.notes ?? "",
  };
}

function TaskForm({
  id,
  context,
  task,
  start,
  members,
  viewerId,
  timeZone,
  onSaving,
  onSaved,
}: {
  id: string;
  context: TaskContext;
  task?: EditableTask;
  start?: TaskStart;
  members: { id: string; name: string }[];
  viewerId: string;
  timeZone: string;
  onSaving: (saving: boolean) => void;
  onSaved: () => void;
}) {
  // The choices are read once, as the sheet opens: Tomorrow doesn't move while it's open.
  const [choices] = useState(() => dueChoices(new Date(), timeZone));
  const [values, setValues] = useState<Values>(() => startingValues(task, start, viewerId, timeZone));
  const [errors, setErrors] = useState<Partial<Record<TaskField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const notesField = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false);
  const dueHint = useId();

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    const field: TaskField | null = key === "title" ? "title" : key === "notes" ? "notes" : key === "due" || key === "date" || key === "time" ? "dueAt" : null;
    if (field && errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };

  /** When it's due: a moment, null for no due date, or undefined while a custom date is incomplete. */
  const dueAt = (v: Values): string | null | undefined => {
    if (v.due === "none") return null;
    if (v.due === "custom") return v.date && v.time ? zonedTime(v.date, v.time, timeZone) : undefined;
    return choices.find((c) => c.key === v.due)!.at;
  };

  const show = (found: Partial<Record<TaskField, string>>) => {
    setErrors(found);
    if (found.title) titleField.current?.focus();
    else if (found.dueAt) dateField.current?.focus();
    else if (found.notes) notesField.current?.focus();
  };

  const submit = async () => {
    if (busy.current) return;
    const found: Partial<Record<TaskField, string>> = {};
    if (!values.title.trim()) found.title = "Give the task a title.";
    const due = dueAt(values);
    if (due === undefined) found.dueAt = "Enter the date and time.";
    if (Object.keys(found).length) return show(found);
    const input: TaskInput = {
      title: values.title,
      dueAt: due ?? null,
      reminder: due ? values.reminder : "none",
      assigneeId: values.assignee,
      target: context.target,
      matterId: values.about === RECORD ? null : values.about,
      notes: values.notes,
    };
    busy.current = true;
    onSaving(true);
    setFailed(null);
    try {
      const result = task ? await editTask(task.id, input) : await createTask(input);
      if (result.ok) onSaved();
      else if (result.field) show({ [result.field]: result.message });
      else setFailed(result.message);
    } catch {
      setFailed("Couldn't reach Spector. Check your connection and try again.");
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  const resolved = dueAt(values);
  const known = members.some((m) => m.id === values.assignee);
  const assignees = [
    ...[...members]
      .sort((a, b) => (a.id === viewerId ? -1 : b.id === viewerId ? 1 : a.name.localeCompare(b.name)))
      .map((m) => ({ value: m.id, label: m.name, hint: m.id === viewerId ? "You" : undefined })),
    // A colleague who has left keeps the task until someone reassigns it.
    ...(known ? [] : [{ value: values.assignee, label: "Former member" }]),
  ];

  return (
    <form
      id={id}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
          e.preventDefault();
          void submit();
        }
      }}
      className="flex flex-col gap-5"
    >
      <Field label="Title" error={errors.title}>
        {(ids) => (
          <Input
            ref={titleField}
            id={ids.id}
            value={values.title}
            onChange={(e) => set("title", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={300}
            autoComplete="off"
            autoFocus
          />
        )}
      </Field>

      <div>
        <Field label="Due">
          {(ids) => (
            <Select
              id={ids.id}
              value={values.due}
              onValueChange={(v) => set("due", v as DueKey)}
              aria-describedby={dueHint}
              options={choices.map((c) => ({ value: c.key, label: c.label, hint: c.at ? dueWhen(c.at, timeZone) : undefined }))}
            />
          )}
        </Field>
        {values.due === "custom" ? (
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
            <Input
              ref={dateField}
              type="date"
              aria-label="Date"
              value={values.date}
              onChange={(e) => set("date", e.target.value)}
              aria-invalid={Boolean(errors.dueAt) || undefined}
              aria-describedby={dueHint}
            />
            <Input type="time" aria-label="Time" value={values.time} onChange={(e) => set("time", e.target.value)} aria-invalid={Boolean(errors.dueAt) || undefined} />
          </div>
        ) : null}
        <div id={dueHint}>
          {errors.dueAt ? null : resolved ? <p className="mt-1.5 text-xs text-ink-2">{dueWhen(resolved, timeZone)}</p> : null}
          {resolved !== null ? <WhenNote id={`${dueHint}-error`} error={errors.dueAt} timeZone={timeZone} /> : null}
        </div>
      </div>

      <Field label="Reminder">
        {(ids) => (
          <Select
            id={ids.id}
            value={resolved === null ? "none" : values.reminder}
            onValueChange={(v) => set("reminder", v as Reminder)}
            disabled={resolved === null}
            options={REMINDERS}
          />
        )}
      </Field>

      <Field label="Assigned to">{(ids) => <Select id={ids.id} value={values.assignee} onValueChange={(v) => set("assignee", v)} options={assignees} />}</Field>

      {context.matters.length > 0 ? (
        <Field label="About">
          {(ids) => (
            <Select
              id={ids.id}
              value={values.about}
              onValueChange={(v) => set("about", v)}
              options={[
                { value: RECORD, label: context.subject },
                ...context.matters.map((m) => ({
                  value: m.id,
                  label: (
                    <>
                      <span className="text-muted tabular-nums">{m.number}</span> {m.name}
                    </>
                  ),
                })),
              ]}
            />
          )}
        </Field>
      ) : null}

      <Field label="Notes" optional error={errors.notes}>
        {(ids) => (
          <Textarea
            ref={notesField}
            id={ids.id}
            rows={4}
            value={values.notes}
            onChange={(e) => set("notes", e.target.value)}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            maxLength={5000}
          />
        )}
      </Field>

      {failed ? <Callout tone="danger">{failed}</Callout> : null}
    </form>
  );
}

/* ───────────────────────────── a task's check and menu ───────────────────────────── */

/** A task's round check, as task lists draw it: a hover shows the check it would make. */
export function TaskCheck({
  checked,
  label,
  onCheckedChange,
  disabled,
  className,
}: {
  checked: boolean;
  /** "Complete Call the landlord". */
  label: string;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <RadixCheckbox.Root
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v === true)}
      aria-label={label}
      disabled={disabled}
      className={clsx(
        className,
        "inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border border-line-strong bg-paper text-transparent transition-colors duration-[var(--dur-fast)]",
        "hover:border-cta hover:text-cta/60 focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=checked]:border-cta data-[state=checked]:bg-cta data-[state=checked]:text-white",
      )}
    >
      <Check aria-hidden className="size-3" strokeWidth={3} />
    </RadixCheckbox.Root>
  );
}

/** A task row's ⋯: Edit and Delete. Shown on the row's hover and focus, and always on touch. */
export function TaskMenu({ task, context }: { task: EditableTask; context: TaskContext }) {
  const actions = useTaskActions();
  const trigger = useRef<HTMLButtonElement>(null);
  /** A sheet opens or the row goes: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  if (!actions) return null;

  return (
    <DropdownMenu.Root>
      <Tip label="Actions" side="top">
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label="Task actions"
            className={clsx(
              "-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon transition-opacity duration-[var(--dur-fast)] hover:bg-surface-strong hover:text-ink data-[state=open]:bg-surface-strong [&>svg]:size-4",
              ON_CARD_HOVER,
            )}
          >
            <MoreHorizontal aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "min-w-40")}
          onCloseAutoFocus={(e) => {
            if (leaving.current) e.preventDefault();
            leaving.current = false;
          }}
        >
          <DropdownMenu.Item
            className={menuItem}
            onSelect={() => {
              leaving.current = true;
              actions.edit(task, context, trigger.current);
            }}
          >
            Edit
          </DropdownMenu.Item>
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item
            className={menuItemDanger}
            onSelect={() => {
              leaving.current = true;
              actions.remove(task, trigger.current);
            }}
          >
            Delete
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
