"use client";

import { budgetState, formatMoney, parseMoney } from "@spector/core";
import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { type BudgetResult, setMatterBudget } from "@/app/(paper)/(app)/invoices/budget-actions";
import type { MatterBudget } from "@/server/billing/budget";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, DialogClose, Field, Input } from "../ui";

/*
 * A matter's fee budget (M5, Slice 5c): on the matter, a bar of what is used and a way to set it; on the matter's
 * drafts, a line once 80% is used. It warns and never stops anything.
 */

const BAR = { under: "bg-cta", near: "bg-warn-mark", over: "bg-danger" } as const;

/** What is left, or how far past it is. */
function rest(leftCents: number): string {
  if (leftCents > 0) return `${formatMoney(leftCents)} left`;
  return leftCents === 0 ? "None left" : `${formatMoney(-leftCents)} over`;
}

export function BudgetFigure({ matterId, budget }: { matterId: string; budget: MatterBudget }) {
  const [setting, setSetting] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (budget.budgetCents === null && !budget.canSet) return null;
  const at = budget.budgetCents === null ? null : budgetState(budget.usedCents, budget.budgetCents);
  const open = (
    <Button ref={opener} variant="link" size="sm" onClick={() => setSetting(true)}>
      {at ? "Change" : "Set a fee budget"}
    </Button>
  );
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {at ? (
        <>
          <p className="flex items-center justify-between gap-3">
            <span className="text-ink-2">Fee budget</span>
            <span className="text-ink tabular-nums">{formatMoney(budget.budgetCents!)}</span>
          </p>
          <div
            role="meter"
            aria-label="Fee budget used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(at.percent, 100)}
            aria-valuetext={`${at.percent}% used, ${rest(at.leftCents)}`}
            className="h-1.5 overflow-hidden rounded-full bg-line"
          >
            <div className={clsx("h-full rounded-full", BAR[at.state])} style={{ width: `${Math.min(at.percent, 100)}%` }} />
          </div>
          <p className="flex items-center justify-between gap-3 text-xs text-muted">
            <span>
              {formatMoney(budget.usedCents)} used, {at.percent}%. <span className={clsx(at.state === "over" && "text-danger", at.state === "near" && "text-warn")}>{rest(at.leftCents)}.</span>
            </span>
            {budget.canSet ? open : null}
          </p>
        </>
      ) : (
        <p>{open}</p>
      )}
      {setting ? (
        <BudgetDialog
          matterId={matterId}
          budget={budget}
          onClose={() => setSetting(false)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}

function BudgetDialog({ matterId, budget, onClose, onCloseAutoFocus }: { matterId: string; budget: MatterBudget; onClose: () => void; onCloseAutoFocus: (e: Event) => void }) {
  const { notify } = useShell();
  const router = useRouter();
  const formId = useId();
  // The budget as this page last knew it: what a save changes.
  const [was, setWas] = useState(budget.budgetCents);
  const [typed, setTyped] = useState(budget.budgetCents === null ? "" : formatMoney(budget.budgetCents).slice(1));
  const [wrong, setWrong] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const save = (cents: number | null) =>
    start(async () => {
      setFailed(null);
      const done = await setMatterBudget({ matterId, cents, was }).catch((): BudgetResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }));
      if (!done.ok) {
        if (done.now !== undefined) setWas(done.now);
        return setFailed(done.message);
      }
      onClose();
      notify(cents === null ? "Fee budget removed" : `Fee budget set to ${formatMoney(cents)}`);
      // The record is read again, and its Billing section with it.
      router.refresh();
    });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Fee budget"
      description="Whoever leads the matter is told when 80% of it is used, and when all of it is. Nobody is stopped from working or billing."
      footer={
        <>
          {was === null ? null : (
            <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => save(null)}>
              Remove budget
            </Button>
          )}
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const cents = parseMoney(typed);
          if (cents === null || cents <= 0) return setWrong("Enter an amount, like 20,000.");
          save(cents);
        }}
      >
        <Field label="Amount" hint={`Time and flat fees, before tax. Expenses don't count. ${formatMoney(budget.usedCents)} used so far.`} error={wrong ?? undefined}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              inputMode="decimal"
              autoComplete="off"
              placeholder="20,000"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setWrong(null);
              }}
            />
          )}
        </Field>
        {failed ? (
          <p role="alert" className="text-sm text-danger">
            {failed}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

/** On a draft, once 80% of its matter's budget is used. */
export function BudgetNotice({ budget }: { budget: MatterBudget | null }) {
  if (!budget?.budgetCents) return null;
  const at = budgetState(budget.usedCents, budget.budgetCents);
  if (at.state === "under") return null;
  return (
    <Callout tone="warn" title={at.leftCents < 0 ? "This matter is over its fee budget" : at.leftCents === 0 ? "This matter's fee budget is all used" : `This matter has used ${at.percent}% of its fee budget`}>
      {formatMoney(budget.usedCents)} of {formatMoney(budget.budgetCents)}, with this draft and work not billed yet. {rest(at.leftCents)}.
    </Callout>
  );
}
