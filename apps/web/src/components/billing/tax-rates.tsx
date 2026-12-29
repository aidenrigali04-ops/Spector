"use client";

import { formatTaxRate, parseTaxRate } from "@spector/core";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { removeTaxRate, saveTaxRate } from "@/app/(paper)/(app)/settings/invoicing/list-actions";
import { MAX_TAX_NAME, MAX_TAX_PLACE, type TaxRate } from "@/lib/billing-tax";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Checkbox, EmptyState, Field, Input, Table, TBody, TD, TH, THead } from "../ui";
import { CARD, ListIntro, ListSheet, ONLY, settle, useSaving } from "./billing-lists";

/*
 * The firm's sales tax rates in Settings, Invoicing (M5, Slice 5d). Owners and admins keep them; everyone else who sees
 * billing reads them. Spector doesn't say what is taxable, or at what rate.
 */

export function TaxRates({ rates, canManage }: { rates: TaxRate[]; canManage: boolean }) {
  const { notify } = useShell();
  const [editing, setEditing] = useState<TaxRate | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const remove = async (t: TaxRate) => {
    setBusy(t.id);
    const r = await settle(() => removeTaxRate(t.id));
    setBusy(null);
    if (!r.ok) return notify(r.message, { tone: "danger" });
    notify(`Removed ${t.name}. Drafts and invoices that have it keep it.`, {
      undo: { run: async () => (await settle(() => saveTaxRate({ id: null, name: t.name, place: t.place ?? "", ppm: t.ppm, isDefault: t.isDefault }))).ok, done: `${t.name} is back` },
    });
  };
  const add = (
    <Button variant="primary" onClick={() => setEditing("new")}>
      <Plus aria-hidden />
      Add tax rate
    </Button>
  );

  return (
    <>
      <ListIntro action={canManage && rates.length > 0 ? add : null}>
        For a firm whose state taxes legal services. Most states don&apos;t. Each invoice has one rate or none, and a line can be left untaxed.
        {canManage ? null : ONLY}
      </ListIntro>
      <div className={CARD}>
        {rates.length === 0 ? (
          <EmptyState title="No sales tax" action={canManage ? add : undefined}>
            Invoices have no tax until the firm adds a rate here. Your state&apos;s tax department says whether you need one.
          </EmptyState>
        ) : (
          <Table label="Tax rates">
            <THead>
              <tr>
                <TH>Name</TH>
                <TH align="right">Rate</TH>
                {canManage ? (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {rates.map((t) => (
                <tr key={t.id}>
                  <TD className="py-2">
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
                        {t.name}
                        {t.isDefault ? <Badge tone="neutral">On new invoices</Badge> : null}
                      </span>
                      {t.place ? <span className="mt-0.5 line-clamp-2 max-w-[56ch] text-xs text-muted">{t.place}</span> : null}
                    </span>
                  </TD>
                  <TD align="right" className="whitespace-nowrap text-ink tabular-nums">
                    {formatTaxRate(t.ppm)}
                  </TD>
                  {canManage ? (
                    <TD align="right" className="whitespace-nowrap">
                      <span className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} disabled={busy !== null} onClick={() => setEditing(t)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Remove ${t.name}`} loading={busy === t.id} disabled={busy !== null} onClick={() => void remove(t)}>
                          Remove
                        </Button>
                      </span>
                    </TD>
                  ) : null}
                </tr>
              ))}
            </TBody>
          </Table>
        )}
      </div>
      {editing ? <TaxRateSheet key={editing === "new" ? "new" : editing.id} rate={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function TaxRateSheet({ rate, onClose }: { rate: TaxRate | null; onClose: () => void }) {
  const [name, setName] = useState(rate?.name ?? "");
  const [percent, setPercent] = useState(rate ? formatTaxRate(rate.ppm).slice(0, -1) : "");
  const [place, setPlace] = useState(rate?.place ?? "");
  const [isDefault, setIsDefault] = useState(rate?.isDefault ?? false);
  const [percentError, setPercentError] = useState<string | null>(null);
  const percentRef = useRef<HTMLInputElement>(null);
  const form = useSaving(onClose, async () => {
    if (!name.trim()) return { ok: false, field: "name", message: "Give the tax a name." };
    const ppm = parseTaxRate(percent);
    if (ppm === null) {
      setPercentError("Enter a percentage like 7.625, up to 30.");
      percentRef.current?.focus();
      return null;
    }
    const r = await settle(() => saveTaxRate({ id: rate?.id ?? null, name, place, ppm, isDefault }));
    return r.ok ? { ok: true, said: rate ? `Saved ${name.trim()}` : `Added ${name.trim()}` } : r;
  });
  return (
    <ListSheet
      form={form}
      title={rate ? "Edit tax rate" : "Add tax rate"}
      description={rate ? "Invoices already sent stay as they are. A draft says when its rate has changed, and offers the new one." : undefined}
      submit={rate ? "Save" : "Add tax rate"}
      onClose={onClose}
    >
      <Field label="Name" hint="What the client reads on the invoice." error={form.nameError}>
        {(ids) => (
          <Input
            ref={form.nameRef}
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={name}
            maxLength={MAX_TAX_NAME}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              form.clear();
            }}
          />
        )}
      </Field>
      <Field label="Rate" error={percentError ?? undefined}>
        {(ids) => (
          <Input
            ref={percentRef}
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={percent}
            inputMode="decimal"
            trailing="%"
            className="tabular-nums"
            onChange={(e) => {
              setPercent(e.target.value);
              setPercentError(null);
            }}
          />
        )}
      </Field>
      <Field label="Where it applies" optional hint="For the firm. Clients don't see it.">
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={place} maxLength={MAX_TAX_PLACE} onChange={(e) => setPlace(e.target.value)} />}
      </Field>
      <label className="flex min-h-6 items-center gap-2 text-sm">
        <Checkbox checked={isDefault} onCheckedChange={(on) => setIsDefault(on === true)} />
        Add it to new invoices
      </label>
    </ListSheet>
  );
}
