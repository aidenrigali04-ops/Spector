"use client";

import { formatMoney, LEDES_EXPENSE_CODES, parseMoney } from "@spector/core";
import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { removeExpenseType, removeFlatFee, saveExpenseType, saveFlatFee, type ListResult } from "@/app/(paper)/(app)/settings/invoicing/list-actions";
import { MAX_FEE_NAME, MAX_FEE_WORDS, MAX_TYPE_NAME, OTHER_EXPENSE, type FirmExpenseType, type FlatFee } from "@/lib/billing-lists";
import { useShell } from "../shell/shell-context";
import { Button, EmptyState, Field, Input, Select, Sheet, Table, TBody, TD, TH, THead, Textarea } from "../ui";

/*
 * The firm's lists in Settings, Invoicing (M5, Slice 5d): its expense types, and the flat fees it charges often. Owners
 * and admins add and change one in a sheet, and remove one with Undo; everyone else who sees billing reads them.
 */

const LEDES_LABEL = Object.fromEntries(LEDES_EXPENSE_CODES.map((c) => [c.code, c.label]));
const LEDES_OPTIONS = LEDES_EXPENSE_CODES.map((c) => ({ value: c.code, label: `${c.code} ${c.label}` }));

/** An action's answer, or the words for a request that never came back. */
export async function settle<T>(action: () => Promise<ListResult<T>>): Promise<ListResult<T>> {
  try {
    return await action();
  } catch {
    return { ok: false, message: "Couldn't reach Spector. Try again." };
  }
}

/** Says what the list is, with its one action. */
export function ListIntro({ children, action }: { children: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-6 max-sm:flex-col max-sm:gap-3">
      <p className="max-w-[60ch] text-sm text-muted">{children}</p>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** The table's header and last line stay inside the rounded corners. */
export const CARD = "overflow-hidden rounded-lg border border-line bg-card [&_tbody>tr:last-child>td]:border-b-0";
export const ONLY = " Only owners and admins can change it.";

// ───────────────────────────── expense types ─────────────────────────────

export function ExpenseTypes({ types, canManage }: { types: FirmExpenseType[]; canManage: boolean }) {
  const { notify } = useShell();
  const [editing, setEditing] = useState<FirmExpenseType | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const remove = async (t: FirmExpenseType) => {
    setBusy(t.key);
    const r = await settle(() => removeExpenseType(t.key));
    setBusy(null);
    if (!r.ok) return notify(r.message, { tone: "danger" });
    notify(r.kept ? `Removed ${t.name}. Expenses that have it keep it.` : `Removed ${t.name}`, {
      undo: { run: async () => (await settle(() => saveExpenseType({ key: null, name: t.name, ledesCode: t.ledesCode }))).ok, done: `${t.name} is back` },
    });
  };

  return (
    <>
      <ListIntro
        action={
          canManage ? (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden />
              Add type
            </Button>
          ) : null
        }
      >
        What people choose from when they record an expense. The LEDES code is how it goes out in an e-billing file.
        {canManage ? null : ONLY}
      </ListIntro>
      <div className={CARD}>
        <Table label="Expense types">
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>LEDES code</TH>
              {canManage ? (
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              ) : null}
            </tr>
          </THead>
          <TBody>
            {types.map((t) => (
              <tr key={t.key}>
                <TD className="font-medium text-ink">{t.name}</TD>
                <TD className="text-ink-2">
                  <span className="tabular-nums">{t.ledesCode}</span> <span className="text-muted">{LEDES_LABEL[t.ledesCode]}</span>
                </TD>
                {canManage ? (
                  <TD align="right" className="whitespace-nowrap">
                    <span className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} disabled={busy !== null} onClick={() => setEditing(t)}>
                        Edit
                      </Button>
                      {t.key === OTHER_EXPENSE ? null : (
                        <Button size="sm" variant="ghost" aria-label={`Remove ${t.name}`} loading={busy === t.key} disabled={busy !== null} onClick={() => void remove(t)}>
                          Remove
                        </Button>
                      )}
                    </span>
                  </TD>
                ) : null}
              </tr>
            ))}
          </TBody>
        </Table>
      </div>
      {editing ? <ExpenseTypeSheet key={editing === "new" ? "new" : editing.key} type={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function ExpenseTypeSheet({ type, onClose }: { type: FirmExpenseType | null; onClose: () => void }) {
  const [name, setName] = useState(type?.name ?? "");
  const [code, setCode] = useState(type?.ledesCode ?? "E124");
  const form = useSaving(onClose, async () => {
    if (!name.trim()) return { ok: false, field: "name", message: "Give the type a name." };
    const r = await settle(() => saveExpenseType({ key: type?.key ?? null, name, ledesCode: code }));
    return r.ok ? { ok: true, said: type ? `Saved ${name.trim()}` : `Added ${name.trim()}` } : r;
  });
  return (
    <ListSheet
      form={form}
      title={type ? "Edit expense type" : "Add expense type"}
      description={type ? "Expenses that have this type show the new name. Invoices already sent stay as they are." : undefined}
      submit={type ? "Save" : "Add type"}
      onClose={onClose}
    >
      <Field label="Name" error={form.nameError}>
        {(ids) => (
          <Input
            ref={form.nameRef}
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={name}
            maxLength={MAX_TYPE_NAME}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              form.clear();
            }}
          />
        )}
      </Field>
      <Field label="LEDES code" hint="Only e-billing files use it.">
        {(ids) => <Select id={ids.id} aria-describedby={ids.describedBy} value={code} onValueChange={setCode} options={LEDES_OPTIONS} />}
      </Field>
    </ListSheet>
  );
}

// ───────────────────────────── flat fees ─────────────────────────────

export function FlatFees({ fees, canManage }: { fees: FlatFee[]; canManage: boolean }) {
  const { notify } = useShell();
  const [editing, setEditing] = useState<FlatFee | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const remove = async (f: FlatFee) => {
    setBusy(f.id);
    const r = await settle(() => removeFlatFee(f.id));
    setBusy(null);
    if (!r.ok) return notify(r.message, { tone: "danger" });
    notify(`Removed ${f.name}`, {
      undo: { run: async () => (await settle(() => saveFlatFee({ id: null, name: f.name, description: f.description, priceCents: f.priceCents }))).ok, done: `${f.name} is back` },
    });
  };
  const add = (
    <Button variant="primary" onClick={() => setEditing("new")}>
      <Plus aria-hidden />
      Add flat fee
    </Button>
  );

  return (
    <>
      <ListIntro action={canManage && fees.length > 0 ? add : null}>
        Work the firm charges a set price for. Add item on an invoice offers these, and changing one here doesn&apos;t change an invoice.
        {canManage ? null : ONLY}
      </ListIntro>
      <div className={CARD}>
        {fees.length === 0 ? (
          <EmptyState title="No flat fees yet" action={canManage ? add : undefined}>
            A flat fee keeps a price and what the invoice says, such as forming an LLC.
          </EmptyState>
        ) : (
          <Table label="Flat fees">
            <THead>
              <tr>
                <TH>Name</TH>
                <TH align="right">Price</TH>
                {canManage ? (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                ) : null}
              </tr>
            </THead>
            <TBody>
              {fees.map((f) => (
                <tr key={f.id}>
                  <TD className="py-2">
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="font-medium text-ink">{f.name}</span>
                      {f.description === f.name ? null : <span className="mt-0.5 line-clamp-2 max-w-[56ch] text-xs text-muted">{f.description}</span>}
                    </span>
                  </TD>
                  <TD align="right" className="whitespace-nowrap text-ink tabular-nums">
                    {formatMoney(f.priceCents)}
                  </TD>
                  {canManage ? (
                    <TD align="right" className="whitespace-nowrap">
                      <span className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${f.name}`} disabled={busy !== null} onClick={() => setEditing(f)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Remove ${f.name}`} loading={busy === f.id} disabled={busy !== null} onClick={() => void remove(f)}>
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
      {editing ? <FlatFeeSheet key={editing === "new" ? "new" : editing.id} fee={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function FlatFeeSheet({ fee, onClose }: { fee: FlatFee | null; onClose: () => void }) {
  const [name, setName] = useState(fee?.name ?? "");
  const [price, setPrice] = useState(fee ? (fee.priceCents / 100).toFixed(2) : "");
  // Words that only repeat the name follow it when it changes.
  const [words, setWords] = useState(fee && fee.description !== fee.name ? fee.description : "");
  const [priceError, setPriceError] = useState<string | null>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const form = useSaving(onClose, async () => {
    if (!name.trim()) return { ok: false, field: "name", message: "Give the flat fee a name." };
    const cents = parseMoney(price);
    if (cents === null || cents < 0 || cents > 9_999_999_999) {
      setPriceError("Enter the price like 1500 or 1,500.00.");
      priceRef.current?.focus();
      return null;
    }
    const r = await settle(() => saveFlatFee({ id: fee?.id ?? null, name, description: words, priceCents: cents }));
    return r.ok ? { ok: true, said: fee ? `Saved ${name.trim()}` : `Added ${name.trim()}` } : r;
  });
  return (
    <ListSheet form={form} title={fee ? "Edit flat fee" : "Add flat fee"} description={fee ? "Invoices that have it already stay as they are." : undefined} submit={fee ? "Save" : "Add flat fee"} onClose={onClose}>
      <Field label="Name" error={form.nameError}>
        {(ids) => (
          <Input
            ref={form.nameRef}
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={name}
            maxLength={MAX_FEE_NAME}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              form.clear();
            }}
          />
        )}
      </Field>
      <Field label="Price" error={priceError ?? undefined}>
        {(ids) => (
          <Input
            ref={priceRef}
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={price}
            inputMode="decimal"
            leading="$"
            className="tabular-nums"
            onChange={(e) => {
              setPrice(e.target.value);
              setPriceError(null);
            }}
          />
        )}
      </Field>
      <Field label="What the invoice says" optional hint="Left empty, it says the name.">
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} value={words} maxLength={MAX_FEE_WORDS} rows={3} onChange={(e) => setWords(e.target.value)} />}
      </Field>
    </ListSheet>
  );
}

// ───────────────────────────── the sheet ─────────────────────────────

/** Saving a sheet's form: null from `save` when it has said what is wrong by itself. */
export function useSaving(onClose: () => void, save: () => Promise<{ ok: true; said: string } | { ok: false; message: string; field?: "name" } | null>) {
  const { notify } = useShell();
  const [saving, setSaving] = useState(false);
  const [wrong, setWrong] = useState<{ message: string; field?: "name" } | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const submit = async () => {
    if (saving) return;
    setWrong(null);
    setSaving(true);
    const r = await save();
    setSaving(false);
    if (!r) return;
    if (r.ok) {
      notify(r.said);
      return onClose();
    }
    setWrong(r);
    if (r.field === "name") nameRef.current?.focus();
  };
  return { saving, submit, nameRef, clear: () => setWrong(null), nameError: wrong?.field === "name" ? wrong.message : undefined, failure: wrong && !wrong.field ? wrong.message : null };
}

export function ListSheet({
  form,
  title,
  description,
  submit,
  onClose,
  children,
}: {
  form: ReturnType<typeof useSaving>;
  title: string;
  description?: string;
  submit: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const formId = useId();
  return (
    <Sheet
      open
      // Not while it saves: the answer closes it, or says what is wrong.
      onOpenChange={(open) => (open || form.saving ? undefined : onClose())}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose} disabled={form.saving}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={form.saving}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.submit();
        }}
      >
        {children}
        {form.failure ? (
          <p role="alert" className="text-sm text-danger">
            {form.failure}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
