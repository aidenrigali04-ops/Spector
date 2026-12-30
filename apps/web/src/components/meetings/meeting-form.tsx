"use client";

import type { MeetingInputField } from "@spector/core/meetings";
import { useId, useState, useTransition } from "react";
import { MatterField, type FoundMatter } from "@/components/calendar/matter-field";
import { ClientCombobox, type PickedClient } from "@/components/docs/client-combobox";
import { Button, Field, Input } from "@/components/ui";

/** What the form holds: the meeting's title, its date and times on its clocks, and what it's filed to. */
export interface MeetingDraft {
  title: string;
  date: string;
  start: string;
  end: string;
  timeZone: string;
  matter: FoundMatter | null;
  client: PickedClient | null;
}

type Save = (input: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; message: string; field?: MeetingInputField }>;

/**
 * A meeting's details: title, when, and the client or matter it's filed to. A matter brings its client; with no
 * matter, a client alone can be chosen. The times are read on the meeting's own time zone; a meeting opened from
 * Calendar keeps its event's.
 */
export function MeetingForm({
  draft,
  submitLabel,
  timeFromCalendar = false,
  onSave,
  onCancel,
}: {
  draft: MeetingDraft;
  submitLabel: string;
  /** Its event has the time: it's shown, and changed on Calendar. */
  timeFromCalendar?: boolean;
  onSave: Save;
  onCancel?: () => void;
}) {
  const [d, setD] = useState(draft);
  const [error, setError] = useState<{ field?: MeetingInputField; message: string } | null>(null);
  const [pending, start] = useTransition();
  const clientId = useId();
  const at = (field: MeetingInputField) => (error?.field === field ? error.message : undefined);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await onSave({
        title: d.title,
        date: d.date,
        start: d.start,
        end: d.end,
        timeZone: d.timeZone,
        matterId: d.matter?.id ?? null,
        clientId: d.matter ? null : (d.client?.id ?? null),
      });
      setError(r.ok ? null : r);
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Title" error={at("title")}>
        {(f) => (
          <Input
            id={f.id}
            aria-describedby={f.describedBy}
            invalid={f.invalid}
            value={d.title}
            onChange={(e) => setD({ ...d, title: e.target.value })}
            maxLength={300}
            required
            autoFocus={!draft.title}
          />
        )}
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]">
        <Field label="Date" error={at("when")} hint={`${timeFromCalendar ? "The time is its event's. Change it on Calendar. " : ""}Times are in ${d.timeZone.replaceAll("_", " ")}.`}>
          {(f) => (
            <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} type="date" disabled={timeFromCalendar} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} required />
          )}
        </Field>
        <Field label="Starts">
          {(f) => <Input id={f.id} type="time" disabled={timeFromCalendar} value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} required step={300} />}
        </Field>
        <Field label="Ends">
          {(f) => <Input id={f.id} type="time" disabled={timeFromCalendar} value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} required step={300} />}
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">
          Matter <span className="ml-0.5 font-normal text-muted"> Optional</span>
        </span>
        <MatterField matter={d.matter} onChange={(matter) => setD({ ...d, matter, client: null })} error={d.matter ? (at("link") ?? null) : null} />
      </div>
      {d.matter ? null : (
        <div>
          <label htmlFor={clientId} className="text-sm font-medium text-ink">
            Client <span className="ml-0.5 font-normal text-muted"> Optional</span>
          </label>
          <div className="mt-1.5">
            <ClientCombobox id={clientId} picked={d.client} onPick={(client) => setD({ ...d, client })} invalid={Boolean(at("link"))} />
          </div>
          {at("link") ? (
            <p role="alert" className="mt-1 text-xs text-danger">
              {at("link")}
            </p>
          ) : null}
        </div>
      )}
      {error && !error.field ? (
        <p role="alert" className="text-sm text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" aria-busy={pending || undefined}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
