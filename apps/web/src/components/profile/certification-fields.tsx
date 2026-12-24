"use client";

import { CERTIFICATION_APPROVALS, CERTIFICATION_LIMITS, CERTIFICATIONS_MAX, type Certification } from "@spector/core";
import { Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button, Field, Input, Select } from "@/components/ui";

export const NEW_CERTIFICATION: Certification = { field: "", by: "", approved: "none" };

/**
 * Who certified a lawyer, and in what (Settings and onboarding). Like experience, it starts as one button and an entry
 * left empty is dropped when it's saved. Who approves the organization is asked because a page has to say so.
 */
export function CertificationFields({ value, onChange, error }: { value: Certification[]; onChange: (v: Certification[]) => void; error?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const goTo = useRef<string | null>(null);
  const set = (i: number, patch: Partial<Certification>) => onChange(value.map((c, at) => (at === i ? { ...c, ...patch } : c)));
  const add = () => {
    goTo.current = `[data-certification="${value.length}"] input`;
    onChange([...value, NEW_CERTIFICATION]);
  };
  const remove = (i: number) => {
    goTo.current = "[data-certification-add]";
    onChange(value.filter((_, at) => at !== i));
  };
  // The keyboard follows: into a new entry's first field, and back to the button after one is removed.
  useEffect(() => {
    if (!goTo.current) return;
    root.current?.querySelector<HTMLElement>(goTo.current)?.focus();
    goTo.current = null;
  }, [value.length]);
  // A problem shows where the words are missing: in an entry that's half filled in, or else an empty one. Any other is said below.
  const half = value.findIndex((c) => !c.field.trim() !== !c.by.trim());
  const at = !error ? -1 : half >= 0 ? half : value.findIndex((c) => !c.field.trim() && !c.by.trim());
  return (
    <div ref={root} className="@container flex flex-col gap-4">
      {value.map((c, i) => (
        <fieldset key={i} data-certification={i} className="flex flex-col gap-3 rounded-lg border border-line p-4">
          <legend className="sr-only">{`Certification ${i + 1}`}</legend>
          <div className="grid gap-3 @sm:grid-cols-[minmax(0,1fr)_7rem]">
            <Field label="Certified in" error={i === at && !c.field.trim() ? error : undefined}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={c.field}
                  maxLength={CERTIFICATION_LIMITS.field}
                  placeholder={i === 0 ? "Civil trial law" : undefined}
                  onChange={(e) => set(i, { field: e.target.value })}
                />
              )}
            </Field>
            <Field label="Since" optional>
              {(ids) => (
                <Input
                  id={ids.id}
                  inputMode="numeric"
                  value={c.year === undefined ? "" : String(c.year)}
                  placeholder={i === 0 ? "2016" : undefined}
                  onChange={(e) => {
                    const typed = e.target.value.replace(/\D/g, "").slice(0, 4);
                    set(i, { year: typed ? Number(typed) : undefined });
                  }}
                />
              )}
            </Field>
          </div>
          <Field label="Certified by" error={i === at && c.field.trim() ? error : undefined}>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={c.by}
                maxLength={CERTIFICATION_LIMITS.by}
                placeholder={i === 0 ? "National Board of Trial Advocacy" : undefined}
                onChange={(e) => set(i, { by: e.target.value })}
              />
            )}
          </Field>
          <Field label="Who approves that organization?" hint="Your page says so, because many states ask for it.">
            {(ids) => (
              <Select
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={c.approved}
                onValueChange={(v) => set(i, { approved: v as Certification["approved"] })}
                options={CERTIFICATION_APPROVALS.map((a) => ({ value: a.id, label: a.label }))}
              />
            )}
          </Field>
          <Button type="button" variant="ghost" size="sm" className="self-start" aria-label={`Remove certification ${i + 1}`} onClick={() => remove(i)}>
            Remove
          </Button>
        </fieldset>
      ))}
      {error && at < 0 ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      {value.length < CERTIFICATIONS_MAX ? (
        <Button type="button" variant="secondary" className="self-start" data-certification-add="" onClick={add}>
          <Plus aria-hidden className="size-4" />
          {value.length === 0 ? "Add a certification" : "Add another"}
        </Button>
      ) : null}
    </div>
  );
}
