"use client";

import { EVENT_KINDS, parseEventInput, zoneCity, zoneLabel, type EventInputField, type EventKind } from "@spector/core";
import { Building2, CircleAlert, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createEvent, deleteEvent, restoreEvent, updateEvent } from "@/app/(paper)/(app)/calendar/actions";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Checkbox, Dialog, Field, IconButton, Input, Select, Textarea } from "@/components/ui";
import { formOf, inputOf, returnDay, withStart, type EditorEvent, type EventForm } from "./event-form";
import { KIND } from "./kinds";
import { MatterField } from "./matter-field";

/*
 * The full event editor (M2, Slice 2), as Google Calendar's: the title across the top with Save, the dates and
 * times in the event's own zone, then every field the kind has. Save, Delete and Close all go back to the week the
 * event is on; Close asks first when something changed. Someone else's event opens read-only.
 */

/** Zones offered besides the firm's and the event's own: the US's, and the few a US firm's matters reach most. */
const ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "Europe/London",
  "Europe/Paris",
  "Asia/Tokyo",
  "UTC",
];

const VISIBILITY = [
  { value: "default", label: "Default visibility", hint: "Colleagues who can see its matter see it" },
  { value: "private", label: "Private", hint: "Colleagues see only Busy" },
];

type Problem = { field?: EventInputField; message: string };

/** Which field's note shows a problem: the matter's for either link, the times' for "when". */
const AT: Partial<Record<EventInputField, string>> = { clientId: "matterId", startsAt: "when", endsAt: "when", startDate: "when", endDate: "when" };

export function EventEditor({ event, timeZone }: { event: EditorEvent; /** The firm's zone, the week's. */ timeZone: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [initial] = useState(() => formOf(event));
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const titleNote = useId();
  const whenNote = useId();
  const allDayId = useId();

  const readOnly = !event.canEdit;
  // A new event's title, place and matter count as typed, wherever they were typed (quick create's More options
  // brings them here); its times and kind don't.
  const [pristine] = useState(() => (event.id ? initial : { ...initial, title: "", location: "", matter: null }));
  const dirty = !readOnly && JSON.stringify(form) !== JSON.stringify(pristine);
  const back = `/calendar?date=${returnDay(event, timeZone)}`;
  const at = problem ? (problem.field ? (AT[problem.field] ?? problem.field) : "form") : null;
  const note = (field: string) => (at === field ? problem!.message : undefined);
  const set = (patch: Partial<EventForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    if (problem) setProblem(null);
  };

  const leave = () => (dirty ? setAsking(true) : router.replace(back));

  // A reload, Back out of the app or a closed tab asks the browser's own question while there are changes.
  useEffect(() => {
    if (!dirty || saving) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty, saving]);

  // Esc leaves the editor, unless a menu, list or dialog is open: Esc closes that first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || asking) return;
      if (document.querySelector('[role="dialog"], [role="listbox"], [role="menu"]')) return;
      e.preventDefault();
      leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // A problem takes the keyboard to its field.
  useEffect(() => {
    if (problem) root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);

  const save = async () => {
    if (saving || readOnly) return;
    const parsed = parseEventInput(inputOf(form));
    if (!parsed.ok) return setProblem(parsed);
    setSaving(true);
    // Offline or mid-deploy the action throws: the edits stay, and Save can try again.
    const result = await (event.id ? updateEvent(event.id, parsed.value) : createEvent(parsed.value)).catch(() => ({
      ok: false as const,
      message: "Couldn't save the event. Try again.",
    }));
    setSaving(false);
    if (!result.ok) return setProblem(result);
    notify("Event saved");
    router.replace(`/calendar?date=${returnDay(parsed.value, timeZone)}`);
  };

  const remove = async () => {
    if (!event.id || saving) return;
    const id = event.id;
    setSaving(true);
    const result = await deleteEvent(id).catch(() => ({ ok: false as const, message: "Couldn't delete the event. Try again." }));
    setSaving(false);
    if (!result.ok) return setProblem({ message: result.message });
    notify("Event deleted", { undo: { run: async () => (await restoreEvent(id)).ok, done: "Event restored" } });
    router.replace(back);
  };

  const zones = [...new Set([form.timeZone, timeZone, ...ZONES])].map((z) => {
    const label = zoneLabel(form.startDay || initial.startDay, z);
    return { value: z, label: zoneCity(z) === label ? label : `${zoneCity(z)} (${label})` };
  });

  return (
    <form
      ref={root}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <header className="flex h-[53px] shrink-0 items-center gap-2 border-b border-line px-3 md:px-4">
        <IconButton label="Close" onClick={leave}>
          <X />
        </IconButton>
        <h1 className="sr-only">{readOnly ? "Event" : event.id ? "Edit event" : "New event"}</h1>
        <div className="flex-1" />
        {!readOnly && event.id ? (
          <Button type="button" variant="ghost" onClick={() => void remove()} disabled={saving}>
            <Trash2 aria-hidden />
            Delete
          </Button>
        ) : null}
        {!readOnly ? (
          <Button type="submit" variant="primary" disabled={saving}>
            Save
          </Button>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={readOnly} className="mx-auto grid w-full max-w-2xl min-w-0 gap-5 px-4 py-6 md:px-6">
          {readOnly ? <Callout>Only {event.organizer.name} can change this event.</Callout> : null}
          {at === "form" ? (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-danger">
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {problem!.message}
            </p>
          ) : null}

          <div>
            <input
              autoFocus={!event.id}
              aria-label="Title"
              placeholder={form.kind === "deadline" ? "What's due" : "Add title"}
              value={form.title}
              maxLength={300}
              onChange={(e) => set({ title: e.target.value })}
              aria-invalid={at === "title" || undefined}
              aria-describedby={at === "title" ? titleNote : undefined}
              className="w-full border-b border-line bg-transparent pb-2 text-2xl text-ink outline-none placeholder:text-muted focus:border-cta disabled:text-ink-2 aria-[invalid=true]:border-danger"
            />
            {at === "title" ? (
              <p id={titleNote} className="mt-1 text-xs text-danger">
                {problem!.message}
              </p>
            ) : null}
          </div>

          <When form={form} set={set} setForm={setForm} invalid={at === "when"} noteId={whenNote} note={note("when")} allDayId={allDayId} />

          <Field label="Time zone" error={note("timeZone")}>
            {({ id, describedBy, invalid }) => (
              <Select id={id} aria-describedby={describedBy} invalid={invalid} disabled={readOnly} value={form.timeZone} onValueChange={(v) => set({ timeZone: v })} options={zones} />
            )}
          </Field>

          <Field label="Kind" error={note("kind")}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                disabled={readOnly}
                value={form.kind}
                onValueChange={(v) => set({ kind: v as EventKind })}
                options={EVENT_KINDS.map((k) => ({ value: k, label: KIND[k].label }))}
              />
            )}
          </Field>

          {form.kind === "hearing" ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField label="Court" value={form.court} onChange={(court) => set({ court })} error={note("court")} max={200} />
              <TextField label="Judge" value={form.judge} onChange={(judge) => set({ judge })} error={note("judge")} max={200} />
              <TextField label="Courtroom" value={form.courtroom} onChange={(courtroom) => set({ courtroom })} error={note("courtroom")} max={100} />
            </div>
          ) : null}
          {form.kind === "deposition" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Deponent" value={form.deponent} onChange={(deponent) => set({ deponent })} error={note("deponent")} max={200} />
              <TextField label="Court reporter" value={form.courtReporter} onChange={(courtReporter) => set({ courtReporter })} error={note("courtReporter")} max={200} />
            </div>
          ) : null}

          <div className="grid gap-1.5">
            <span className="text-sm font-medium text-ink">Matter</span>
            {form.client && !form.matter ? (
              <div className="flex items-center gap-2 text-sm">
                <Building2 aria-hidden className="size-4 shrink-0 text-icon" />
                <span className="min-w-0 flex-1 truncate text-ink">{form.client.name}</span>
                {readOnly ? null : (
                  <IconButton label="Remove the client" size="sm" onClick={() => set({ client: null })}>
                    <X />
                  </IconButton>
                )}
              </div>
            ) : (
              <MatterField matter={form.matter} onChange={(matter) => set({ matter, client: null })} error={note("matterId") ?? null} disabled={readOnly} />
            )}
          </div>

          <TextField label="Location" value={form.location} onChange={(location) => set({ location })} error={note("location")} max={500} />
          <TextField label="Video call link" type="url" placeholder="https://" value={form.videoUrl} onChange={(videoUrl) => set({ videoUrl })} error={note("videoUrl")} max={2000} />

          <Field label="Visibility" error={note("visibility")}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                disabled={readOnly}
                value={form.visibility}
                onValueChange={(v) => set({ visibility: v as EventForm["visibility"] })}
                options={VISIBILITY}
              />
            )}
          </Field>

          <Field label="Description" error={note("description")}>
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                rows={5}
                maxLength={10_000}
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            )}
          </Field>

          <p className="text-xs text-muted">Organized by {event.organizer.name}</p>
        </fieldset>
      </div>

      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Discard unsaved changes?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              Keep editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setAsking(false);
                router.replace(back);
              }}
            >
              Discard
            </Button>
          </>
        }
      />
    </form>
  );
}

/** The dates and times: start date and time, end time and date, and All day, which trades the times for days. */
function When({
  form,
  set,
  setForm,
  invalid,
  noteId,
  note,
  allDayId,
}: {
  form: EventForm;
  set: (patch: Partial<EventForm>) => void;
  setForm: (f: (f: EventForm) => EventForm) => void;
  invalid: boolean;
  noteId: string;
  note: string | undefined;
  allDayId: string;
}) {
  const shared = { "aria-invalid": invalid || undefined, "aria-describedby": note ? noteId : undefined, inputSize: "md" as const };
  const moveStart = (day: string, time: string) => {
    setForm((f) => withStart(f, day, time));
    set({});
  };
  return (
    <div className="grid gap-2">
      {/* One line, as Google Calendar's: the kit's Input is full width, so each sits in a box its size. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-40">
          <Input type="date" aria-label="Start date" value={form.startDay} onChange={(e) => moveStart(e.target.value, form.startTime)} {...shared} />
        </div>
        {form.allDay ? null : (
          <div className="w-32">
            <Input type="time" step={900} aria-label="Start time" value={form.startTime} onChange={(e) => moveStart(form.startDay, e.target.value)} {...shared} />
          </div>
        )}
        <span className="text-sm text-ink-2">to</span>
        {form.allDay ? null : (
          <div className="w-32">
            <Input type="time" step={900} aria-label="End time" value={form.endTime} onChange={(e) => set({ endTime: e.target.value })} {...shared} />
          </div>
        )}
        <div className="w-40">
          <Input type="date" aria-label="End date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} {...shared} />
        </div>
      </div>
      {note ? (
        <p id={noteId} className="flex items-start gap-1.5 text-xs text-danger">
          <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          {note}
        </p>
      ) : null}
      <label htmlFor={allDayId} className="flex w-fit items-center gap-2 text-sm text-ink">
        <Checkbox id={allDayId} checked={form.allDay} onCheckedChange={(v) => set({ allDay: v === true })} />
        All day
      </label>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  error,
  max,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  max: number;
  type?: "text" | "url";
  placeholder?: string;
}) {
  return (
    <Field label={label} error={error}>
      {({ id, describedBy, invalid }) => (
        <Input
          id={id}
          type={type}
          placeholder={placeholder}
          aria-describedby={describedBy}
          invalid={invalid}
          maxLength={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** Until the event is read: the editor's bar, so nothing moves when the form arrives. */
export function EventEditorFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <header className="flex h-[53px] shrink-0 items-center border-b border-line px-3 md:px-4" />
    </div>
  );
}
