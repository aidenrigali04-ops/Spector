"use client";

import { formatMoney, parseMoney } from "@spector/core";
import { FEE_CHARGE_LABELS, FEE_CHARGES, FEE_DETAIL_MAX, FEE_QUANTITY_MAX, FEE_ROWS_MAX, FEE_SERVICE_MAX, feeTotal, HOURLY_NOTE, type FeeCharge, type FeeRow } from "@spector/core/agreements";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button, Dialog, Field, IconButton, Input, Select } from "@/components/ui";

/*
 * A fee table's rows, filled in: what for, how it's charged and the price. Amounts and the total are worked out. A
 * price may be left for later, and then the agreement can't be sent until it's there.
 */

interface Line {
  key: number;
  service: string;
  detail: string;
  charge: FeeCharge;
  price: string;
  quantity: string;
}

const PRICE_LABEL: Record<FeeCharge, string> = { flat: "Price", hourly: "Rate an hour", each: "Price each" };
const CHARGES = FEE_CHARGES.map((value) => ({ value, label: FEE_CHARGE_LABELS[value] }));

const isEmpty = (l: Line) => !l.service.trim() && !l.detail.trim() && !l.price.trim();
/** The line as a row, or what's wrong with it. */
function rowOf(l: Line): FeeRow | string {
  if (!l.service.trim()) return "Say what this is for.";
  const cents = l.price.trim() ? parseMoney(l.price) : null;
  if (l.price.trim() && (cents === null || cents < 0)) return "Enter the price like 450 or 450.00.";
  const quantity = l.charge === "each" ? Number(l.quantity.trim() || "1") : 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > FEE_QUANTITY_MAX) return `Enter how many, from 1 to ${FEE_QUANTITY_MAX}.`;
  return { service: l.service.trim(), detail: l.detail.trim() || null, charge: l.charge, cents, quantity };
}

export function FeeTableDialog({ rows, onSave, onClose }: { rows: readonly FeeRow[]; onSave: (rows: FeeRow[]) => void; onClose: () => void }) {
  const next = useRef(rows.length + 1);
  const blank = (): Line => ({ key: next.current++, service: "", detail: "", charge: "flat", price: "", quantity: "1" });
  const [lines, setLines] = useState<Line[]>(() =>
    rows.length
      ? rows.map((r, i) => ({ key: i, service: r.service, detail: r.detail ?? "", charge: r.charge, price: r.cents === null ? "" : formatMoney(r.cents).slice(1), quantity: String(r.quantity) }))
      : [{ key: 0, service: "", detail: "", charge: "flat", price: "", quantity: "1" }],
  );
  const [errors, setErrors] = useState<Record<number, string>>({});
  const change = (key: number, to: Partial<Line>) => {
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...to } : l)));
    setErrors((all) => Object.fromEntries(Object.entries(all).filter(([k]) => Number(k) !== key)));
  };
  const move = (i: number, by: -1 | 1) =>
    setLines((all) => {
      const to = [...all];
      [to[i], to[i + by]] = [to[i + by]!, to[i]!];
      return to;
    });

  const read = lines.filter((l) => !isEmpty(l)).map((l) => ({ key: l.key, row: rowOf(l) }));
  const { cents, hourly } = feeTotal(read.map((r) => r.row).filter((r): r is FeeRow => typeof r !== "string"));
  const save = () => {
    const wrong = Object.fromEntries(read.filter((r) => typeof r.row === "string").map((r) => [r.key, r.row as string]));
    if (read.length === 0) wrong[lines[0]!.key] = "Add at least one service.";
    setErrors(wrong);
    if (Object.keys(wrong).length === 0) onSave(read.map((r) => r.row as FeeRow));
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Fee table"
      description="A price you leave empty has to be filled in before the agreement can be sent. A variable goes in as its name in brackets, like [Matter.Name]."
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {rows.length ? "Save" : "Add to the agreement"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <ol className="flex flex-col gap-3">
          {lines.map((l, i) => (
            <li key={l.key} aria-label={l.service.trim() || `Service ${i + 1}`} className="rounded-lg border border-line p-3">
              <div className="flex items-end gap-2">
                <Field label="Service" className="min-w-0 flex-1">
                  {({ id }) => <Input id={id} value={l.service} maxLength={FEE_SERVICE_MAX} placeholder="Review of the lease" onChange={(e) => change(l.key, { service: e.target.value })} />}
                </Field>
                <div className="flex shrink-0">
                  <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp aria-hidden />
                  </IconButton>
                  <IconButton label="Move down" disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown aria-hidden />
                  </IconButton>
                  <IconButton label="Remove" disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
                    <Trash2 aria-hidden />
                  </IconButton>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Field label="How it's charged">
                  {({ id }) => <Select id={id} value={l.charge} onValueChange={(v) => change(l.key, { charge: v as FeeCharge })} options={CHARGES} />}
                </Field>
                <Field label={PRICE_LABEL[l.charge]}>
                  {({ id }) => <Input id={id} inputMode="decimal" value={l.price} placeholder="0.00" onChange={(e) => change(l.key, { price: e.target.value })} />}
                </Field>
                {l.charge === "each" ? (
                  <Field label="How many">{({ id }) => <Input id={id} inputMode="numeric" value={l.quantity} onChange={(e) => change(l.key, { quantity: e.target.value })} />}</Field>
                ) : null}
              </div>
              <Field label="What's included" optional className="mt-2">
                {({ id }) => <Input id={id} value={l.detail} maxLength={FEE_DETAIL_MAX} onChange={(e) => change(l.key, { detail: e.target.value })} />}
              </Field>
              {errors[l.key] ? (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {errors[l.key]}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Button type="button" size="sm" disabled={lines.length >= FEE_ROWS_MAX} onClick={() => setLines((all) => [...all, blank()])}>
            <Plus aria-hidden />
            Add a service
          </Button>
          {cents === null ? null : (
            <p className="text-right text-sm text-ink">
              Total <span className="font-semibold tabular-nums">{formatMoney(cents)}</span>
              {hourly ? <span className="block text-xs text-muted">{HOURLY_NOTE}</span> : null}
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}
