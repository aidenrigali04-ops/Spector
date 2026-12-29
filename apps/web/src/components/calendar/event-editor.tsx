"use client";

import {
  EVENT_KINDS,
  guestWarnings,
  isCalendarDate,
  MAX_GUEST_NOTE,
  parseEventInput,
  type DayOf,
  type EventInput,
  type EventInputField,
  type EventKind,
  zonedParts,
} from "@spector/core";
import { Building2, CircleAlert, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  createEvent,
  deadlineMoves,
  deleteEvent,
  findTime,
  restoreEvent,
  undoEventChange,
  updateEvent,
  type EventResult,
  type Scope,
  type TriggerMoveOption,
} from "@/app/(paper)/(app)/calendar/actions";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Checkbox, Dialog, Field, IconButton, Input, Select, TabPanel, Tabs, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import { DeleteDeadline } from "./delete-deadline";
import { FindATime } from "./find-a-time";
import { countHint, formOf, inputOf, isCounted, returnDay, ruleChanged, slotOf, takenBack, WHEN_FIELDS, withCount, withStart, withWords, type EditorEvent, type EventForm } from "./event-form";
import { GuestsField } from "./guests-field";
import { FilledIn, InWords } from "./in-words";
import { KIND } from "./kinds";
import { returnHref, useLastView } from "./last-view";
import { useCalendarPrefs } from "./prefs";
import { MatterField } from "./matter-field";
import { scopeWarnings, scopesFor, useRecurringChoice } from "./recurring-choice";
import { RepeatField } from "./repeat-field";
import { TriggerReview } from "./trigger-review";
import { zoneOptions } from "./zones";

/*
 * The full event editor (M2, Slice 2), as Google Calendar's: the title across the top with Save, the dates and
 * times in the event's own zone, then every field the kind has. Save, Delete and Close all go back to the week the
 * event is on; Close asks first when something changed. Someone else's event opens read-only.
 *
 * A deadline (Slice 3) adds its people, its rule, the trigger it counts from and the count, which works its date
 * out. Delete asks why. Saving a deadline whose trigger moved first lists the other deadlines on that trigger, and
 * they move only once the person has looked.
 *
 * Guests (Slice 4a) are firm members picked by name; a warning under them says who is outside working hours or out
 * of office. Deadlines and out of office take no guests; an out of office declines new invitations, with its message.
 *
 * Repeat (Slice 4b) sits under the time for the kinds that repeat. Saving or deleting one occurrence of a series asks
 * which events it's for: this one, this and following, or all; a new rule can't be for one event alone.
 */

/** The kinds that repeat: a deadline is one date, and an out of office one span. */
const REPEATS = new Set<EventKind>(["meeting", "hearing", "deposition", "consultation"]);


const VISIBILITY = [
  { value: "default", label: "Default visibility", hint: "Colleagues who can see its matter see it" },
  { value: "private", label: "Private", hint: "Colleagues see only Busy" },
];

type Problem = { field?: EventInputField; message: string };

/** Which field's note shows a problem: the matter's for either link, the times' for "when". */
const AT: Partial<Record<EventInputField, string>> = { clientId: "matterId", startsAt: "when", endsAt: "when", startDate: "when", endDate: "when" };

/** A person the editor offers as a deadline's responsible or backup attorney. */
type Person = { id: string; name: string };

/** "A", "A or B", "A, B or C". */
function either(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

export function EventEditor({
  event,
  timeZone,
  members = [],
  viewerId,
  inWords = false,
}: {
  event: EditorEvent;
  /** The firm's zone, the week's. */
  timeZone: string;
  /** The firm's members, you first: a deadline's people are chosen from them. */
  members?: Person[];
  viewerId?: string;
  /** Whether Spector can fill a new event in from a title typed in words. */
  inWords?: boolean;
}) {
  const { weekStart } = useCalendarPrefs();
  const router = useRouter();
  const { notify } = useShell();
  const [initial] = useState(() => formOf(event));
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askingWhy, setAskingWhy] = useState(false);
  const [review, setReview] = useState<{ value: EventInput; moves: TriggerMoveOption[] } | null>(null);
  const [tab, setTab] = useState<"details" | "find">("details");
  const [question, ask] = useRecurringChoice();
  /** The form before Spector filled it in and after, while the title is still the one it gave. */
  const [filled, setFilled] = useState<{ was: EventForm; now: EventForm } | null>(null);
  const titleBox = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLFormElement>(null);
  const titleNote = useId();
  const whenNote = useId();
  const allDayId = useId();

  const readOnly = !event.canEdit;
  // Words are read on the calendar's clock.
  const slot = inWords && !event.id && !readOnly && form.kind !== "out_of_office" && form.timeZone === timeZone ? slotOf(form) : null;
  const isDeadline = form.kind === "deadline";
  const takesGuests = form.kind !== "deadline" && form.kind !== "out_of_office";
  const declineId = useId();
  const noun = event.kind === "deadline" ? "deadline" : "event";
  // A new event's title, place and matter count as typed, wherever they were typed (quick create's More options
  // brings them here); its times and kind don't.
  const [pristine] = useState(() => (event.id ? initial : { ...initial, title: "", location: "", matter: null }));
  const dirty = !readOnly && JSON.stringify(form) !== JSON.stringify(pristine);
  // Back to the view it was opened from.
  const [last] = useLastView(viewerId ?? "");
  const back = returnHref(last, returnDay(event, timeZone), event.kind === "deadline" ? "deadline" : "event", weekStart);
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

  // The guests' working hours and busy times on the event's day, for the warnings under Guests. A result for another
  // day or another list of guests is set aside when it arrives.
  const [dayOf, setDayOf] = useState<{ key: string; people: DayOf[] } | null>(null);
  const guestIds = form.guests.map((g) => g.id).join(",");
  const lookup = `${form.startDay}|${guestIds}`;
  useEffect(() => {
    if (readOnly || !guestIds || !isCalendarDate(form.startDay)) return;
    let live = true;
    findTime(form.startDay, guestIds.split(","))
      .then((r) => {
        if (live && r.ok) setDayOf({ key: lookup, people: r.people });
      })
      .catch(() => {
        // Offline: no warnings, and the event still saves.
      });
    return () => {
      live = false;
    };
  }, [readOnly, guestIds, form.startDay, lookup]);
  const warnings = (() => {
    if (!takesGuests || dayOf?.key !== lookup) return [];
    const at = inputOf(form);
    return guestWarnings({
      event: { allDay: form.allDay, startsAt: at.startsAt, endsAt: at.endsAt, startDate: at.startDate, endDate: at.endDate, timeZone: form.timeZone },
      people: dayOf.people,
    });
  })();

  // A problem takes the keyboard to its field.
  useEffect(() => {
    if (problem) root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);

  const save = async () => {
    if (saving || readOnly) return;
    const parsed = parseEventInput(inputOf(form));
    if (!parsed.ok) return setProblem(parsed);
    // A saved deadline's trigger moved: the other deadlines that count from it are listed before anything saves.
    const saved = event.deadline;
    if (event.id && isDeadline && saved?.triggerEvent && saved.triggerDate && isCalendarDate(form.triggerDate) && form.triggerDate !== saved.triggerDate) {
      setSaving(true);
      const found = await deadlineMoves(event.id, form.triggerDate).catch(() => ({
        ok: false as const,
        message: "Couldn't check the deadlines on this trigger. Try again.",
      }));
      setSaving(false);
      if (!found.ok) return setProblem({ message: found.message });
      if (found.moves.length) return setReview({ value: parsed.value, moves: found.moves });
    }
    return commit(parsed.value);
  };

  /**
   * One occurrence of a series is changed or deleted for the events the person picks; null when they cancel. A single
   * choice goes ahead without asking, unless it loses something the dialog has to say first.
   */
  const occurrenceScope = async (title: string, scopes: Scope[], warn: Partial<Record<Scope, string>>) => {
    if (!event.seriesId || !event.occurrence) return {};
    const only = scopes.length === 1 ? scopes[0]! : null;
    const scope = only && !warn[only] ? only : await ask({ title, scopes, warn });
    return scope ? { scope, at: event.occurrence } : null;
  };

  /** Saves the event, and with it the other deadlines on its trigger the person chose to move. */
  const commit = async (value: EventInput, move?: string[]) => {
    const was = inputOf(initial);
    const retimed = (["allDay", "startsAt", "endsAt", "startDate", "endDate", "timeZone"] as const).some((k) => value[k] !== was[k]);
    // A rule the person changed is for the series, from this occurrence or from its start; so is one taken away. One
    // that only followed a new day still lets this occurrence move on its own.
    const newRule = ruleChanged(initial, form);
    const scoped = await occurrenceScope(
      "Change repeating event",
      scopesFor(event).filter((s) => !newRule || s !== "this"),
      scopeWarnings(event, { resets: retimed || value.recurrence !== was.recurrence }),
    );
    if (!scoped) return;
    setSaving(true);
    const what = value.kind === "deadline" ? "deadline" : "event";
    const options = { ...(move ? { move } : {}), ...scoped };
    // Offline or mid-deploy the action throws: the edits stay, and Save can try again.
    const result = await (event.id ? (Object.keys(options).length ? updateEvent(event.id, value, options) : updateEvent(event.id, value)) : createEvent(value)).catch(() => ({
      ok: false as const,
      message: `Couldn't save the ${what}. Try again.`,
    }));
    setSaving(false);
    setReview(null);
    if (!result.ok) return setProblem(result);
    notify(move?.length ? `Deadline saved, and ${move.length} more moved` : value.kind === "deadline" ? "Deadline saved" : "Event saved");
    router.replace(returnHref(last, returnDay(value, timeZone), value.kind === "deadline" ? "deadline" : "event", weekStart));
  };

  /** A deadline comes with the reason the person gave, which goes to the audit log. */
  const remove = async (reason?: string) => {
    if (!event.id || saving) return;
    const id = event.id;
    const scoped = await occurrenceScope("Delete repeating event", scopesFor(event), {});
    if (!scoped) return;
    setSaving(true);
    const failed = { ok: false as const, message: `Couldn't delete the ${noun}. Try again.` };
    const result: EventResult = await (scoped.scope ? deleteEvent(id, undefined, scoped) : reason === undefined ? deleteEvent(id) : deleteEvent(id, reason)).catch(() => failed);
    setSaving(false);
    setAskingWhy(false);
    if (!result.ok) return setProblem({ message: result.message });
    const deadline = noun === "deadline";
    // A change to a series says how to undo it, when it can be undone exactly; one that made a new series can't.
    const undo = result.undo;
    const run = undo ? async () => (await undoEventChange(undo)).ok : scoped.scope ? null : async () => (await restoreEvent(id)).ok;
    const text = deadline ? "Deadline deleted" : "Event deleted";
    if (run) notify(text, { undo: { run, done: deadline ? "Deadline restored" : "Event restored" } });
    else notify(text);
    router.replace(back);
  };

  // Who may change it, for the read-only notice: the organizer, and a deadline's responsible and backup attorneys.
  const changers = [
    ...new Set([event.organizer.name, ...(event.deadline ? [event.deadline.responsible.name, event.deadline.backup?.name ?? ""] : [])].filter(Boolean)),
  ];

  const zones = zoneOptions(form.startDay || initial.startDay, [form.timeZone, timeZone]);

  // Find a time sits beside the details for an event that takes guests, once there's a guest to find it with.
  const showTabs = takesGuests && !readOnly;
  const activeTab = form.guests.length ? tab : "details";
  const span = (() => {
    if (form.allDay) return null;
    const at = inputOf(form);
    return at.startsAt && at.endsAt && Date.parse(at.endsAt) > Date.parse(at.startsAt) ? { startsAt: at.startsAt, endsAt: at.endsAt } : null;
  })();
  const findLength = span ? (Date.parse(span.endsAt) - Date.parse(span.startsAt)) / 60_000 : 60;

  const details = (
    <fieldset disabled={readOnly} className={cn("grid w-full min-w-0 gap-5 py-6", !showTabs && "mx-auto max-w-2xl px-4 md:px-6")}>
      {readOnly ? (
        <Callout>
          Only {either(changers)} can change this {noun}.
        </Callout>
      ) : null}
      {at === "form" ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {problem!.message}
        </p>
      ) : null}

      <div>
        <input
          ref={titleBox}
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
        {filled && form.title === filled.now.title ? (
          <FilledIn
            onUndo={() => {
              setForm((f) => takenBack(f, filled.now, filled.was, WHEN_FIELDS));
              setFilled(null);
              titleBox.current?.focus();
            }}
          />
        ) : slot ? (
          <InWords
            text={form.title}
            slot={slot}
            timeZone={timeZone}
            held={{
              matter: form.matter,
              client: form.client,
              location: form.location,
              kind: form.kind === "meeting" || form.kind === "out_of_office" ? null : form.kind,
              long: form.endDay > form.startDay && !(form.endTime === "00:00" && !form.allDay),
            }}
            onApply={(read, to) => {
              const now = withWords(form, read, to);
              setFilled({ was: form, now });
              set(now);
              titleBox.current?.focus();
            }}
          />
        ) : null}
      </div>

      <When form={form} set={set} setForm={setForm} invalid={at === "when"} noteId={whenNote} note={note("when")} allDayId={allDayId} />
      {REPEATS.has(form.kind) ? (
        <Field label="Repeat" error={note("recurrence")}>
          {({ id, describedBy, invalid }) => (
            <RepeatField
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              disabled={readOnly}
              value={form.recurrence}
              startDay={form.startDay}
              onChange={(recurrence) => set({ recurrence })}
            />
          )}
        </Field>
      ) : null}
      {isDeadline && countHint(form) ? (
        <p data-count-hint className="-mt-3 text-sm text-ink-2">
          {countHint(form)}
        </p>
      ) : null}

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

      {isDeadline ? <DeadlineFields form={form} set={set} setForm={setForm} note={note} members={members} viewerId={viewerId} readOnly={readOnly} /> : null}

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

      {takesGuests ? (
        <GuestsField
          guests={form.guests}
          members={members}
          organizerId={event.organizer.id}
          onChange={(guests) => set({ guests })}
          error={note("guestIds")}
          warnings={warnings}
          readOnly={readOnly}
        />
      ) : null}

      {form.kind === "out_of_office" ? (
        <div className="grid gap-3">
          <div className="grid gap-1">
            <label htmlFor={declineId} className="flex items-center gap-2 text-sm text-ink">
              <Checkbox id={declineId} checked={form.declineInvites} onCheckedChange={(v) => set({ declineInvites: v === true })} />
              Decline new invitations
            </label>
            <p className="pl-6 text-xs text-muted">Invitations during this time are declined, with your message as the note.</p>
          </div>
          {form.declineInvites ? (
            <Field label="Message" error={note("declineNote")}>
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  rows={2}
                  maxLength={MAX_GUEST_NOTE}
                  value={form.declineNote}
                  onChange={(e) => set({ declineNote: e.target.value })}
                />
              )}
            </Field>
          ) : null}
        </div>
      ) : null}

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
  );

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
          <Button type="button" variant="ghost" onClick={() => (event.kind === "deadline" ? setAskingWhy(true) : void remove())} disabled={saving}>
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
        {showTabs ? (
          <Tabs
            value={activeTab}
            onValueChange={setTab}
            aria-label="Event"
            tabs={[
              { value: "details", label: "Event details" },
              { value: "find", label: "Find a time", disabled: form.guests.length === 0 },
            ]}
            className="mx-auto w-full max-w-2xl px-4 pt-3 md:px-6"
          >
            <TabPanel value="details">{details}</TabPanel>
            <TabPanel value="find" className="py-6">
              <FindATime
                day={isCalendarDate(form.startDay) ? form.startDay : initial.startDay}
                timeZone={timeZone}
                organizerId={event.organizer.id}
                guests={form.guests}
                eventId={event.id}
                slot={span}
                length={findLength}
                onPick={(startsAt) => {
                  // The time picked runs as long as the event did, or an hour for an all-day one (as suggested).
                  const at = zonedParts(new Date(startsAt), form.timeZone);
                  const end = zonedParts(new Date(Date.parse(startsAt) + findLength * 60_000), form.timeZone);
                  setForm((f) => ({ ...withStart({ ...f, allDay: false }, at.date, at.time), endDay: end.date, endTime: end.time }));
                  if (problem) setProblem(null);
                  setTab("details");
                }}
              />
            </TabPanel>
          </Tabs>
        ) : (
          details
        )}
      </div>

      {event.id && event.kind === "deadline" ? (
        <DeleteDeadline title={event.title} open={askingWhy} busy={saving} onCancel={() => setAskingWhy(false)} onDelete={(reason) => void remove(reason)} />
      ) : null}
      {review ? (
        <TriggerReview
          open
          trigger={{ name: event.deadline!.triggerEvent!, from: event.deadline!.triggerDate!, to: form.triggerDate }}
          moves={review.moves}
          busy={saving}
          onCancel={() => setReview(null)}
          onSave={(move) => void commit(review.value, move)}
        />
      ) : null}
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
      {question}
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
    // A deadline's date typed by hand is no longer the count's: the count goes, and the date stands as typed.
    setForm((f) => ({ ...withStart(f, day, time), ...(f.kind === "deadline" && day !== f.startDay ? { countDays: "" } : {}) }));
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

const COUNT_DIRECTION = [
  { value: "after", label: "after" },
  { value: "before", label: "before" },
];
const NO_BACKUP = "none";

/**
 * A deadline's people, rule, trigger and count. The responsible attorney is the organizer until someone else is
 * chosen; the backup is asked for, not required, and is never the responsible attorney. A count, with a trigger
 * date, works the deadline's date out.
 */
function DeadlineFields({
  form,
  set,
  setForm,
  note,
  members,
  viewerId,
  readOnly,
}: {
  form: EventForm;
  set: (patch: Partial<EventForm>) => void;
  setForm: (f: (f: EventForm) => EventForm) => void;
  note: (field: string) => string | undefined;
  members: Person[];
  viewerId?: string;
  readOnly: boolean;
}) {
  const named = (p: Person) => ({ value: p.id, label: p.id === viewerId ? `${p.name} (you)` : p.name });
  const people = members.map(named);
  // Someone no longer in the firm stays shown as they are until changed.
  const keep = (id: string) => (id && !members.some((m) => m.id === id) ? [{ value: id, label: "Former member" }] : []);
  const responsible = [...keep(form.responsibleId), ...people];
  const backups = [{ value: NO_BACKUP, label: "No backup" }, ...keep(form.backupId), ...people.filter((p) => p.value !== form.responsibleId)];
  // A change to the count or what it counts from moves the date to the counted day.
  const criticalId = useId();
  const counted = isCounted(form);
  const recount = (patch: Partial<EventForm>) => {
    setForm((f) => withCount({ ...f, ...patch }));
    set({});
  };
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Responsible" error={note("responsibleId")}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              disabled={readOnly}
              value={form.responsibleId}
              onValueChange={(v) => set({ responsibleId: v, ...(v === form.backupId ? { backupId: "" } : {}) })}
              options={responsible}
            />
          )}
        </Field>
        <Field label="Backup" error={note("backupId")}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              disabled={readOnly}
              value={form.backupId || NO_BACKUP}
              onValueChange={(v) => set({ backupId: v === NO_BACKUP ? "" : v })}
              options={backups}
            />
          )}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <TextField label="Rule" placeholder="CPLR 3212(a)" value={form.rule} onChange={(rule) => set({ rule })} error={note("rule")} max={500} />
        <TextField
          label="Jurisdiction"
          placeholder="N.Y. Sup. Ct."
          value={form.jurisdiction}
          onChange={(jurisdiction) => set({ jurisdiction })}
          error={note("jurisdiction")}
          max={200}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <TextField
          label="Counts from"
          placeholder="Motion served"
          value={form.triggerEvent}
          onChange={(triggerEvent) => set({ triggerEvent })}
          error={note("triggerEvent")}
          max={200}
        />
        <Field label="Trigger date" error={note("triggerDate")}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} type="date" aria-describedby={describedBy} invalid={invalid} value={form.triggerDate} onChange={(e) => recount({ triggerDate: e.target.value })} />
          )}
        </Field>
      </div>
      <Field label="Count" error={note("countDays")}>
        {({ id, describedBy, invalid }) => (
          <div className="flex items-center gap-2">
            <div className="w-24">
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                aria-describedby={describedBy}
                invalid={invalid}
                value={form.countDays}
                onChange={(e) => recount({ countDays: e.target.value })}
              />
            </div>
            <span className="text-sm text-ink-2">days</span>
            <div className="w-28">
              <Select
                aria-label="Count direction"
                disabled={readOnly}
                value={form.countBefore ? "before" : "after"}
                onValueChange={(v) => recount({ countBefore: v === "before" })}
                options={COUNT_DIRECTION}
              />
            </div>
            <span className="min-w-0 truncate text-sm text-ink-2">{form.triggerEvent.trim() || "the trigger"}</span>
          </div>
        )}
      </Field>
      <TextField
        label="Trigger source"
        placeholder="Affidavit of service, Dkt. 12"
        value={form.triggerSource}
        onChange={(triggerSource) => set({ triggerSource })}
        error={note("triggerSource")}
        max={300}
      />
      <div className="grid gap-1">
        <label htmlFor={criticalId} className="flex w-fit items-center gap-2 text-sm text-ink">
          <Checkbox id={criticalId} checked={counted || form.critical} disabled={counted || readOnly} onCheckedChange={(v) => set({ critical: v === true })} />
          Critical
        </label>
        <p className="pl-6 text-xs text-muted">
          {counted ? "Counted from a trigger, so another attorney confirms the date." : "Another attorney confirms the date before it shows as confirmed."}
        </p>
      </div>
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
