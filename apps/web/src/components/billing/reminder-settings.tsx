"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { setInvoiceReminders } from "@/app/(paper)/(app)/invoices/actions";
import { REMINDER_STEPS, reminderStepText } from "@/lib/billing-email";
import { useShell } from "../shell/shell-context";
import { Button, Checkbox, Switch } from "../ui";

/*
 * The firm's payment reminders (M5, slice 3b): on or off, and which days from the due date. Each goes once, to an
 * open invoice's recipients, and none goes once the invoice is paid or void. An owner's or admin's to change.
 */
export function ReminderSettings({ on, offsets, emailOn }: { on: boolean; offsets: number[]; emailOn: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const id = useId();
  const [enabled, setEnabled] = useState(on);
  const [chosen, setChosen] = useState<number[]>(offsets);
  const [pending, start] = useTransition();
  // A step set outside this list (by an earlier schedule) is kept and shown.
  const steps = [...REMINDER_STEPS, ...offsets.filter((o) => !REMINDER_STEPS.some((s) => s.offset === o)).map((o) => ({ offset: o, label: reminderStepText(o) }))].sort((a, b) => a.offset - b.offset);
  const same = enabled === on && chosen.length === offsets.length && chosen.every((o) => offsets.includes(o));

  const save = () =>
    start(async () => {
      const r = await setInvoiceReminders(enabled, chosen);
      if (!r.ok) return notify(`Reminders weren't saved. ${r.message}`, { tone: "danger" });
      notify(enabled ? "Reminders saved." : "Reminders are off.");
      router.refresh();
    });

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-md border border-line p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-title`} className="font-medium text-ink">
          Payment reminders
        </h2>
        <label className="mr-auto flex items-center gap-2 text-ink-2">
          <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Send payment reminders" />
          {enabled ? "On" : "Off"}
        </label>
        <Button size="sm" variant="primary" disabled={pending || same} onClick={save}>
          Save reminders
        </Button>
      </div>
      <p className="text-ink-2">
        An open invoice&apos;s recipients are emailed once on each day chosen. Reminders stop when the invoice is paid or voided.
        {emailOn ? "" : " Email isn't set up yet, so none will go until it is."}
      </p>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => (
          <li key={s.offset} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${s.offset}`}
              disabled={!enabled}
              checked={chosen.includes(s.offset)}
              onCheckedChange={(c) => setChosen((now) => (c === true ? [...now, s.offset].sort((a, b) => a - b) : now.filter((o) => o !== s.offset)))}
            />
            <label htmlFor={`${id}-${s.offset}`} className={enabled ? "text-ink" : "text-muted"}>
              {s.label}
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
