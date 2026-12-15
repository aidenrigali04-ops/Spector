"use client";

import { defaultHours, type WorkingHours, type WorkingHoursField } from "@spector/core";
import { useId, useState } from "react";
import { saveWorkingHours } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Dialog, Field, Input, Select, Switch } from "@/components/ui";
import { cn } from "@/lib/cn";
import { zoneOptions } from "./zones";

/*
 * Working hours (M2, Slice 4a), from your calendar's menu, as Google Calendar keeps them: the days you work, a start
 * and an end on your own clock, and that clock's zone. Off, nobody is warned that you're outside them.
 */

/** Monday first, as a working week reads; 0 is Sunday. */
const WEEK = [
  { day: 1, short: "Mon", name: "Monday" },
  { day: 2, short: "Tue", name: "Tuesday" },
  { day: 3, short: "Wed", name: "Wednesday" },
  { day: 4, short: "Thu", name: "Thursday" },
  { day: 5, short: "Fri", name: "Friday" },
  { day: 6, short: "Sat", name: "Saturday" },
  { day: 0, short: "Sun", name: "Sunday" },
];

export function WorkingHoursDialog({
  open,
  onOpenChange,
  hours,
  firmZone,
  day,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** As they're kept now: no days means they're off. */
  hours: WorkingHours;
  firmZone: string;
  /** The day the zones are named for ("EST" or "EDT"). */
  day: string;
  onSaved: (hours: WorkingHours) => void;
}) {
  const formId = useId();
  const [on, setOn] = useState(hours.days.length > 0);
  // Turned on from off, they start at the firm's usual 9 to 5 on weekdays.
  const [days, setDays] = useState(hours.days.length ? hours.days : defaultHours(hours.timeZone).days);
  const [start, setStart] = useState(hours.start);
  const [end, setEnd] = useState(hours.end);
  const [timeZone, setTimeZone] = useState(hours.timeZone);
  const [error, setError] = useState<{ field?: WorkingHoursField; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const note = (field: WorkingHoursField) => (error?.field === field ? error.message : undefined);
  const toggle = (d: number) => {
    setDays((all) => (all.includes(d) ? all.filter((x) => x !== d) : [...all, d]).sort((a, b) => a - b));
    if (error?.field === "days") setError(null);
  };

  const save = async () => {
    if (saving) return;
    if (on && days.length === 0) {
      setError({ field: "days", message: "Choose a day, or turn working hours off" });
      return;
    }
    const value: WorkingHours = { timeZone, days: on ? days : [], start, end };
    setSaving(true);
    const result = await saveWorkingHours(value).catch(() => ({ ok: false as const, field: undefined, message: "Couldn't save your working hours. Try again." }));
    setSaving(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      return;
    }
    onSaved(value);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Working hours"
      description="Colleagues are told when an event they invite you to falls outside them, and Find a time keeps to them."
      width={440}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={saving}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="flex items-center justify-between gap-3 text-sm font-medium text-ink">
          Use working hours
          <Switch checked={on} onCheckedChange={setOn} />
        </label>
        {on ? (
          <>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-ink">Days</span>
              <div role="group" aria-label="Days" className="flex flex-wrap gap-1">
                {WEEK.map((w) => {
                  const pressed = days.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      aria-label={w.name}
                      aria-pressed={pressed}
                      onClick={() => toggle(w.day)}
                      className={cn(
                        "h-8 min-w-11 rounded-md border px-2 text-sm transition-colors",
                        pressed ? "border-cta bg-cta text-cta-fg hover:bg-cta-hover" : "border-line bg-card text-ink hover:bg-surface",
                      )}
                    >
                      {w.short}
                    </button>
                  );
                })}
              </div>
              {note("days") ? <p className="text-xs text-danger">{note("days")}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start" error={note("start")}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} type="time" step={900} aria-label="Start" aria-describedby={describedBy} invalid={invalid} value={start} onChange={(e) => setStart(e.target.value)} />
                )}
              </Field>
              <Field label="End" error={note("end")}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} type="time" step={900} aria-label="End" aria-describedby={describedBy} invalid={invalid} value={end} onChange={(e) => setEnd(e.target.value)} />
                )}
              </Field>
            </div>
            <Field label="Time zone" hint="Your hours are read on this clock, wherever an event is set." error={note("timeZone")}>
              {({ id, describedBy, invalid }) => (
                <Select id={id} aria-describedby={describedBy} invalid={invalid} value={timeZone} onValueChange={setTimeZone} options={zoneOptions(day, [timeZone, firmZone])} />
              )}
            </Field>
          </>
        ) : null}
        {error && !error.field ? (
          <p role="alert" className="text-sm text-danger">
            {error.message}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
