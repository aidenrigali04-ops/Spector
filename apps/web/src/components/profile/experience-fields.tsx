"use client";

import { EXPERIENCE_LIMITS, EXPERIENCE_MAX, type AdNote, type Experience } from "@spector/core";
import { Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { AdNotes } from "./ad-notes";

const EXAMPLE = {
  lawyer: { title: "Partner, family law", place: "Park & Lane LLP", detail: "Custody and support cases, most of them settled before trial." },
  student: { title: "Housing clinic", place: "Rutgers Law School", detail: "Interviewed tenants and drafted answers to eviction complaints." },
};

/**
 * What someone has done, one entry at a time (Settings and onboarding). It starts as one button, so a page with nothing
 * to add stays short. An entry left empty is dropped when it's saved.
 */
export function ExperienceFields({
  student,
  value,
  onChange,
  error,
  notes = [],
  onCertify,
}: {
  student: boolean;
  value: Experience[];
  onChange: (v: Experience[]) => void;
  error?: string;
  /** What the advertising rules say about the entries (S7), each under its own. */
  notes?: AdNote[];
  onCertify?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const goTo = useRef<string | null>(null);
  const eg = student ? EXAMPLE.student : EXAMPLE.lawyer;
  const set = (i: number, patch: Partial<Experience>) => onChange(value.map((r, at) => (at === i ? { ...r, ...patch } : r)));
  const add = () => {
    goTo.current = `[data-experience="${value.length}"] input`;
    onChange([...value, { title: "" }]);
  };
  const remove = (i: number) => {
    goTo.current = "[data-experience-add]";
    onChange(value.filter((_, at) => at !== i));
  };
  // The keyboard follows: into a new entry's first field, and back to the button after one is removed.
  useEffect(() => {
    if (!goTo.current) return;
    root.current?.querySelector<HTMLElement>(goTo.current)?.focus();
    goTo.current = null;
  }, [value.length]);
  return (
    <div ref={root} className="flex flex-col gap-4">
      {value.map((r, i) => (
        <fieldset key={i} data-experience={i} className="flex flex-col gap-3 rounded-lg border border-line p-4">
          <legend className="sr-only">{`Experience ${i + 1}`}</legend>
          <Field label={student ? "What it was" : "Role or matter"} error={error && r.title.trim() === "" && (r.place || r.years || r.detail) ? error : undefined}>
            {(ids) => (
              <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={r.title} maxLength={EXPERIENCE_LIMITS.title} placeholder={i === 0 ? eg.title : undefined} onChange={(e) => set(i, { title: e.target.value })} />
            )}
          </Field>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <Field label="Where" optional>
              {(ids) => <Input id={ids.id} value={r.place ?? ""} maxLength={EXPERIENCE_LIMITS.place} placeholder={i === 0 ? eg.place : undefined} onChange={(e) => set(i, { place: e.target.value })} />}
            </Field>
            <Field label="When" optional>
              {(ids) => <Input id={ids.id} value={r.years ?? ""} maxLength={EXPERIENCE_LIMITS.years} placeholder={i === 0 ? "2019 to now" : undefined} onChange={(e) => set(i, { years: e.target.value })} />}
            </Field>
          </div>
          <Field label="What you did" optional>
            {(ids) => <Textarea id={ids.id} rows={2} value={r.detail ?? ""} maxLength={EXPERIENCE_LIMITS.detail} placeholder={i === 0 ? eg.detail : undefined} onChange={(e) => set(i, { detail: e.target.value })} />}
          </Field>
          <AdNotes notes={notes.filter((n) => n.entry === i)} onCertify={onCertify} />
          <Button type="button" variant="ghost" size="sm" className="self-start" aria-label={`Remove experience ${i + 1}`} onClick={() => remove(i)}>
            Remove
          </Button>
        </fieldset>
      ))}
      {value.length < EXPERIENCE_MAX ? (
        <Button type="button" variant="secondary" className="self-start" data-experience-add="" onClick={add}>
          <Plus aria-hidden className="size-4" />
          {value.length === 0 ? "Add experience" : "Add another"}
        </Button>
      ) : null}
    </div>
  );
}
