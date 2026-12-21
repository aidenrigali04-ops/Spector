"use client";

import { zoneCity, zoneLabel, type CalendarPrefs, type CalendarPrefsField, type CalendarPrefsInput, type Clock, type WeekStart } from "@spector/core";
import { useId, useState } from "react";
import { saveCalendarPrefs } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Dialog, Field, Select } from "@/components/ui";
import { zoneOptions } from "./zones";

/*
 * Calendar settings (M2, Slice 5c), from the gear in Calendar's header, as Google Calendar's settings keep them: the
 * day a week starts on, a 12 or 24 hour clock, your own time zone (the firm's until you pick one) and a second zone
 * down the gutter. Nothing changes until Save.
 */

/** The Select can't hold an empty value: these stand for "the firm's" and "none". */
const FIRM = "firm";
const NONE = "none";

export function CalendarSettingsDialog({
  open,
  onOpenChange,
  prefs,
  day,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** As they're kept now. */
  prefs: CalendarPrefs;
  /** The day the zones are named for ("EST" or "EDT"). */
  day: string;
  onSaved: (prefs: CalendarPrefsInput) => void;
}) {
  const formId = useId();
  const [weekStart, setWeekStart] = useState<WeekStart>(prefs.weekStart);
  const [clock, setClock] = useState<Clock>(prefs.clock);
  const [zone, setZone] = useState(prefs.ownTimeZone ?? FIRM);
  const [second, setSecond] = useState(prefs.secondTimeZone ?? NONE);
  const [error, setError] = useState<{ field?: CalendarPrefsField; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const note = (field: CalendarPrefsField) => (error?.field === field ? error.message : undefined);

  const firm = prefs.firmTimeZone;
  const firmName = zoneCity(firm) === zoneLabel(day, firm) ? zoneLabel(day, firm) : `${zoneCity(firm)} (${zoneLabel(day, firm)})`;
  const known = [prefs.ownTimeZone, prefs.secondTimeZone, firm].filter((z): z is string => z !== null);

  const save = async () => {
    if (saving) return;
    const value: CalendarPrefsInput = { weekStart, clock, timeZone: zone === FIRM ? null : zone, secondTimeZone: second === NONE ? null : second };
    setSaving(true);
    const result = await saveCalendarPrefs(value).catch(() => ({ ok: false as const, field: undefined, message: "Couldn't save your settings. Try again." }));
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
      title="Settings"
      description="How your calendar reads. Only you see these."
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Week starts on" error={note("weekStart")}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                value={String(weekStart)}
                onValueChange={(v) => setWeekStart(v === "1" ? 1 : 0)}
                options={[
                  { value: "0", label: "Sunday" },
                  { value: "1", label: "Monday" },
                ]}
              />
            )}
          </Field>
          <Field label="Time format" error={note("clock")}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                value={clock}
                onValueChange={(v) => setClock(v === "24" ? "24" : "12")}
                options={[
                  { value: "12", label: "1:00 PM" },
                  { value: "24", label: "13:00" },
                ]}
              />
            )}
          </Field>
        </div>
        <Field label="Your time zone" hint="Every view and new event uses it. An event keeps the zone it was set in." error={note("timeZone")}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              value={zone}
              onValueChange={setZone}
              options={[{ value: FIRM, label: `The firm's: ${firmName}` }, ...zoneOptions(day, known)]}
            />
          )}
        </Field>
        <Field label="Second time zone" hint="Shown beside your own down the side of Day and Week." error={note("secondTimeZone")}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              value={second}
              onValueChange={setSecond}
              options={[{ value: NONE, label: "None" }, ...zoneOptions(day, known)]}
            />
          )}
        </Field>
        {error && !error.field ? (
          <p role="alert" className="text-sm text-danger">
            {error.message}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
