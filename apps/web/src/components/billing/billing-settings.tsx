"use client";

import { parseTerms, termsLabel } from "@spector/core";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveBillingSettings } from "@/app/(paper)/(app)/settings/invoicing/actions";
import { DetailList } from "@/app/(paper)/(app)/settings/settings-ui";
import { REMINDER_STEPS, reminderStepText } from "@/lib/billing-email";
import {
  BILLING_SETTINGS_FIELDS,
  changedBillingSettings,
  DEFAULT_TERMS,
  nextInvoiceNumber,
  TIME_INCREMENTS,
  type BillingSettings,
  type BillingSettingsErrors,
  type BillingSettingsField,
  type NextNumber,
} from "@/lib/billing-settings";
import { Section } from "../settings/settings-form";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Checkbox, Field, Input, Radios, Select, Switch, Textarea } from "../ui";

/*
 * Settings, Invoicing (M5, Slice 5d). Owners and admins edit and save once, as Settings, Firm; everyone else who sees
 * billing reads the same values.
 */

const termsText = (terms: string) => {
  const t = parseTerms(terms);
  return t ? termsLabel(t) : terms;
};
const TERMS = DEFAULT_TERMS.map((t) => ({ value: t as string, label: termsText(t) }));

// ───────────────────────────── reading ─────────────────────────────

export function BillingSettingsList({ settings: s, next }: { settings: BillingSettings; next: NextNumber }) {
  const words = (text: string) => (text ? <span className="whitespace-pre-line">{text}</span> : <span className="text-muted">None</span>);
  return (
    <div className="flex flex-col gap-3">
      <DetailList
        rows={[
          { label: "Next invoice", value: nextInvoiceNumber(s, next) },
          { label: "Payment terms", value: termsText(s.defaultTerms) },
          { label: "Memo", value: words(s.memo) },
          { label: "Footer", value: words(s.footer) },
          { label: "How to pay an invoice", value: words(s.paymentInstructions) },
          { label: "How to pay a retainer", value: words(s.trustPaymentInstructions) },
          { label: "Time is rounded up to", value: `${s.timeIncrementMinutes} minutes` },
          { label: "Approval", value: s.approvalRequired ? "The matter's lead attorney, an admin or the owner approves each invoice" : "Not needed" },
          { label: "Payment reminders", value: s.remindersOn ? s.reminderOffsets.map((o, i) => (i === 0 ? capital(reminderStepText(o)) : reminderStepText(o))).join(", ") : "Off" },
          { label: "Tax ID", value: words(s.taxId) },
        ]}
      />
      <p className="text-sm text-muted">Only owners and admins can change these.</p>
    </div>
  );
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ───────────────────────────── editing ─────────────────────────────

/** What is typed: the first number stays text until it is saved, so it can be cleared and typed again. */
type Draft = Omit<BillingSettings, "startingNumber"> & { startingNumber: string };
const toDraft = (s: BillingSettings): Draft => ({ ...s, startingNumber: String(s.startingNumber) });
const fromDraft = (d: Draft): BillingSettings => ({ ...d, startingNumber: /^\d{1,9}$/.test(d.startingNumber.trim()) ? Number(d.startingNumber) : 0 });

export function BillingSettingsForm({ initial, next: nextAtFirst, emailOn }: { initial: BillingSettings; next: NextNumber; emailOn: boolean }) {
  const { notify } = useShell();
  const [saved, setSaved] = useState(initial);
  const [next, setNext] = useState(nextAtFirst);
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [errors, setErrors] = useState<BillingSettingsErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [focusOn, setFocusOn] = useState<{ field: BillingSettingsField } | null>(null);
  const [saving, startSave] = useTransition();
  const refs = useRef<Partial<Record<BillingSettingsField, HTMLElement | null>>>({});
  const id = useId();

  useEffect(() => {
    if (!focusOn) return;
    const el = refs.current[focusOn.field];
    (el?.matches("input, textarea") ? el : el?.querySelector<HTMLElement>("button, input"))?.focus();
  }, [focusOn]);

  const now = fromDraft(draft);
  const dirty = changedBillingSettings(now, saved).length > 0;
  const change = <K extends BillingSettingsField>(field: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [field]: value }));
    setErrors((e) => {
      const rest = { ...e };
      delete rest[field];
      if (field === "remindersOn") delete rest.reminderOffsets;
      return rest;
    });
    setFailure(null);
  };
  const register = (field: BillingSettingsField) => (el: HTMLElement | null) => {
    refs.current[field] = el;
  };

  const submit = () =>
    startSave(async () => {
      const sent = draft;
      const r = await saveBillingSettings({ settings: now, seen: saved });
      if (r.ok) {
        const kept = toDraft(r.settings);
        setSaved(r.settings);
        // What was typed while this was saving stays, unsaved.
        setDraft((d) => Object.fromEntries(BILLING_SETTINGS_FIELDS.map((f) => [f, JSON.stringify(d[f]) === JSON.stringify(sent[f]) ? kept[f] : d[f]])) as unknown as Draft);
        setNext(r.next);
        setErrors({});
        setFailure(null);
        notify("Invoicing settings saved");
        return;
      }
      setErrors(r.errors ?? {});
      const first = BILLING_SETTINGS_FIELDS.find((f) => r.errors?.[f]);
      if (first) setFocusOn({ field: first });
      else setFailure(r.message);
    });

  const words = (field: "memo" | "footer" | "paymentInstructions" | "trustPaymentInstructions", label: string, hint: string, rows = 2) => (
    <Field label={label} optional hint={hint} error={errors[field]}>
      {(ids) => (
        <Textarea
          ref={register(field) as React.Ref<HTMLTextAreaElement>}
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          rows={rows}
          value={draft[field]}
          onChange={(e) => change(field, e.target.value)}
        />
      )}
    </Field>
  );
  // A step set outside this list (by an earlier schedule) is kept and shown.
  const steps = [...REMINDER_STEPS, ...saved.reminderOffsets.filter((o) => !REMINDER_STEPS.some((s) => s.offset === o)).map((o) => ({ offset: o, label: capital(reminderStepText(o)) }))].sort((a, b) => a.offset - b.offset);

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !saving) submit();
      }}
    >
      <Section title="Invoice numbers">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start gap-4">
            <Field label="Prefix" error={errors.numberPrefix} className="w-40">
              {(ids) => (
                <Input
                  ref={register("numberPrefix") as React.Ref<HTMLInputElement>}
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  autoComplete="off"
                  maxLength={6}
                  value={draft.numberPrefix}
                  onChange={(e) => change("numberPrefix", e.target.value.toUpperCase())}
                />
              )}
            </Field>
            {next.taken ? null : (
              <Field label="First number" error={errors.startingNumber} hint="Carry on from your last system." className="w-56">
                {(ids) => (
                  <Input
                    ref={register("startingNumber") as React.Ref<HTMLInputElement>}
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={7}
                    value={draft.startingNumber}
                    onChange={(e) => change("startingNumber", e.target.value)}
                  />
                )}
              </Field>
            )}
          </div>
          <p className="text-sm text-ink-2">
            Your next invoice is <span className="font-medium text-ink tabular-nums">{nextInvoiceNumber(now.startingNumber > 0 ? now : { ...now, startingNumber: saved.startingNumber }, next)}</span>. Numbers never skip or repeat, and start again at 1 each year.
          </p>
        </div>
      </Section>

      <Section title="What invoices say" description="New drafts start with these. Each draft can change them.">
        <div className="flex flex-col gap-5">
          <Field label="Payment terms" error={errors.defaultTerms} className="max-w-56">
            {(ids) => (
              <div ref={register("defaultTerms")}>
                <Select id={ids.id} aria-describedby={ids.describedBy} value={draft.defaultTerms} onValueChange={(v) => change("defaultTerms", v)} options={TERMS} />
              </div>
            )}
          </Field>
          {words("memo", "Memo", "A note to the client, under the total.")}
          {words("footer", "Footer", "Small print at the bottom of the invoice.")}
        </div>
      </Section>

      <Section title="How clients pay" description="For a client who pays by check or wire. A change shows on invoices already sent, on their payment page.">
        <div className="flex flex-col gap-5">
          {words("paymentInstructions", "To pay an invoice", "Where earned fees go: your operating account.", 3)}
          {words("trustPaymentInstructions", "To pay a retainer", "Your trust account, never your operating account. Left empty, the client is asked to contact you.", 3)}
        </div>
      </Section>

      <Section title="Time and approval">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2.5">
            <span className="text-sm font-medium text-ink" aria-hidden>
              Round time up to
            </span>
            <div ref={register("timeIncrementMinutes")}>
              <Radios
                aria-label="Round time up to"
                value={String(draft.timeIncrementMinutes)}
                onValueChange={(v) => change("timeIncrementMinutes", Number(v))}
                options={TIME_INCREMENTS.map((t) => ({ value: String(t.minutes), label: t.label, hint: t.hint }))}
              />
            </div>
            {errors.timeIncrementMinutes ? <p className="text-xs text-danger">{errors.timeIncrementMinutes}</p> : null}
            {draft.timeIncrementMinutes !== saved.timeIncrementMinutes ? (
              <Callout tone="warn" title="Drafts will be worked out again">
                Time that isn&apos;t billed yet and every draft will use the new rounding. A draft whose total changes needs approval again. A write-down that is more than its line&apos;s new amount is lowered to it, and changing back doesn&apos;t raise it. Invoices already issued keep their hours and amounts.
              </Callout>
            ) : null}
          </div>
          <div className="flex flex-col gap-2.5">
            <label className="flex items-center gap-2.5 text-sm font-medium text-ink">
              <Switch checked={draft.approvalRequired} onCheckedChange={(on) => change("approvalRequired", on)} />
              An attorney approves each invoice
            </label>
            <p className="text-sm text-muted">The matter&apos;s lead attorney, an admin or the owner approves a draft before it can be finalized.</p>
            {saved.approvalRequired && !draft.approvalRequired ? (
              <Callout tone="warn" title="Anyone who sees billing could finalize and send">
                Drafts waiting for approval would stop waiting. Credit notes and refunds would no longer need an attorney either.
              </Callout>
            ) : null}
          </div>
        </div>
      </Section>

      <Section title="Payment reminders" description="An open invoice's recipients are emailed once on each day chosen, until it is paid or voided.">
        <div className="flex flex-col gap-4">
          <label className="flex items-center gap-2.5 text-sm font-medium text-ink">
            <Switch checked={draft.remindersOn} onCheckedChange={(on) => change("remindersOn", on)} />
            Send payment reminders
          </label>
          <div ref={register("reminderOffsets")} role="group" aria-label="Reminder days" aria-describedby={errors.reminderOffsets ? `${id}-days-error` : undefined}>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {steps.map((s) => (
                <li key={s.offset} className="flex min-h-6 items-center gap-2">
                  <Checkbox
                    id={`${id}-${s.offset}`}
                    disabled={!draft.remindersOn}
                    checked={draft.reminderOffsets.includes(s.offset)}
                    onCheckedChange={(c) =>
                      change("reminderOffsets", c === true ? [...draft.reminderOffsets, s.offset].sort((a, b) => a - b) : draft.reminderOffsets.filter((o) => o !== s.offset))
                    }
                  />
                  <label htmlFor={`${id}-${s.offset}`} className={draft.remindersOn ? "text-ink" : "text-muted"}>
                    {s.label}
                  </label>
                </li>
              ))}
            </ul>
          </div>
          {errors.reminderOffsets ? (
            <p id={`${id}-days-error`} className="text-xs text-danger">
              {errors.reminderOffsets}
            </p>
          ) : null}
          {emailOn ? null : <p className="text-sm text-muted">Email isn&apos;t set up yet, so none will go until it is.</p>}
        </div>
      </Section>

      <Section title="LEDES files" description="Some corporate clients' billing systems ask for the firm's tax ID on each file.">
        <Field label="Tax ID" optional error={errors.taxId} className="max-w-56">
          {(ids) => (
            <Input
              ref={register("taxId") as React.Ref<HTMLInputElement>}
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              inputMode="numeric"
              autoComplete="off"
              placeholder="12-3456789"
              maxLength={20}
              value={draft.taxId}
              onChange={(e) => change("taxId", e.target.value)}
            />
          )}
        </Field>
      </Section>

      {failure ? <Callout tone="danger">{failure}</Callout> : null}
      <div className="flex items-center justify-end gap-3">
        {dirty && !saving ? <span className="text-sm text-muted">Unsaved changes</span> : null}
        <Button type="submit" variant="primary" disabled={!dirty} loading={saving}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
