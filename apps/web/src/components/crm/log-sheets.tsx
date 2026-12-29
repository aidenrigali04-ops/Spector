"use client";

import { zonedParts, zonedTime } from "@spector/core";
import { clsx } from "clsx";
import { MoreHorizontal, Phone } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import {
  deleteActivity,
  editActivity,
  logActivity,
  logWithParts,
  pinNote,
  restoreActivity,
  unpinNote,
  type ActivityField,
  type ActivityInput,
  type ActivityKind,
} from "@/app/(paper)/(app)/clients/activity-actions";
import type { LogChoices } from "@/server/crm/client-record";
import type { CallOutcome, RecordRef, TimelineItem } from "@/server/crm/timeline";
import { useShell } from "../shell/shell-context";
import { Button, buttonClass, Callout, DialogClose, Field, floating, Input, menuItem, menuItemDanger, menuSeparator, Segmented, Select, Sheet, Tip } from "../ui";
import { LogTidy, partsOf, savesLine, tidiedFrom, withParts, type PartError, type Tidied } from "./log-tidy";
import { MentionField } from "./mention-field";

/*
 * Logging what happened with a client, as HubSpot's record does: Create note, Log call and Log
 * meeting open a sheet, as Create client does, and each keeps its verb from button to toast. The
 * same sheet edits what you logged. A timeline card's ⋯ menu pins a note on top of the record, or
 * edits or deletes what you logged; a delete can be undone for 5 seconds. The record and the
 * preview each wrap what they show in an ActivityProvider, which says what changed.
 */

/** A note, call or meeting on the timeline: what can be logged, and so edited. */
export type Logged = Extract<TimelineItem, { kind: ActivityKind }>;

export const isLogged = (item: TimelineItem): item is Logged => item.kind === "note" || item.kind === "call" || item.kind === "meeting";

const WHAT: Record<ActivityKind, string> = { note: "Note", call: "Call", meeting: "Meeting" };

/** A server action's answer; when the request itself fails (offline, or the server erred), `failed` says so. */
async function answer(work: () => Promise<{ ok: true } | { ok: false; message: string }>, failed: string) {
  try {
    return await work();
  } catch {
    return { ok: false as const, message: failed };
  }
}
const TITLE: Record<ActivityKind, [create: string, edit: string]> = {
  note: ["Create note", "Edit note"],
  call: ["Log call", "Edit call"],
  meeting: ["Log meeting", "Edit meeting"],
};
const SUBMIT: Record<ActivityKind, [create: string, edit: string]> = {
  note: ["Create note", "Save note"],
  call: ["Log call", "Save call"],
  meeting: ["Log meeting", "Save meeting"],
};
const DONE: Record<ActivityKind, [create: string, edit: string]> = {
  note: ["Note created", "Note saved"],
  call: ["Call logged", "Call saved"],
  meeting: ["Meeting logged", "Meeting saved"],
};

const OUTCOMES: { value: CallOutcome; label: string }[] = [
  { value: "connected", label: "Connected" },
  { value: "left_voicemail", label: "Left voicemail" },
  { value: "no_answer", label: "No answer" },
  { value: "busy", label: "Busy" },
  { value: "wrong_number", label: "Wrong number" },
];

/** "Not recorded", for a person or an outcome; Radix's Select needs a value for it. */
const NONE = "none";
/** About the client itself, rather than one of its matters. */
const CLIENT = "client";

interface ActivityActions {
  log: (kind: ActivityKind, from?: HTMLElement | null) => void;
  edit: (item: Logged, from?: HTMLElement | null) => void;
  pin: (item: Logged) => void;
  unpin: () => void;
  remove: (item: Logged, from?: HTMLElement | null) => void;
  /** Anyone can pin a note; only its author edits or deletes what they logged. */
  can: (item: Logged) => { pin: boolean; edit: boolean; remove: boolean };
  /** Deleted here and not yet gone from what's shown: kept out of the lists meanwhile. */
  hidden: ReadonlySet<string>;
}

const ActivityContext = createContext<ActivityActions | null>(null);

/** The record's or preview's activity actions, or null where nothing can be logged. */
export const useActivityActions = () => useContext(ActivityContext);

export const itemKey = (item: TimelineItem) => `${item.kind}:${item.id}`;

/** A sheet's text, and what Spector made of it, kept while it's closed unsaved: per record and kind, until the tab closes. */
const drafts = new Map<string, Draft>();
type Draft = Pick<Values, "body" | "title" | "tidied">;

export function ActivityProvider({
  target,
  subject,
  choices,
  timeZone,
  onChanged,
  children,
}: {
  target: RecordRef;
  /** The client: its name heads the sheet, and Log call dials its number. */
  subject: { name: string; phone: string | null };
  choices: LogChoices;
  timeZone: string;
  /** Something was logged, changed, pinned, deleted or restored: read it again. */
  onChanged: () => void;
  children: React.ReactNode;
}) {
  const { notify } = useShell();
  const [opened, setOpened] = useState<{ kind: ActivityKind; item?: Logged } | null>(null);
  const [saving, setSaving] = useState(false);
  /** What's saved besides the call, when something is. */
  const [saves, setSaves] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  /** What opened the sheet, so closing it puts the keyboard back there. */
  const opener = useRef<HTMLElement | null>(null);
  /** Whether the mention list is open: Esc closes it before the sheet. */
  const listOpen = useRef(false);
  const formId = useId();
  const savesId = useId();

  const hide = (key: string, on: boolean) =>
    setHidden((all) => {
      const next = new Set(all);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const focused = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  const actions: ActivityActions = {
    log: (kind, from) => {
      opener.current = from ?? focused();
      setOpened({ kind });
    },
    edit: (item, from) => {
      opener.current = from ?? focused();
      setOpened({ kind: item.kind, item });
    },
    pin: async (item) => {
      const result = await answer(() => pinNote(target, item.id), "Couldn't pin the note. Try again.");
      if (!result.ok) return notify(result.message, { tone: "danger" });
      notify("Note pinned");
      onChanged();
    },
    unpin: async () => {
      const result = await answer(() => unpinNote(target), "Couldn't unpin the note. Try again.");
      if (!result.ok) return notify(result.message, { tone: "danger" });
      notify("Note unpinned");
      onChanged();
    },
    remove: async (item, from) => {
      const key = itemKey(item);
      // The keyboard stays in the list the card was in, rather than falling to the page.
      from?.closest<HTMLElement>("[data-timeline-root]")?.focus();
      hide(key, true);
      const result = await answer(() => deleteActivity(item.id), `Couldn't delete the ${WHAT[item.kind].toLowerCase()}. Try again.`);
      if (!result.ok) {
        hide(key, false);
        return notify(result.message, { tone: "danger" });
      }
      onChanged();
      notify(`${WHAT[item.kind]} deleted`, {
        undo: {
          run: async () => {
            const back = await restoreActivity(item.id);
            if (!back.ok) return false;
            hide(key, false);
            onChanged();
            return true;
          },
          done: `${WHAT[item.kind]} restored`,
        },
      });
    },
    can: (item) => {
      const mine = item.byId === choices.viewerId;
      return { pin: item.kind === "note", edit: mine, remove: mine };
    },
    hidden,
  };

  const kind = opened?.kind ?? "note";
  const editing = opened?.item ? 1 : 0;

  return (
    <ActivityContext value={actions}>
      {children}
      <Sheet
        open={opened !== null}
        onOpenChange={(open) => {
          if (!open) setOpened(null);
        }}
        title={TITLE[kind][editing]}
        description={subject.name}
        onEscapeKeyDown={(e) => {
          if (listOpen.current) e.preventDefault();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener.current?.isConnected) opener.current.focus();
        }}
        footer={
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {/* What's ticked can be above, out of sight: what the button saves is said beside it. */}
            <p id={savesId} role="status" className="text-xs break-words text-ink-2 empty:hidden">
              {saves}
            </p>
            <div className="flex items-center justify-end gap-2">
              <DialogClose asChild>
                <Button>Cancel</Button>
              </DialogClose>
              <Button variant="primary" type="submit" form={formId} loading={saving} aria-describedby={saves ? savesId : undefined}>
                {SUBMIT[kind][editing]}
              </Button>
            </div>
          </div>
        }
      >
        {opened ? (
          <LogForm
            id={formId}
            kind={opened.kind}
            item={opened.item}
            target={target}
            subject={subject}
            choices={choices}
            timeZone={timeZone}
            onSaving={setSaving}
            onSaves={setSaves}
            onListOpen={(open) => {
              listOpen.current = open;
            }}
            onSaved={(more) => {
              setOpened(null);
              notify([DONE[opened.kind][editing], more].filter(Boolean).join(", "));
              onChanged();
            }}
          />
        ) : null}
      </Sheet>
    </ActivityContext>
  );
}

/* ───────────────────────────── the sheet's form ───────────────────────────── */

interface Values {
  body: string;
  title: string;
  /** CLIENT, or a matter's id. */
  about: string;
  /** NONE, or a person's id. */
  person: string;
  direction: "outbound" | "inbound";
  /** NONE, or a call outcome. */
  outcome: string;
  date: string;
  time: string;
  duration: string;
  /** NONE, or offer, medical or strategy (Slice 8). */
  marked: string;
  /** What Spector made of the notes, once asked. */
  tidied: Tidied | null;
}

function startingValues(kind: ActivityKind, item: Logged | undefined, timeZone: string, draft: Draft | undefined): Values {
  const when = zonedParts(item ? new Date(item.at) : new Date(), timeZone);
  return {
    body: item?.body ?? draft?.body ?? "",
    title: (item && item.kind !== "note" ? item.title : null) ?? draft?.title ?? "",
    about: item?.matterId ?? CLIENT,
    person: item?.personId ?? NONE,
    direction: item?.kind === "call" && item.direction === "inbound" ? "inbound" : "outbound",
    outcome: (item?.kind === "call" ? item.outcome : null) ?? NONE,
    date: when.date,
    time: when.time,
    duration: item && item.kind !== "note" && item.durationMinutes !== null ? String(item.durationMinutes) : "",
    marked: item?.marked ?? NONE,
    tidied: draft?.tidied ?? null,
  };
}

/** What to fix before sending, in the order the fields appear. */
function problems(kind: ActivityKind, v: Values, timeZone: string): Partial<Record<ActivityField, string>> {
  const found: Partial<Record<ActivityField, string>> = {};
  if (kind === "meeting" && !v.title.trim()) found.title = "Give the meeting a title.";
  if (kind !== "note") {
    if (!v.date || !v.time) found.occurredAt = "Enter the date and time.";
    else if (Date.parse(zonedTime(v.date, v.time, timeZone)) > Date.now()) found.occurredAt = "That time hasn't come yet. Log it once it has.";
    const minutes = v.duration.trim();
    if (minutes && (!/^\d+$/.test(minutes) || Number(minutes) > 1440)) found.durationMinutes = "Enter minutes from 0 to 1440.";
  }
  if (kind === "note" && !v.body.trim()) found.body = "Write the note first.";
  return found;
}

function LogForm({
  id,
  kind,
  item,
  target,
  subject,
  choices,
  timeZone,
  onSaving,
  onSaves,
  onListOpen,
  onSaved,
}: {
  id: string;
  kind: ActivityKind;
  item?: Logged;
  target: RecordRef;
  subject: { name: string; phone: string | null };
  choices: LogChoices;
  timeZone: string;
  onSaving: (saving: boolean) => void;
  /** What's saved besides the call or the meeting, in a line, or null. */
  onSaves: (line: string | null) => void;
  onListOpen: (open: boolean) => void;
  /** `more`: what was saved with it, "with 2 tasks". */
  onSaved: (more: string | null) => void;
}) {
  const draftKey = `${target.object}:${target.id}:${kind}`;
  const [values, setValues] = useState<Values>(() => startingValues(kind, item, timeZone, item ? undefined : drafts.get(draftKey)));
  const [errors, setErrors] = useState<Partial<Record<ActivityField, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  /** The task or the change that couldn't be saved. */
  const [partError, setPartError] = useState<PartError | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const whenField = useRef<HTMLInputElement>(null);
  const durationField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLDivElement>(null);
  const partList = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const update = (to: (v: Values) => Partial<Values>) =>
    setValues((v) => {
      const next = { ...v, ...to(v) };
      // What's been written waits for the next time, if the sheet closes unsaved.
      if (!item) {
        if (next.body || next.title || next.tidied) drafts.set(draftKey, { body: next.body, title: next.title, tidied: next.tidied });
        else drafts.delete(draftKey);
      }
      return next;
    });
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    update(() => ({ [key]: value }));
    const field: ActivityField | null =
      key === "body" ? "body" : key === "title" ? "title" : key === "duration" ? "durationMinutes" : key === "date" || key === "time" ? "occurredAt" : null;
    if (field && errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };
  const show = (found: Partial<Record<ActivityField, string>>) => {
    setErrors(found);
    // The keyboard goes to the first field to fix, in the order they appear.
    if (found.title) titleField.current?.focus();
    else if (found.occurredAt) whenField.current?.focus();
    else if (found.durationMinutes) durationField.current?.focus();
    else if (found.body) bodyField.current?.querySelector("textarea")?.focus();
  };

  const onPerson = target.object === "person";
  // Offers, medical details and strategy stay on one matter: only something about a matter can be marked.
  const onMatter = target.object === "matter" || values.about !== CLIENT;
  const wasMarked = Boolean(item?.marked);
  const people = choices.people;
  const person = people.find((p) => p.id === values.person);
  const dial = person?.phone ?? subject.phone;
  const members = choices.members.filter((m) => m.id !== choices.viewerId).sort((a, b) => a.name.localeCompare(b.name));
  const personOptions = [
    ...people.map((p) => ({ value: p.id, label: p.name })),
    // Someone logged before who isn't listed at the client now stays as they were.
    ...(values.person !== NONE && !person ? [{ value: values.person, label: "Someone no longer listed" }] : []),
    { value: NONE, label: "Not recorded" },
  ];

  const line = kind === "note" ? null : savesLine(kind, values.tidied);
  useEffect(() => {
    onSaves(line);
    return () => onSaves(null);
  }, [line, onSaves]);
  /** Says what's wrong with a task or a change on its row, and goes there. */
  const showPart = (error: PartError) => {
    setPartError(error);
    // A task's title, or a change's tick: where it's put right.
    partList.current?.querySelector<HTMLElement>(`[data-part="${error.kind}-${error.at}"] ${error.kind === "task" ? "textarea" : "button"}`)?.focus();
  };

  const submit = async () => {
    // A double click, or Cmd+Enter pressed twice, sends once.
    if (busy.current) return;
    const found = problems(kind, values, timeZone);
    if (Object.keys(found).length) return show(found);
    const { parts, rows } = partsOf(item ? null : values.tidied);
    const untitled = parts.tasks.findIndex((t) => !t.title.trim());
    if (untitled !== -1) return showPart({ kind: "task", at: rows.task[untitled]!, message: "Give the task a title, or untick it." });
    const more = withParts(parts);
    const input: ActivityInput = {
      kind,
      target,
      matterId: values.about === CLIENT ? null : values.about,
      body: values.body,
      marked: onMatter && values.marked !== NONE ? (values.marked as "offer" | "medical" | "strategy") : null,
      ...(kind === "note"
        ? {}
        : {
            occurredAt: zonedTime(values.date, values.time, timeZone),
            personId: values.person === NONE ? null : values.person,
            durationMinutes: values.duration.trim() ? Number(values.duration) : null,
            // A call keeps the title it was logged with (calls from imports have one).
            title: kind === "meeting" ? values.title.trim() : item?.kind === "call" ? item.title : null,
          }),
      ...(kind === "call" ? { direction: values.direction, outcome: values.outcome === NONE ? null : (values.outcome as CallOutcome) } : {}),
    };
    busy.current = true;
    onSaving(true);
    setFailed(null);
    setPartError(null);
    try {
      const result = item ? await editActivity(item.id, input) : more ? await logWithParts(input, parts) : await logActivity(input);
      if (result.ok) {
        if (!item) drafts.delete(draftKey);
        onSaved(more);
      } else if ("part" in result) showPart({ kind: result.part.kind, at: rows[result.part.kind][result.part.at]!, message: result.message });
      else if (result.field) show({ [result.field]: result.message });
      else setFailed(result.message);
    } catch {
      setFailed("Couldn't reach Spector. Check your connection and try again.");
    } finally {
      busy.current = false;
      onSaving(false);
    }
  };

  const noteField = (label: string, optional: boolean, autoFocus: boolean) => (
    <Field label={label} optional={optional} error={errors.body}>
      {(ids) => (
        <div ref={bodyField} className="contents">
          <MentionField
            id={ids.id}
            value={values.body}
            onChange={(v) => set("body", v)}
            members={members}
            placeholder={kind === "note" ? "Write a note. Type @ to mention a colleague." : "Type @ to mention a colleague."}
            invalid={ids.invalid}
            describedBy={ids.describedBy}
            autoFocus={autoFocus}
            onListOpen={onListOpen}
            onSubmit={() => void submit()}
            rows={values.tidied?.draft.note ? 9 : undefined}
          />
        </div>
      )}
    </Field>
  );

  const tidy =
    choices.tidy && !item && kind !== "note" ? (
      <div ref={partList} className="empty:hidden">
        <LogTidy
          kind={kind}
          ask={{
            target,
            matterId: values.about === CLIENT ? null : values.about,
            personId: values.person === NONE ? null : values.person,
            at: values.date && values.time ? zonedTime(values.date, values.time, timeZone) : new Date().toISOString(),
            title: values.title,
          }}
          body={values.body}
          tidied={values.tidied}
          onRead={(draft, of) => {
            setPartError(null);
            // What's typed since it was asked is kept, as typed.
            update((v) => tidiedFrom(draft, of, v.tidied?.showing === "tidied" ? v.tidied.other : v.body, choices.viewerId, timeZone));
          }}
          onChange={(tidied, body) => {
            setPartError(null);
            update((v) => ({ tidied, body: body ?? v.body }));
          }}
          members={choices.members}
          viewerId={choices.viewerId}
          timeZone={timeZone}
          error={partError}
        />
      </div>
    ) : null;

  const about =
    choices.matters.length > 0 ? (
      <Field label="About">
        {(ids) => (
          <Select
            id={ids.id}
            value={values.about}
            onValueChange={(v) => set("about", v)}
            disabled={wasMarked}
            options={[
              { value: CLIENT, label: subject.name },
              ...choices.matters.map((m) => ({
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
    ) : null;

  const mark = onMatter ? (
    <Field label="Mark as" hint={wasMarked ? "It stays on this matter, marked." : "An offer, a medical detail or strategy stays on this matter only, and keeps its mark."}>
      {(ids) => (
        <Select
          id={ids.id}
          aria-describedby={ids.describedBy}
          value={values.marked}
          onValueChange={(v) => set("marked", v)}
          options={[
            { value: NONE, label: "Not marked", disabled: wasMarked },
            { value: "offer", label: "Offer" },
            { value: "medical", label: "Medical" },
            { value: "strategy", label: "Strategy" },
          ]}
        />
      )}
    </Field>
  ) : null;

  const when = (
    <fieldset aria-describedby={errors.occurredAt ? `${id}-when` : undefined}>
      <legend className="mb-1.5 text-sm font-medium text-ink">When</legend>
      {/* A grid, not widths on the fields: every field is w-full, which would beat a w-32. */}
      <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
        <Input
          ref={whenField}
          type="date"
          aria-label="Date"
          max={zonedParts(new Date(), timeZone).date}
          value={values.date}
          onChange={(e) => set("date", e.target.value)}
          aria-invalid={Boolean(errors.occurredAt) || undefined}
        />
        <Input type="time" aria-label="Time" value={values.time} onChange={(e) => set("time", e.target.value)} aria-invalid={Boolean(errors.occurredAt) || undefined} />
      </div>
      <WhenNote id={`${id}-when`} error={errors.occurredAt} timeZone={timeZone} />
    </fieldset>
  );

  const duration = (
    <Field
      label={
        <>
          Duration<span className="sr-only"> in minutes</span>
        </>
      }
      optional
      error={errors.durationMinutes}
    >
      {(ids) => (
        <Input
          ref={durationField}
          id={ids.id}
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          step={1}
          value={values.duration}
          onChange={(e) => set("duration", e.target.value)}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.invalid || undefined}
          trailing={<span aria-hidden className="pr-1.5 text-sm">min</span>}
          className="w-36"
        />
      )}
    </Field>
  );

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
      {kind === "note" ? (
        <>
          {noteField("Note", false, true)}
          {about}
          {mark}
        </>
      ) : kind === "call" ? (
        <>
          {dial ? (
            <a href={`tel:${dial.replace(/[^\d+]/g, "")}`} className={clsx(buttonClass("secondary"), "self-start")}>
              <Phone aria-hidden />
              Call {dial}
            </a>
          ) : (
            <p className="text-sm text-muted">No phone number on file.</p>
          )}
          {/* On a person's record, the call is with them: there's no one to pick. */}
          {onPerson ? null : (
            <Field label="Person">
              {(ids) => <Select id={ids.id} autoFocus value={values.person} onValueChange={(v) => set("person", v)} options={personOptions} />}
            </Field>
          )}
          <div className="flex flex-col gap-1.5">
            <span aria-hidden className="text-sm font-medium text-ink">
              Direction
            </span>
            <Segmented
              aria-label="Direction"
              value={values.direction}
              onValueChange={(v) => set("direction", v)}
              options={[
                { value: "outbound", label: "Outbound" },
                { value: "inbound", label: "Inbound" },
              ]}
            />
          </div>
          <Field label="Outcome">
            {(ids) => (
              // With no one to pick, the keyboard starts at how the call went.
              <Select
                id={ids.id}
                autoFocus={onPerson}
                value={values.outcome}
                onValueChange={(v) => set("outcome", v)}
                options={[...OUTCOMES, { value: NONE, label: "Not recorded" }]}
              />
            )}
          </Field>
          {when}
          {duration}
          {noteField("Notes", true, false)}
          {tidy}
          {about}
          {mark}
        </>
      ) : (
        <>
          <Field label="Title" error={errors.title}>
            {(ids) => (
              <Input
                ref={titleField}
                id={ids.id}
                value={values.title}
                onChange={(e) => set("title", e.target.value)}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid || undefined}
                maxLength={200}
                autoComplete="off"
                autoFocus
              />
            )}
          </Field>
          {when}
          {duration}
          {onPerson ? null : (
            <Field label="With">
              {(ids) => <Select id={ids.id} value={values.person} onValueChange={(v) => set("person", v)} options={personOptions} />}
            </Field>
          )}
          {noteField("Notes", true, false)}
          {tidy}
          {about}
          {mark}
        </>
      )}
      {failed ? <Callout tone="danger">{failed}</Callout> : null}
    </form>
  );
}

/** Under When: what's wrong, or, when this browser keeps other time, whose clock it is. */
export function WhenNote({ id, error, timeZone }: { id: string; error?: string; timeZone: string }) {
  if (error) {
    return (
      <p id={id} className="mt-1.5 text-xs text-danger">
        {error}
      </p>
    );
  }
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === timeZone) return null;
  const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
  return <p className="mt-1.5 text-xs text-muted">In the firm&apos;s time: {zone ?? timeZone}</p>;
}

/* ───────────────────────────── a card's menu ───────────────────────────── */

/** Shown on a card's hover and focus, and always where there's no hover. */
export const ON_CARD_HOVER =
  "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100";

/** A timeline card's ⋯: Pin to top or Unpin, Edit and Delete, as the person may. */
export function ActivityMenu({ item }: { item: TimelineItem }) {
  const actions = useActivityActions();
  const trigger = useRef<HTMLButtonElement>(null);
  /** A sheet opens or the card goes: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  if (!actions || !isLogged(item)) return null;
  const can = actions.can(item);
  if (!can.pin && !can.edit && !can.remove) return null;
  const pinned = item.kind === "note" && item.pinned;

  return (
    <DropdownMenu.Root>
      <Tip label="Actions" side="top">
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={`${WHAT[item.kind]} actions`}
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
          {can.pin ? (
            <DropdownMenu.Item className={menuItem} onSelect={() => (pinned ? actions.unpin() : actions.pin(item))}>
              {pinned ? "Unpin" : "Pin to top"}
            </DropdownMenu.Item>
          ) : null}
          {can.edit ? (
            <DropdownMenu.Item
              className={menuItem}
              onSelect={() => {
                leaving.current = true;
                actions.edit(item, trigger.current);
              }}
            >
              Edit
            </DropdownMenu.Item>
          ) : null}
          {can.remove ? (
            <>
              {can.pin || can.edit ? <DropdownMenu.Separator className={menuSeparator} /> : null}
              <DropdownMenu.Item
                className={menuItemDanger}
                onSelect={() => {
                  leaving.current = true;
                  actions.remove(item, trigger.current);
                }}
              >
                Delete
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
