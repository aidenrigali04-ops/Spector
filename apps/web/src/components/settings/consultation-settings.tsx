"use client";

import { useState } from "react";
import { saveConsultations } from "@/app/(paper)/(app)/settings/brand/actions";
import { useShell } from "@/components/shell/shell-context";
import { Button, Field, Segmented, Select } from "@/components/ui";

/*
 * Who takes the consultations booked from the intake form, and for how long (Phase 3, Slice 2). An inquirer picks an
 * open time from that person's working hours, and it lands on their calendar as a consultation for the new lead.
 * Owners and admins change it; everyone else sees it.
 */

const OWNER = "owner";
const LENGTHS = [15, 30, 45, 60] as const;
type Length = (typeof LENGTHS)[number];

export interface ConsultationsView {
  /** The member named; null means the owner takes them. */
  consultWith: string | null;
  /** Who takes them now, by name. */
  takenBy: string | null;
  minutes: Length;
}

export function ConsultationSettings({
  view,
  members,
  canEdit,
}: {
  view: ConsultationsView;
  /** Owners, admins and attorneys, as the menu offers them. */
  members: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const { notify } = useShell();
  const [who, setWho] = useState(view.consultWith ?? OWNER);
  const [minutes, setMinutes] = useState<Length>(view.minutes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = who !== (view.consultWith ?? OWNER) || minutes !== view.minutes;

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await saveConsultations(who === OWNER ? null : who, minutes).catch(() => ({ ok: false as const, message: "The change couldn't be saved. Try again." }));
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    notify("Consultation settings saved");
  };

  return (
    <section aria-labelledby="consult-heading" className="mb-8 rounded-lg border border-line bg-paper p-4">
      <h2 id="consult-heading" className="text-sm font-semibold text-ink">
        Consultations from the form
      </h2>
      <p className="mt-1 text-sm text-muted">
        After sending the form, an inquirer can book a consultation in an open time from this person&apos;s working hours. It lands on their
        calendar, on the new lead. They&apos;re told of every inquiry the form brings, and so are the firm&apos;s owners and admins.
      </p>
      {canEdit ? (
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !saving) void save();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[minmax(0,18rem)_auto] sm:items-end">
            <Field label="Taken by">
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={who}
                  onValueChange={setWho}
                  options={[{ value: OWNER, label: "The firm's owner" }, ...members.map((m) => ({ value: m.id, label: m.name }))]}
                />
              )}
            </Field>
            <Segmented
              aria-label="Length"
              value={String(minutes)}
              onValueChange={(v) => setMinutes(Number(v) as Length)}
              options={LENGTHS.map((m) => ({ value: String(m), label: `${m} min` }))}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div>
            <Button type="submit" size="sm" variant="primary" loading={saving} disabled={!changed}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-2 text-sm text-ink">
          Taken by {view.takenBy ?? "the firm's owner"}, {view.minutes} minutes.
        </p>
      )}
    </section>
  );
}
