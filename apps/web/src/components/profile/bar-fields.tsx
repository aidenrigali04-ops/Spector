"use client";

import { US_STATES, type BarRow, type BarRowErrors } from "@spector/core";
import { Field, Input, Select } from "@/components/ui";

const STATES = US_STATES.map((s) => ({ value: s.code, label: s.name }));

/** One bar admission's three fields, in onboarding's bar step and in Settings → Your profile. */
export function BarFields({ value, errors, onChange }: { value: BarRow; errors: BarRowErrors; onChange: (next: BarRow) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="State admitted" error={errors.state}>
        {(ids) => (
          <Select id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={value.state} placeholder="Choose" onValueChange={(state) => onChange({ ...value, state })} options={STATES} />
        )}
      </Field>
      <Field label="Bar number" error={errors.barNumber}>
        {(ids) => (
          <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} autoComplete="off" value={value.barNumber} maxLength={40} onChange={(e) => onChange({ ...value, barNumber: e.target.value })} />
        )}
      </Field>
      <Field label="Year admitted" error={errors.admittedYear} optional>
        {(ids) => (
          <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="numeric" value={value.admittedYear} maxLength={4} onChange={(e) => onChange({ ...value, admittedYear: e.target.value })} />
        )}
      </Field>
    </div>
  );
}
