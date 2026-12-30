"use client";

import {
  LINE_KINDS,
  NET_DAYS,
  billableMinutes,
  dueDate,
  formatHours,
  formatMoney,
  formatTaxRate,
  invoiceTotals,
  isDay,
  lineAmountCents,
  parseMoney,
  parseTerms,
  taxLabel,
  termsLabel,
  termsToText,
  type Discount,
  type LineKind,
  type PrebillFinding,
  type Terms,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowLeft, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore, type Dispatch } from "react";
import { checkDraft, draftCredit, finalizeInvoice, moveInvoiceLine, repriceInvoice, requestInvoiceApproval, saveInvoiceDraft, splitInvoiceLine, type Done } from "@/app/(paper)/(app)/invoices/actions";
import { Button, Callout, Dialog, Field, FOCUS_RING, IconButton, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Segmented, Select, Sheet, Textarea } from "@/components/ui";
import { formatDay, formatInstantDay, TYPED_EXPENSE, type DraftInput, type InvoiceDetail, type InvoiceDocData, type InvoiceLine, type InvoiceRecipient } from "@/lib/billing";
import type { FlatFee } from "@/lib/billing-lists";
import { taxNotice, type InvoiceTax, type TaxRate } from "@/lib/billing-tax";
import type { WorkItem } from "@/lib/billing-time";
import type { MatterBudget } from "@/server/billing/budget";
import type { Timekeeper } from "@/server/billing/invoice";
import { ActivityOptions, TaskOptions } from "./code-options";
import { BudgetNotice } from "./matter-budget";
import { NativeSelect } from "./native-select";
import { AgreementTerms } from "./agreement-terms";
import { CheckDescriptions, focusLine } from "./check-descriptions";
import { isFault, PrebillItems, PrebillNote } from "./prebill-findings";
import { UnbilledWork } from "./unbilled-work";

/*
 * The draft invoice's editor (M5, slice 1): the form on the left, the PDF it will become on the right. What is
 * typed is kept as text and read on every change, so the amounts and the total follow each keystroke. The draft
 * saves itself 0.8 seconds after the last change, one save at a time, each naming the version it read; a draft
 * changed in another tab stops saving for good. The database adds the money up again when it saves and when it
 * finalizes: what is shown here is the same sum, done by the same rules in @spector/core.
 */

const InvoicePreview = dynamic(() => import("./invoice-preview").then((m) => m.InvoicePreview), { ssr: false });

const SAVE_AFTER_MS = 800;
const MAX_RECIPIENTS = 20;
const MAX_LINES = 500;
const MAX_TEXT = 2000;
const MAX_COUNT = 100_000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const NO_TIMEKEEPER = "none";
const NO_TAX = "none";
const NO_RATES: TaxRate[] = [];
/** A rate at a percentage: the draft may have one the firm has since changed. */
const keyOf = (rateId: string, ppm: number) => `${rateId}:${ppm}`;
const FAILED = "Something went wrong. Try again.";

const KIND_LABELS: Record<LineKind, string> = { time: "Time", flat_fee: "Flat fee", expense: "Expense", adjustment: "Adjustment" };
const RECIPIENT_KINDS = [
  { value: "to", label: "To" },
  { value: "cc", label: "Cc" },
];
const DISCOUNT_KINDS: { value: DiscountKind; label: string }[] = [
  { value: "none", label: "None" },
  { value: "percent", label: "Percent" },
  { value: "amount", label: "Amount" },
];
const TERMS_OPTIONS = [
  { value: "on_receipt", label: "Due on receipt" },
  ...NET_DAYS.map((days) => ({ value: `net_${days}`, label: `Net ${days}` })),
  { value: "date", label: "On a date" },
];

/* What is typed, as text. */

interface LineState {
  key: number;
  kind: LineKind;
  entryDate: string;
  timekeeperId: string | null;
  /** The name the line came with, for a timekeeper who has since left the firm. */
  timekeeperName: string | null;
  description: string;
  hours: string;
  quantity: string;
  rate: string;
  /** The recorded work the line bills, if it came from Time or Expenses. */
  timeEntryId: string | null;
  expenseId: string | null;
  /** Pre-bill review: bill the line in full, take an amount off, or bill nothing. */
  adjust: Adjust;
  writeDown: string;
  /** Why, for the firm's record. */
  adjustNote: string;
  /** A time line's UTBMS codes; empty is none. */
  taskCode: string;
  activityCode: string;
  /** Marked Not taxed. Kept while the draft has no rate, and only matters with one. */
  untaxed: boolean;
}

type Adjust = "none" | "write_down" | "no_charge";
type LineOp = "split" | "move";

interface RecipientState {
  key: number;
  kind: "to" | "cc";
  name: string;
  email: string;
}

type DiscountKind = "none" | "percent" | "amount";

interface State {
  nextKey: number;
  recipients: RecipientState[];
  lines: LineState[];
  discountKind: DiscountKind;
  discountPercent: string;
  discountAmount: string;
  /** The rate as the draft has it, which may not be what the firm charges by now. */
  tax: InvoiceTax | null;
  /** "on_receipt", "net_30" or "date". */
  termsKind: string;
  dueOn: string;
  memo: string;
  footer: string;
}

type Action =
  | { type: "recipient"; index: number; patch: Partial<Omit<RecipientState, "key">> }
  | { type: "addRecipient" }
  | { type: "removeRecipient"; index: number }
  | { type: "line"; index: number; patch: Partial<Omit<LineState, "key" | "kind">> }
  | { type: "addLine"; kind: LineKind; today: string; timekeeper: Timekeeper | null; fee?: FlatFee }
  | { type: "addWork"; items: WorkItem[] }
  | { type: "removeLine"; index: number }
  | { type: "terms"; kind: string; today: string }
  | { type: "set"; patch: Partial<Pick<State, "discountKind" | "discountPercent" | "discountAmount" | "tax" | "dueOn" | "memo" | "footer">> };

/** Cents as the text in a money field: "1,980.50". */
function moneyText(cents: number): string {
  return formatMoney(cents).replace("$", "");
}

/** Minutes as the hours someone would type: 90 is "1.5", 100 is "1.67" (which reads back as 100). */
function hoursText(minutes: number | null): string {
  return minutes ? String(Math.round((minutes * 100) / 60) / 100) : "";
}

function initialState(invoice: InvoiceDetail): State {
  const terms = parseTerms(invoice.terms) ?? { kind: "net", days: 30 };
  const lines = invoice.lines.map(
    (l, i): LineState => ({
      key: i,
      kind: l.kind,
      entryDate: l.entryDate ?? "",
      timekeeperId: l.timekeeperId,
      timekeeperName: l.timekeeperName,
      description: l.description,
      hours: hoursText(l.minutes),
      quantity: String(l.quantity ?? 1),
      rate: l.rateCents === 0 ? "" : moneyText(l.rateCents),
      timeEntryId: l.timeEntryId ?? null,
      expenseId: l.expenseId ?? null,
      adjust: l.noCharge ? "no_charge" : l.listCents != null ? "write_down" : "none",
      writeDown: l.writeDownCents ? moneyText(l.writeDownCents) : "",
      adjustNote: l.adjustNote ?? "",
      taskCode: l.taskCode ?? "",
      activityCode: l.activityCode ?? "",
      untaxed: l.taxed === false,
    }),
  );
  const recipients = invoice.recipients.map((r, i): RecipientState => ({ key: lines.length + i, ...r }));
  const d = invoice.discount;
  return {
    nextKey: lines.length + recipients.length,
    recipients,
    lines,
    discountKind: d ? d.kind : "none",
    discountPercent: d?.kind === "percent" ? String(d.basisPoints / 100) : "",
    discountAmount: d?.kind === "amount" ? moneyText(d.cents) : "",
    tax: invoice.tax,
    termsKind: terms.kind === "date" ? "date" : termsToText(terms),
    dueOn: terms.kind === "date" ? terms.date : "",
    memo: invoice.memo ?? "",
    footer: invoice.footer ?? "",
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "recipient":
      return { ...state, recipients: state.recipients.map((r, i) => (i === action.index ? { ...r, ...action.patch } : r)) };
    case "addRecipient":
      if (state.recipients.length >= MAX_RECIPIENTS) return state;
      return { ...state, nextKey: state.nextKey + 1, recipients: [...state.recipients, { key: state.nextKey, kind: "to", name: "", email: "" }] };
    case "removeRecipient":
      return { ...state, recipients: state.recipients.filter((_, i) => i !== action.index) };
    case "line":
      return { ...state, lines: state.lines.map((l, i) => (i === action.index ? { ...l, ...action.patch } : l)) };
    case "addLine":
      if (state.lines.length >= MAX_LINES) return state;
      return {
        ...state,
        nextKey: state.nextKey + 1,
        lines: [
          ...state.lines,
          {
            key: state.nextKey,
            kind: action.kind,
            entryDate: action.kind === "time" ? action.today : "",
            // A time line starts as the work of whoever is typing it, when they keep time; they can change it.
            timekeeperId: action.kind === "time" ? (action.timekeeper?.id ?? null) : null,
            timekeeperName: action.kind === "time" ? (action.timekeeper?.name ?? null) : null,
            // One of the firm's flat fees fills the line in. From then on it is the line's own.
            description: action.fee?.description ?? "",
            hours: "",
            quantity: "1",
            rate: action.fee ? moneyText(action.fee.priceCents) : "",
            timeEntryId: null,
            expenseId: null,
            adjust: "none",
            writeDown: "",
            adjustNote: "",
            taskCode: "",
            activityCode: "",
            untaxed: false,
          },
        ],
      };
    case "addWork": {
      // Recorded work as lines: time at its entry's rate, an expense at its cost. Time recorded as no charge
      // keeps its rate and bills nothing, so the client sees what the work was worth.
      const room = Math.max(0, MAX_LINES - state.lines.length);
      const added = action.items.slice(0, room).map(
        (w, i): LineState => ({
          key: state.nextKey + i,
          kind: w.kind,
          entryDate: w.kind === "time" ? w.day : "",
          timekeeperId: w.kind === "time" ? w.personId : null,
          timekeeperName: w.kind === "time" ? w.personName : null,
          description: w.description,
          hours: w.kind === "time" ? hoursText(w.minutes) : "",
          quantity: String(w.quantity ?? 1),
          rate: w.rateCents === 0 ? "" : moneyText(w.rateCents),
          timeEntryId: w.kind === "time" ? w.id : null,
          expenseId: w.kind === "expense" ? w.id : null,
          adjust: w.billable === "no_charge" ? "no_charge" : "none",
          writeDown: "",
          adjustNote: "",
          taskCode: w.taskCode ?? "",
          activityCode: w.activityCode ?? "",
          untaxed: false,
        }),
      );
      return { ...state, nextKey: state.nextKey + added.length, lines: [...state.lines, ...added] };
    }
    case "removeLine":
      return { ...state, lines: state.lines.filter((_, i) => i !== action.index) };
    case "terms":
      return {
        ...state,
        termsKind: action.kind,
        dueOn: action.kind === "date" && !isDay(state.dueOn) ? dueDate(action.today, { kind: "net", days: 30 }) : state.dueOn,
      };
    case "set":
      return { ...state, ...action.patch };
  }
}

/* Reading what was typed. Each answers null for text it can't read. */

const MONEY_SHAPE = "Enter an amount like 1,980.50";
const MONEY_BELOW_ZERO = "Enter an amount of $0.00 or more";

/** A money field: empty is $0.00. Only an adjustment may be below zero. */
function readMoney(text: string, mayBeNegative: boolean): { cents: number; error: string | null } {
  if (!text.trim()) return { cents: 0, error: null };
  const cents = parseMoney(text);
  if (cents === null) return { cents: 0, error: MONEY_SHAPE };
  if (cents < 0 && !mayBeNegative) return { cents: 0, error: MONEY_BELOW_ZERO };
  return { cents, error: null };
}

/** Decimal hours with up to two decimals, as whole minutes; empty is none. */
function readHours(text: string): number | null {
  const t = text.trim();
  if (!t) return 0;
  if (!/^(\d{1,4}(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  const minutes = Math.round((Math.round(Number(t) * 100) * 60) / 100);
  return minutes <= MAX_COUNT ? minutes : null;
}

/** A whole number from 0; empty is 1. */
function readQuantity(text: string): number | null {
  const t = text.trim();
  if (!t) return 1;
  if (!/^\d{1,6}$/.test(t)) return null;
  return Number(t) <= MAX_COUNT ? Number(t) : null;
}

/** A percentage from 0 to 100 with up to two decimals, in basis points; empty is 0. */
function readPercent(text: string): number | null {
  const t = text.trim();
  if (!t) return 0;
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(t)) return null;
  const basisPoints = Math.round(Number(t) * 100);
  return basisPoints <= 10_000 ? basisPoints : null;
}

function emailError(email: string): string | null {
  const t = email.trim();
  return t.length <= 320 && EMAIL.test(t) ? null : "Enter an email address like name@example.com";
}

interface LineRead {
  minutes: number | null;
  quantity: number | null;
  rateCents: number;
  /** What is billed, after a write-down or no charge. */
  amountCents: number;
  /** The line in full, before any adjustment. */
  listCents: number;
  writeDownCents: number;
  noCharge: boolean;
  writeDownError: string | null;
  hoursError: string | null;
  quantityError: string | null;
  rateError: string | null;
  valid: boolean;
}

/** A line read once however many times it is asked for: a line that didn't change keeps its object. */
const lineReads = new WeakMap<LineState, { increment: number; read: LineRead }>();

function readLine(line: LineState, increment: number): LineRead {
  const kept = lineReads.get(line);
  if (kept && kept.increment === increment) return kept.read;
  const time = line.kind === "time";
  const minutes = time ? readHours(line.hours) : null;
  const quantity = time ? null : readQuantity(line.quantity);
  const rate = readMoney(line.rate, line.kind === "adjustment");
  const hoursError = time && minutes === null ? "Enter hours like 1.5" : null;
  const quantityError = !time && quantity === null ? "Enter a whole number, 0 or more" : null;
  const listCents = lineAmountCents({ kind: line.kind, minutes: minutes ?? 0, quantity: quantity ?? 0, rateCents: rate.cents }, increment);
  const adjust: Adjust = line.kind === "adjustment" ? "none" : line.adjust;
  // An empty write-down is none yet: the line bills in full until an amount is typed.
  const off = adjust === "write_down" ? readMoney(line.writeDown, false) : { cents: 0, error: null };
  const writeDownError = off.error ?? (off.cents > listCents ? `Enter ${formatMoney(Math.max(listCents, 0))} or less` : null);
  const writeDownCents = writeDownError ? 0 : off.cents;
  const read: LineRead = {
    minutes,
    quantity,
    rateCents: rate.cents,
    amountCents: adjust === "no_charge" ? 0 : listCents - writeDownCents,
    listCents,
    writeDownCents,
    noCharge: adjust === "no_charge",
    writeDownError,
    hoursError,
    quantityError,
    rateError: rate.error,
    valid: !hoursError && !quantityError && !rate.error && !writeDownError,
  };
  lineReads.set(line, { increment, read });
  return read;
}

function termsOf(termsKind: string, dueOn: string): Terms | null {
  if (termsKind === "date") return isDay(dueOn) ? { kind: "date", date: dueOn } : null;
  return parseTerms(termsKind);
}

function discountOf(state: Pick<State, "discountKind" | "discountPercent" | "discountAmount">): { discount: Discount | null; error: string | null } {
  if (state.discountKind === "percent") {
    const basisPoints = readPercent(state.discountPercent);
    return basisPoints === null ? { discount: null, error: "Enter a percent from 0 to 100, like 12.5" } : { discount: { kind: "percent", basisPoints }, error: null };
  }
  if (state.discountKind === "amount") {
    const amount = readMoney(state.discountAmount, false);
    return amount.error ? { discount: null, error: amount.error } : { discount: { kind: "amount", cents: amount.cents }, error: null };
  }
  return { discount: null, error: null };
}

/** What a save would send, or null while any field can't be read. */
function draftOf(state: State, increment: number): DraftInput | null {
  const terms = termsOf(state.termsKind, state.dueOn);
  const { discount, error } = discountOf(state);
  if (!terms || error) return null;
  if (state.recipients.some((r) => emailError(r.email))) return null;
  const lines: DraftInput["lines"] = [];
  for (const line of state.lines) {
    const read = readLine(line, increment);
    if (!read.valid) return null;
    const time = line.kind === "time";
    lines.push({
      kind: line.kind,
      entryDate: time && isDay(line.entryDate) ? line.entryDate : null,
      timekeeperId: time ? line.timekeeperId : null,
      description: line.description,
      minutes: read.minutes,
      quantity: read.quantity,
      rateCents: read.rateCents,
      timeEntryId: time ? line.timeEntryId : null,
      expenseId: line.kind === "expense" ? line.expenseId : null,
      noCharge: read.noCharge,
      writeDownCents: read.writeDownCents,
      adjustNote: read.noCharge || read.writeDownCents > 0 ? line.adjustNote.trim() : "",
      taskCode: line.taskCode || null,
      activityCode: line.activityCode || null,
      taxed: !line.untaxed,
    });
  }
  return {
    terms: termsToText(terms),
    memo: state.memo,
    footer: state.footer,
    discount,
    tax: state.tax && { rateId: state.tax.rateId, ppm: state.tax.ppm },
    recipients: state.recipients.map((r) => ({ kind: r.kind, name: r.name.trim(), email: r.email.trim() })),
    lines,
  };
}

/* Small pieces of the form. */

const CAPTION = "text-xs text-muted";

function Section({ title, titleId, children }: { title: string; titleId?: string; children: React.ReactNode }) {
  const ownId = useId();
  const id = titleId ?? ownId;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-sm font-semibold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A control under its caption, with its error beneath. The control carries its own aria-label. */
function Cell({ caption, error, errorId, className, children }: { caption: string; error?: string | null; errorId?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={clsx("flex min-w-0 flex-col gap-1", className)}>
      <span aria-hidden className={CAPTION}>
        {caption}
      </span>
      {children}
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A money field: any text while typing, and a readable amount shown as "1,980.50" once it is left. */
function MoneyInput({
  label,
  value,
  onChange,
  error,
  errorId,
  mayBeNegative = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  error: string | null;
  errorId: string;
  mayBeNegative?: boolean;
}) {
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      autoComplete="off"
      placeholder="0.00"
      className="text-right tabular-nums"
      value={value}
      invalid={Boolean(error)}
      aria-describedby={error ? errorId : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        if (!value.trim()) return;
        const read = readMoney(value, mayBeNegative);
        if (!read.error && moneyText(read.cents) !== value) onChange(moneyText(read.cents));
      }}
    />
  );
}

const RecipientRow = memo(function RecipientRow({ recipient, index, dispatch }: { recipient: RecipientState; index: number; dispatch: Dispatch<Action> }) {
  const n = index + 1;
  const errorId = `${useId()}-email`;
  const error = emailError(recipient.email);
  return (
    <li className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
      <Select
        aria-label={`Recipient ${n} type`}
        value={recipient.kind}
        onValueChange={(kind) => dispatch({ type: "recipient", index, patch: { kind: kind === "cc" ? "cc" : "to" } })}
        options={RECIPIENT_KINDS}
      />
      <Input
        aria-label={`Recipient ${n} name`}
        placeholder="Name"
        autoComplete="off"
        maxLength={200}
        value={recipient.name}
        onChange={(e) => dispatch({ type: "recipient", index, patch: { name: e.target.value } })}
      />
      <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 flex-col gap-1 sm:col-span-1 sm:col-start-3 sm:row-start-1">
        <Input
          type="email"
          aria-label={`Recipient ${n} email`}
          placeholder="name@example.com"
          autoComplete="off"
          maxLength={320}
          value={recipient.email}
          invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => dispatch({ type: "recipient", index, patch: { email: e.target.value } })}
        />
        {error ? (
          <p id={errorId} className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <IconButton label={`Remove recipient ${n}`} className="col-start-3 row-start-1 sm:col-start-4" onClick={() => dispatch({ type: "removeRecipient", index })}>
        <Trash2 aria-hidden />
      </IconButton>
    </li>
  );
});

const LineRow = memo(function LineRow({
  line,
  index,
  increment,
  timekeeperOptions,
  takesCodes,
  hasTax,
  dispatch,
  onOp,
}: {
  line: LineState;
  index: number;
  increment: number;
  /** The matter's time is asked for a task and an activity code. */
  takesCodes: boolean;
  /** The draft has a tax rate, so a line can be left out of it. */
  hasTax: boolean;
  timekeeperOptions: { value: string; label: string }[];
  dispatch: Dispatch<Action>;
  onOp: (op: LineOp, index: number) => void;
}) {
  const n = index + 1;
  const id = useId();
  const read = readLine(line, increment);
  const time = line.kind === "time";
  // Once shown, they stay, so choosing None doesn't take the field away.
  const [codesShown, setCodesShown] = useState(line.taskCode !== "" || line.activityCode !== "");
  const codesOpen = time && (takesCodes || codesShown);
  const patch = (p: Partial<Omit<LineState, "key" | "kind">>) => dispatch({ type: "line", index, patch: p });
  const billed = time && read.minutes !== null ? billableMinutes(read.minutes, increment) : 0;
  const adjust: Adjust = line.kind === "adjustment" ? "none" : line.adjust;
  const adjusted = read.noCharge || read.writeDownCents > 0;
  const linked = Boolean(time ? line.timeEntryId : line.kind === "expense" && line.expenseId);
  /** A timekeeper who has left the firm is no longer in the list, and still named on the line. */
  const options =
    line.timekeeperId && !timekeeperOptions.some((o) => o.value === line.timekeeperId)
      ? [...timekeeperOptions, { value: line.timekeeperId, label: line.timekeeperName ?? "Former member" }]
      : timekeeperOptions;
  return (
    <li className="flex flex-col gap-3 rounded-md border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-xs font-medium text-ink-2">{KIND_LABELS[line.kind]}</span>
          {hasTax && line.untaxed ? <span className={CAPTION}>Not taxed</span> : null}
        </span>
        <div className="flex items-center gap-1">
          {line.kind === "adjustment" && !hasTax ? null : (
            <Menu>
              <MenuTrigger asChild>
                <IconButton label={`Line ${n} actions`} size="sm">
                  <MoreHorizontal aria-hidden />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                {line.kind === "adjustment" || adjust === "write_down" ? null : <MenuItem onSelect={() => patch({ adjust: "write_down" })}>Write down</MenuItem>}
                {line.kind === "adjustment" || adjust === "no_charge" ? null : <MenuItem onSelect={() => patch({ adjust: "no_charge", writeDown: "" })}>No charge</MenuItem>}
                {adjust === "none" ? null : <MenuItem onSelect={() => patch({ adjust: "none", writeDown: "", adjustNote: "" })}>Bill in full</MenuItem>}
                {time && !codesOpen ? <MenuItem onSelect={() => setCodesShown(true)}>Add task code</MenuItem> : null}
                {hasTax ? <MenuItem onSelect={() => patch({ untaxed: !line.untaxed })}>{line.untaxed ? "Tax this line" : "Don't tax this line"}</MenuItem> : null}
                {(time && adjust === "none") || linked ? <MenuSeparator /> : null}
                {time && adjust === "none" ? <MenuItem onSelect={() => onOp("split", index)}>Split in two…</MenuItem> : null}
                {linked ? <MenuItem onSelect={() => onOp("move", index)}>Move to another matter…</MenuItem> : null}
              </MenuContent>
            </Menu>
          )}
          <IconButton label={`Remove line ${n}`} size="sm" onClick={() => dispatch({ type: "removeLine", index })}>
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      </div>
      {time ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Cell caption="Date">
            <Input type="date" aria-label={`Line ${n} date`} value={line.entryDate} onChange={(e) => patch({ entryDate: e.target.value })} />
          </Cell>
          <Cell caption="Timekeeper">
            <Select
              aria-label={`Line ${n} timekeeper`}
              value={line.timekeeperId ?? NO_TIMEKEEPER}
              onValueChange={(v) => patch({ timekeeperId: v === NO_TIMEKEEPER ? null : v })}
              options={options}
            />
          </Cell>
        </div>
      ) : null}
      <Cell caption="Description">
        <Textarea
          aria-label={`Line ${n} description`}
          className="min-h-14"
          rows={2}
          maxLength={MAX_TEXT}
          value={line.description}
          onChange={(e) => patch({ description: e.target.value })}
        />
        {line.kind === "expense" && !line.expenseId ? <p className="text-xs text-muted">{TYPED_EXPENSE}</p> : null}
      </Cell>
      <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3">
        {time ? (
          <Cell caption="Hours" error={read.hoursError} errorId={`${id}-hours`}>
            <Input
              aria-label={`Line ${n} hours`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.0"
              className="text-right tabular-nums"
              value={line.hours}
              invalid={Boolean(read.hoursError)}
              aria-describedby={read.hoursError ? `${id}-hours` : undefined}
              onChange={(e) => patch({ hours: e.target.value })}
            />
          </Cell>
        ) : (
          <Cell caption="Quantity" error={read.quantityError} errorId={`${id}-quantity`}>
            <Input
              aria-label={`Line ${n} quantity`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="1"
              className="text-right tabular-nums"
              value={line.quantity}
              invalid={Boolean(read.quantityError)}
              aria-describedby={read.quantityError ? `${id}-quantity` : undefined}
              onChange={(e) => patch({ quantity: e.target.value })}
            />
          </Cell>
        )}
        <Cell caption={time ? "Rate an hour" : "Amount each"} error={read.rateError} errorId={`${id}-rate`}>
          <MoneyInput
            label={time ? `Line ${n} rate` : `Line ${n} amount each`}
            value={line.rate}
            onChange={(rate) => patch({ rate })}
            error={read.rateError}
            errorId={`${id}-rate`}
            mayBeNegative={line.kind === "adjustment"}
          />
        </Cell>
        <div className="col-span-2 flex flex-col items-end gap-1 sm:col-span-1">
          <span aria-hidden className={CAPTION}>
            Amount
          </span>
          <span data-testid={`line-${n}-amount`} className="flex h-8 items-center text-sm font-medium text-ink tabular-nums">
            {formatMoney(read.amountCents)}
          </span>
          {adjusted ? (
            <span data-testid={`line-${n}-was`} className={CAPTION}>
              {read.noCharge ? "No charge, worth " : "Was "}
              {formatMoney(read.listCents)}
            </span>
          ) : null}
          {time && read.minutes !== null && billed !== read.minutes ? <span className={CAPTION}>Billed as {formatHours(billed)} h</span> : null}
        </div>
      </div>
      {codesOpen ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Cell caption="Task code">
            <NativeSelect aria-label={`Line ${n} task code`} value={line.taskCode} onChange={(e) => patch({ taskCode: e.target.value })}>
              <TaskOptions current={line.taskCode} />
            </NativeSelect>
          </Cell>
          <Cell caption="Activity code">
            <NativeSelect aria-label={`Line ${n} activity code`} value={line.activityCode} onChange={(e) => patch({ activityCode: e.target.value })}>
              <ActivityOptions current={line.activityCode} />
            </NativeSelect>
          </Cell>
        </div>
      ) : null}
      {adjust === "none" ? null : (
        <div className="grid grid-cols-1 items-start gap-3 rounded-sm bg-surface p-2.5 sm:grid-cols-3">
          {adjust === "write_down" ? (
            <Cell caption="Write-down" error={read.writeDownError} errorId={`${id}-off`}>
              <MoneyInput label={`Line ${n} write-down`} value={line.writeDown} onChange={(writeDown) => patch({ writeDown })} error={read.writeDownError} errorId={`${id}-off`} />
            </Cell>
          ) : (
            <p className="self-center text-sm text-ink-2">No charge: the client sees the work and its value, and is billed nothing for it.</p>
          )}
          <Cell caption="Reason, for the firm only" className="sm:col-span-2">
            <Input aria-label={`Line ${n} adjustment reason`} maxLength={500} value={line.adjustNote} onChange={(e) => patch({ adjustNote: e.target.value })} />
          </Cell>
        </div>
      )}
    </li>
  );
});

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-ink tabular-nums">{children}</dd>
    </div>
  );
}

const WIDE = "(min-width: 1024px)";
function onWide(changed: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

export function InvoiceEditor({
  invoice,
  timekeepers,
  today,
  me,
  unbilled = [],
  matters = [],
  creditCents: creditAtLoad = 0,
  budget: budgetAtLoad = null,
  flatFees = [],
  taxRates = NO_RATES,
  takesCodes = false,
  emailOn = false,
  termsOn = false,
  wordsOn = false,
}: {
  /** The matter has a signed agreement, and Spector may be asked to read its terms. */
  termsOn?: boolean;
  /** Whether Spector may be asked for better words for its time lines. */
  wordsOn?: boolean;
  /** Whether Spector can send email here, so the review can offer "Finalize and send". */
  emailOn?: boolean;
  invoice: InvoiceDetail;
  timekeepers: Timekeeper[];
  today: string;
  /** The person typing, for a new time line's timekeeper. */
  me: string;
  /** The matter's unbilled work when the page loaded, for the count on "Add unbilled work". */
  unbilled?: WorkItem[];
  /** The matters the reader can bill on, for moving a line's work. */
  matters?: { id: string; label: string }[];
  /** The client's credit this draft can use, as the page loaded. */
  creditCents?: number;
  /** The matter's fee budget, as the page loaded. */
  budget?: MatterBudget | null;
  /** The firm's flat fees, to add a line from. */
  flatFees?: FlatFee[];
  /** The firm's sales tax rates now. A firm with none is never asked about tax. */
  taxRates?: TaxRate[];
  /** This matter's time is asked for a task and an activity code. */
  takesCodes?: boolean;
}) {
  // Read again with each save: this draft is part of what is used.
  const [budget, setBudget] = useState(budgetAtLoad);
  const mine = timekeepers.find((t) => t.id === me) ?? null;
  const router = useRouter();
  const id = invoice.id;
  const increment = invoice.firm.timeIncrementMinutes;
  const [state, dispatch] = useReducer(reducer, invoice, initialState);

  /* The draft as it stands: what a save would send, the amounts and the PDF's data. */
  const built = useMemo(() => {
    const input = draftOf(state, increment);
    return { input, json: input ? JSON.stringify(input) : null };
  }, [state, increment]);

  const timekeeperOptions = useMemo(() => [{ value: NO_TIMEKEEPER, label: "No timekeeper" }, ...timekeepers.map((t) => ({ value: t.id, label: t.name }))], [timekeepers]);

  const docLines = useMemo(() => {
    const names = new Map(timekeepers.map((t) => [t.id, t.name]));
    return state.lines.map((line): InvoiceLine => {
      const read = readLine(line, increment);
      const time = line.kind === "time";
      return {
        kind: line.kind,
        entryDate: time && isDay(line.entryDate) ? line.entryDate : null,
        timekeeperId: time ? line.timekeeperId : null,
        timekeeperName: time && line.timekeeperId ? (names.get(line.timekeeperId) ?? line.timekeeperName) : null,
        description: line.description,
        minutes: time ? (read.minutes ?? 0) : null,
        quantity: time ? null : (read.quantity ?? 0),
        rateCents: read.rateCents,
        amountCents: read.amountCents,
        listCents: read.noCharge || read.writeDownCents > 0 ? read.listCents : null,
        writeDownCents: read.writeDownCents,
        noCharge: read.noCharge,
        taxed: !line.untaxed,
      };
    });
  }, [state.lines, timekeepers, increment]);

  const { discountKind, discountPercent, discountAmount } = state;
  const discount = useMemo(() => discountOf({ discountKind, discountPercent, discountAmount }), [discountKind, discountPercent, discountAmount]);
  // A rate that was only renamed is by its new name, as the database has it once the draft is saved or finalized.
  const tax = useMemo(() => state.tax && { ...state.tax, name: taxRates.find((r) => keyOf(r.id, r.ppm) === keyOf(state.tax!.rateId, state.tax!.ppm))?.name ?? state.tax.name }, [state.tax, taxRates]);
  const totals = useMemo(() => invoiceTotals(docLines, discount.discount, tax?.ppm ?? null), [docLines, discount, tax]);
  const [asksTax] = useState(taxRates.length > 0 || invoice.tax !== null);
  const taxOptions = useMemo(() => {
    const now = taxRates.map((r) => ({ value: keyOf(r.id, r.ppm), label: taxLabel(r.name, r.ppm) }));
    const has = tax ? keyOf(tax.rateId, tax.ppm) : NO_TAX;
    // What the draft has, while it has it: a rate since changed or removed can be left, not chosen.
    return [{ value: NO_TAX, label: "None" }, ...now, ...(tax && !now.some((o) => o.value === has) ? [{ value: has, label: taxLabel(tax.name, tax.ppm) }] : [])];
  }, [taxRates, tax]);
  const chooseTax = (key: string) => {
    const rate = taxRates.find((r) => keyOf(r.id, r.ppm) === key);
    if (rate) dispatch({ type: "set", patch: { tax: { rateId: rate.id, name: rate.name, ppm: rate.ppm } } });
    else if (key === NO_TAX) dispatch({ type: "set", patch: { tax: null } });
  };
  const changedTax = taxNotice(tax, taxRates);
  const terms = useMemo(() => termsOf(state.termsKind, state.dueOn), [state.termsKind, state.dueOn]);
  const docRecipients = useMemo(() => state.recipients.map((r): InvoiceRecipient => ({ kind: r.kind, name: r.name.trim(), email: r.email.trim() })), [state.recipients]);

  const replacesNumber = invoice.revisionOf?.number ?? null;
  const docData = useMemo(
    (): InvoiceDocData => ({
      replacesNumber,
      draft: true,
      number: null,
      issuedOn: null,
      dueOn: null,
      terms: terms ? termsToText(terms) : invoice.terms,
      clientName: invoice.clientName,
      clientAddress: invoice.clientAddress,
      recipients: docRecipients,
      matterName: invoice.matterName,
      matterNumber: invoice.matterNumber,
      lines: docLines,
      discount: discount.discount,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      tax,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
      memo: state.memo.trim() || null,
      footer: state.footer.trim() || null,
      firm: invoice.firm,
    }),
    [replacesNumber, terms, invoice.terms, invoice.clientName, invoice.clientAddress, invoice.matterName, invoice.matterNumber, invoice.firm, docRecipients, docLines, discount, tax, totals, state.memo, state.footer],
  );

  /* Saving. The refs are the truth a save reads; the state beside them is what the header shows. */
  const [initialJson] = useState(built.json);
  const [savedJson, setSavedJson] = useState(initialJson);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ message: string; json: string } | null>(null);
  const [stale, setStale] = useState<string | null>(null);
  const versionRef = useRef(invoice.version);
  const latestRef = useRef(built);
  const savedRef = useRef(initialJson);
  const timerRef = useRef<number | null>(null);
  const runningRef = useRef<Promise<boolean> | null>(null);
  /** Set when the draft changed in another tab: nothing saves after that. */
  const deadRef = useRef(false);

  const cancelTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const saveOnce = useCallback(
    async (input: DraftInput, json: string): Promise<boolean> => {
      setSaving(true);
      setFailure(null);
      let result: Awaited<ReturnType<typeof saveInvoiceDraft>>;
      try {
        result = await saveInvoiceDraft(id, versionRef.current, input);
      } catch {
        result = { ok: false, message: FAILED };
      }
      runningRef.current = null;
      setSaving(false);
      if (result.ok) {
        versionRef.current = result.version;
        savedRef.current = json;
        setSavedJson(json);
        setBudget(result.budget);
        return true;
      }
      if (result.stale) {
        deadRef.current = true;
        cancelTimer();
        setStale(result.message);
        return false;
      }
      setFailure({ message: result.message, json });
      return false;
    },
    [id, cancelTimer],
  );

  /** Saves now: waits for a save under way, then saves whatever is unsaved. True once the draft is saved. */
  const flush = useCallback(async (): Promise<boolean> => {
    cancelTimer();
    for (;;) {
      if (runningRef.current) {
        await runningRef.current;
        continue;
      }
      if (deadRef.current) return false;
      const { input, json } = latestRef.current;
      if (!input || json === null) return false;
      if (json === savedRef.current) return true;
      const run = saveOnce(input, json);
      runningRef.current = run;
      if (!(await run)) return false;
    }
  }, [cancelTimer, saveOnce]);

  useEffect(() => {
    latestRef.current = built;
    if (deadRef.current) return;
    cancelTimer();
    if (built.json === null || built.json === savedRef.current) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, SAVE_AFTER_MS);
  }, [built, cancelTimer, flush]);
  // Leaving the editor inside the app (a sidebar link) saves what was typed, as Back does.
  useEffect(
    () => () => {
      cancelTimer();
      if (!deadRef.current && latestRef.current.json !== null && latestRef.current.json !== savedRef.current) void flush();
    },
    [cancelTimer, flush],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (deadRef.current) return;
      if (timerRef.current === null && runningRef.current === null && latestRef.current.json === savedRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const invalid = built.json === null;
  const dirty = built.json !== savedJson;
  const status = saving ? "Saving…" : invalid || stale || (failure && failure.json === built.json) ? "Not saved" : dirty ? "Unsaved changes" : "Draft saved";

  /* The review sheet. Its key is made when it opens and kept while it is open. */
  const [review, setReview] = useState<{ key: string; version: number } | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const reviewBusyRef = useRef(false);
  const finalizingRef = useRef(false);

  // The client's credit it can use, read again for each review: another invoice may have used it since the page opened.
  const [creditCents, setCreditCents] = useState(creditAtLoad);
  // What it will pay, as the database works it out on finalizing.
  const creditUsed = Math.max(0, Math.min(creditCents, totals.totalCents));
  const readCredit = useCallback(async () => {
    const read = await draftCredit(id).catch(() => null);
    if (read?.ok) setCreditCents(read.cents);
  }, [id]);
  // What the draft was checked against as the review opened; null when that couldn't be done.
  const [findings, setFindings] = useState<PrebillFinding[] | null>(null);
  const readChecks = useCallback(async () => {
    const read = await checkDraft(id).catch(() => null);
    setFindings(read?.ok ? read.findings : null);
  }, [id]);
  /** The line a finding was pressed for: the review closes on it. */
  const goToRef = useRef<number | null>(null);
  const reviewButtonRef = useRef<HTMLButtonElement>(null);

  const openReview = useCallback(async () => {
    if (reviewBusyRef.current || deadRef.current) return;
    reviewBusyRef.current = true;
    if (await flush()) {
      await Promise.all([readCredit(), readChecks()]);
      setFinalizeError(null);
      setReview({ key: crypto.randomUUID(), version: versionRef.current });
    } else {
      reviewBusyRef.current = false;
    }
  }, [flush, readCredit, readChecks]);

  const closeReview = () => {
    if (finalizingRef.current) return;
    reviewBusyRef.current = false;
    setReview(null);
  };

  const goToLine = (n: number) => {
    goToRef.current = n;
    closeReview();
  };

  const finalize = async (thenSend = false) => {
    if (!review || finalizingRef.current) return;
    finalizingRef.current = true;
    setFinalizing(true);
    setFinalizeError(null);
    let result: Awaited<ReturnType<typeof finalizeInvoice>>;
    try {
      result = await finalizeInvoice(id, review.key, versionRef.current, creditUsed);
    } catch {
      result = { ok: false, message: FAILED };
    }
    if (result.ok) {
      // "Finalize and send" opens the invoice with its email ready to read and send.
      router.push(thenSend ? `/invoices/${id}?send=1` : `/invoices/${id}`);
      return;
    }
    if (result.creditChanged) await readCredit();
    finalizingRef.current = false;
    setFinalizing(false);
    setFinalizeError(result.message);
  };

  /* Pre-bill review: what the database does to the saved draft. The draft is saved first, then read again. */
  const [op, setOp] = useState<{ kind: LineOp | "reprice"; index: number } | null>(null);
  const [opBusy, setOpBusy] = useState(false);
  const [opError, setOpError] = useState<string | null>(null);
  const [opNote, setOpNote] = useState<string | null>(null);
  const [splitHours, setSplitHours] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [moveNote, setMoveNote] = useState("");
  /* A line added from the menu gets the keyboard once the menu has closed. */
  const linesRef = useRef<HTMLOListElement>(null);
  const lineAdded = useRef(false);
  const addLine = (line: { kind: LineKind; timekeeper: Timekeeper | null; fee?: FlatFee }) => {
    lineAdded.current = true;
    dispatch({ type: "addLine", today, ...line });
  };

  const openOp = useCallback((kind: LineOp | "reprice", index: number) => {
    setOpError(null);
    setOpNote(null);
    setSplitHours("");
    setMoveTo("");
    setMoveNote("");
    setOp({ kind, index });
  }, []);
  const runOp = async (run: (version: number) => Promise<Done<{ changed?: boolean }>>) => {
    setOpBusy(true);
    setOpError(null);
    if (!(await flush())) {
      setOpBusy(false);
      return setOpError(deadRef.current ? "This draft changed in another tab. Reload to see it." : "Fix the highlighted fields first, so the draft can be saved.");
    }
    let result: Done<{ changed?: boolean }>;
    try {
      result = await run(versionRef.current);
    } catch {
      result = { ok: false, message: FAILED };
    }
    if (!result.ok) {
      setOpBusy(false);
      return setOpError(result.message);
    }
    if (result.changed === false) {
      setOpBusy(false);
      setOp(null);
      return setOpNote("Every time line is already at today's rate.");
    }
    // The draft changed underneath this form: nothing more is saved from it, and the page reads it again.
    deadRef.current = true;
    cancelTimer();
    window.location.reload();
  };
  const opLine = op && op.kind !== "reprice" ? state.lines[op.index] : undefined;
  const opMinutes = opLine ? (readLine(opLine, increment).minutes ?? 0) : 0;
  const splitMinutes = readHours(splitHours);
  const splitOk = splitMinutes !== null && splitMinutes >= 1 && splitMinutes < opMinutes;
  const moveOptions = useMemo(() => matters.filter((m) => m.id !== invoice.matterId).map((m) => ({ value: m.id, label: m.label })), [matters, invoice.matterId]);

  /* Asking for approval, from the review sheet. */
  const [askNote, setAskNote] = useState("");
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    if (asking) return;
    setAsking(true);
    setFinalizeError(null);
    let result: Done;
    try {
      result = (await flush()) ? await requestInvoiceApproval(id, versionRef.current, askNote) : { ok: false, message: "Fix the highlighted fields first, so the draft can be saved." };
    } catch {
      result = { ok: false, message: FAILED };
    }
    if (result.ok) return router.push(`/invoices/${id}`);
    setAsking(false);
    setFinalizeError(result.message);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        void flush();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void openReview();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flush, openReview]);

  /* The preview is open on a wide window and closed on a narrow one until the person says otherwise. */
  const wide = useSyncExternalStore(
    onWide,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
  const [previewChoice, setPreviewChoice] = useState<boolean | null>(null);
  const showPreview = previewChoice ?? wide;

  const back = `/invoices/${id}`;
  const memoId = useId();
  const footerId = useId();
  const discountErrorId = useId();
  const termsNoteId = useId();
  const dueErrorId = useId();
  const dueIfToday = terms ? formatDay(dueDate(today, terms)) : null;
  const toAndCc = docRecipients.filter((r) => r.email);
  // What a client would send back: said in the review, never a bar to finalizing.
  const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("N", String(n)));
  const noKeeper = state.lines.filter((l) => l.kind === "time" && !l.timekeeperId).length;
  const noWords = state.lines.filter((l) => !l.description.trim()).length;
  const noAmount = docLines.filter((l) => l.amountCents === 0).length;
  // A request stands until the draft changes: any edit here means asking again.
  const requested = Boolean(invoice.review.requestedAt) && savedJson === initialJson && !dirty;
  const reviewNotes = [
    noKeeper ? count(noKeeper, "1 time line names no timekeeper.", "N time lines name no timekeeper.") : null,
    noWords ? count(noWords, "1 line has no description.", "N lines have no description.") : null,
    noAmount ? count(noAmount, "1 line is for $0.00.", "N lines are for $0.00.") : null,
    toAndCc.length === 0 ? "Nobody is named under Bill to." : null,
    changedTax?.message ?? null,
  ].filter((n): n is string => n !== null);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-paper px-4 py-3 sm:px-6">
        <Link
          href={back}
          className={clsx("inline-flex items-center gap-1 rounded-sm text-sm text-ink-2 hover:text-ink", FOCUS_RING)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            void (async () => {
              if ((await flush()) || deadRef.current) router.push(back);
            })();
          }}
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          Back
        </Link>
        <div className="mr-auto min-w-0">
          <p className="text-base font-semibold text-ink">Draft invoice</p>
          <p className="truncate text-sm text-muted">
            {invoice.clientName} · {invoice.matterName}
            {invoice.matterNumber ? ` (${invoice.matterNumber})` : ""}
          </p>
        </div>
        <p role="status" className={clsx("text-sm", status === "Not saved" ? "text-danger" : "text-muted")}>
          {status}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" aria-pressed={showPreview} onClick={() => setPreviewChoice(!showPreview)}>
            {showPreview ? "Hide preview" : "Show preview"}
          </Button>
          <Button disabled={Boolean(stale)} onClick={() => void flush()}>
            Save draft
          </Button>
          <Button ref={reviewButtonRef} variant="primary" disabled={Boolean(stale)} onClick={() => void openReview()}>
            Review invoice
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <div className="flex min-w-0 flex-col gap-8 px-4 py-6 sm:px-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {stale ? (
            <Callout
              tone="danger"
              action={
                <Button size="sm" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              }
            >
              {stale}
            </Callout>
          ) : failure ? (
            <Callout tone="danger">{failure.message}</Callout>
          ) : null}
          {invalid && !stale ? <p className="text-sm text-muted">Fix the highlighted fields to save.</p> : null}
          {invoice.review.returnNote ? (
            <Callout tone="warn" title={`${invoice.review.returnedByName ?? "The approver"} sent this draft back`}>
              <span className="whitespace-pre-line">{invoice.review.returnNote}</span>
            </Callout>
          ) : invoice.approval === "approved" ? (
            <Callout title={`Approved${invoice.review.approvedByName ? ` by ${invoice.review.approvedByName}` : ""}`}>Any change to this draft means it needs approval again.</Callout>
          ) : null}
          <BudgetNotice budget={budget} />

          <Section title="Bill to">
            <p className="text-sm text-ink">{invoice.clientName}</p>
            {state.recipients.length ? (
              <ul className="flex flex-col gap-3">
                {state.recipients.map((r, i) => (
                  <RecipientRow key={r.key} recipient={r} index={i} dispatch={dispatch} />
                ))}
              </ul>
            ) : null}
            <div>
              <Button size="sm" disabled={state.recipients.length >= MAX_RECIPIENTS} onClick={() => dispatch({ type: "addRecipient" })}>
                <Plus aria-hidden />
                Add recipient
              </Button>
            </div>
          </Section>

          <Section title="Items">
            {state.lines.length ? (
              <ol ref={linesRef} className="flex flex-col gap-3">
                {state.lines.map((line, i) => (
                  <LineRow key={line.key} line={line} index={i} increment={increment} timekeeperOptions={timekeeperOptions} takesCodes={takesCodes} hasTax={tax !== null} dispatch={dispatch} onOp={openOp} />
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted">No lines yet.</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Menu>
                <MenuTrigger asChild>
                  <Button size="sm" disabled={state.lines.length >= MAX_LINES}>
                    <Plus aria-hidden />
                    Add item
                  </Button>
                </MenuTrigger>
                <MenuContent
                  onCloseAutoFocus={(e) => {
                    if (!lineAdded.current) return;
                    lineAdded.current = false;
                    // On to the new line, which is above the button.
                    e.preventDefault();
                    linesRef.current?.querySelector<HTMLElement>(":scope > li:last-child textarea")?.focus();
                  }}
                >
                  {LINE_KINDS.map((kind) => (
                    <MenuItem key={kind} onSelect={() => addLine({ kind, timekeeper: mine })}>
                      {KIND_LABELS[kind]}
                    </MenuItem>
                  ))}
                  {flatFees.length > 0 ? (
                    <>
                      <MenuSeparator />
                      <MenuLabel>Your flat fees</MenuLabel>
                      {flatFees.map((fee) => (
                        <MenuItem key={fee.id} onSelect={() => addLine({ kind: "flat_fee", timekeeper: null, fee })}>
                          <span className="min-w-0 flex-1 truncate">{fee.name}</span>
                          <span className="text-muted tabular-nums">{formatMoney(fee.priceCents)}</span>
                        </MenuItem>
                      ))}
                    </>
                  ) : null}
                </MenuContent>
              </Menu>
              <UnbilledWork
                matterId={invoice.matterId}
                initial={unbilled}
                linked={state.lines}
                room={MAX_LINES - state.lines.length}
                onAdd={(items) => dispatch({ type: "addWork", items })}
              />
              {state.lines.some((l) => l.kind === "time" && l.timekeeperId) ? (
                <Button size="sm" variant="ghost" disabled={Boolean(stale)} onClick={() => openOp("reprice", 0)}>
                  Update to today&apos;s rates
                </Button>
              ) : null}
              {wordsOn && state.lines.some((l) => l.kind === "time" && l.description.trim()) ? (
                <CheckDescriptions me={me} invoiceId={id} lines={state.lines} disabled={Boolean(stale)} save={flush} onWords={(n, description) => dispatch({ type: "line", index: n - 1, patch: { description } })} />
              ) : null}
            </div>
            {opNote ? (
              <p role="status" className="text-sm text-muted">
                {opNote}
              </p>
            ) : null}
          </Section>

          <Section title="Discount">
            <Segmented aria-label="Discount" value={state.discountKind} onValueChange={(kind) => dispatch({ type: "set", patch: { discountKind: kind } })} options={DISCOUNT_KINDS} />
            {state.discountKind === "none" ? null : (
              <div className="flex max-w-48 flex-col gap-1">
                {state.discountKind === "percent" ? (
                  <Input
                    aria-label="Discount percent"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    className="text-right tabular-nums"
                    trailing="%"
                    value={state.discountPercent}
                    invalid={Boolean(discount.error)}
                    aria-describedby={discount.error ? discountErrorId : undefined}
                    onChange={(e) => dispatch({ type: "set", patch: { discountPercent: e.target.value } })}
                  />
                ) : (
                  <MoneyInput
                    label="Discount amount"
                    value={state.discountAmount}
                    onChange={(text) => dispatch({ type: "set", patch: { discountAmount: text } })}
                    error={discount.error}
                    errorId={discountErrorId}
                  />
                )}
                {discount.error ? (
                  <p id={discountErrorId} className="text-xs text-danger">
                    {discount.error}
                  </p>
                ) : null}
              </div>
            )}
          </Section>

          {asksTax ? (
            <Section title="Tax">
              <div className="max-w-sm">
                <Select aria-label="Tax" value={tax ? keyOf(tax.rateId, tax.ppm) : NO_TAX} onValueChange={chooseTax} options={taxOptions} />
              </div>
              {changedTax ? (
                <Callout
                  tone="warn"
                  action={
                    changedTax.now ? (
                      <Button size="sm" onClick={() => chooseTax(keyOf(changedTax.now!.id, changedTax.now!.ppm))}>
                        Use {formatTaxRate(changedTax.now.ppm)}
                      </Button>
                    ) : undefined
                  }
                >
                  {changedTax.message}
                </Callout>
              ) : null}
            </Section>
          ) : null}

          <Section title="Totals">
            <dl className="flex max-w-sm flex-col gap-1.5">
              <Row label="Subtotal">{formatMoney(totals.subtotalCents)}</Row>
              {totals.discountCents > 0 ? <Row label="Discount">{formatMoney(-totals.discountCents)}</Row> : null}
              {tax ? <Row label={taxLabel(tax.name, tax.ppm)}>{formatMoney(totals.taxCents)}</Row> : <Row label="Tax">None</Row>}
              <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2 text-base font-semibold text-ink">
                <dt>Total due</dt>
                <dd data-testid="invoice-total" className="tabular-nums">
                  {formatMoney(totals.totalCents)}
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Terms">
            <div className="flex max-w-sm flex-col gap-2">
              <Select aria-label="Terms" aria-describedby={termsNoteId} value={state.termsKind} onValueChange={(kind) => dispatch({ type: "terms", kind, today })} options={TERMS_OPTIONS} />
              {state.termsKind === "date" ? (
                <>
                  <Input
                    type="date"
                    aria-label="Due date"
                    min={today}
                    value={state.dueOn}
                    invalid={!terms}
                    aria-describedby={terms ? undefined : dueErrorId}
                    onChange={(e) => dispatch({ type: "set", patch: { dueOn: e.target.value } })}
                  />
                  {terms ? null : (
                    <p id={dueErrorId} className="text-xs text-danger">
                      Choose a due date
                    </p>
                  )}
                </>
              ) : null}
              <p id={termsNoteId} className="text-sm text-muted">
                {dueIfToday ? `Due ${dueIfToday} if finalized today` : ""}
              </p>
            </div>
          </Section>

          <Section title="Memo" titleId={memoId}>
            <Textarea
              aria-labelledby={memoId}
              aria-describedby={`${memoId}-note`}
              maxLength={MAX_TEXT}
              value={state.memo}
              onChange={(e) => dispatch({ type: "set", patch: { memo: e.target.value } })}
            />
            <p id={`${memoId}-note`} className={CAPTION}>
              Shown on the invoice.
            </p>
          </Section>

          <Section title="Footer" titleId={footerId}>
            <Textarea aria-labelledby={footerId} maxLength={MAX_TEXT} value={state.footer} onChange={(e) => dispatch({ type: "set", patch: { footer: e.target.value } })} />
          </Section>
        </div>

        {showPreview ? (
          <aside aria-label="Preview" className="flex h-[80vh] shrink-0 flex-col border-t border-line bg-surface p-4 lg:h-auto lg:min-h-0 lg:w-[46%] lg:border-t-0 lg:border-l">
            <InvoicePreview data={docData} />
          </aside>
        ) : null}
      </div>

      <Sheet
        width={520}
        open={review !== null}
        onOpenChange={(open) => {
          if (!open) closeReview();
        }}
        onCloseAutoFocus={(e) => {
          const n = goToRef.current;
          goToRef.current = null;
          e.preventDefault();
          if (n === null) reviewButtonRef.current?.focus();
          else focusLine(n);
        }}
        title="Review invoice"
        footer={
          <>
            {/* On a phone the corner's × does this, and the two ways to finalize have the room. */}
            <Button variant="ghost" className="max-sm:hidden" disabled={finalizing} onClick={closeReview}>
              Keep editing
            </Button>
            {invoice.canFinalize ? (
              <>
                <Button variant={emailOn && toAndCc.some((r) => r.kind === "to") ? "secondary" : "primary"} disabled={state.lines.length === 0 || finalizing} onClick={() => void finalize()}>
                  Finalize invoice
                </Button>
                {emailOn && toAndCc.some((r) => r.kind === "to") ? (
                  <Button variant="primary" disabled={state.lines.length === 0 || finalizing} onClick={() => void finalize(true)}>
                    Finalize and send…
                  </Button>
                ) : null}
              </>
            ) : requested ? null : (
              <Button variant="primary" disabled={state.lines.length === 0 || asking} onClick={() => void ask()}>
                Request approval
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <dl className="flex flex-col gap-2">
            <Row label="Client">{invoice.clientName}</Row>
            <Row label="Matter">
              {invoice.matterName}
              {invoice.matterNumber ? ` (${invoice.matterNumber})` : ""}
            </Row>
            <Row label="Bill to">
              {toAndCc.length ? (
                <ul className="flex flex-col gap-0.5">
                  {toAndCc.map((r, i) => (
                    <li key={i} className="break-words">
                      {r.kind === "to" ? "To" : "Cc"}: {r.name ? `${r.name}, ` : ""}
                      {r.email}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted">No recipients</span>
              )}
            </Row>
            <Row label="Lines">{state.lines.length}</Row>
            {tax ? <Row label={taxLabel(tax.name, tax.ppm)}>{formatMoney(totals.taxCents)}</Row> : null}
            {creditUsed > 0 ? (
              <>
                <Row label="Total">{formatMoney(totals.totalCents)}</Row>
                <Row label="Client's credit">
                  {formatMoney(-creditUsed)}
                  <span className="block text-xs text-muted">
                    {creditUsed < creditCents ? `They have ${formatMoney(creditCents)}. ` : ""}It is used when you finalize.
                  </span>
                </Row>
              </>
            ) : null}
            <Row label="Total due">{formatMoney(totals.totalCents - creditUsed)}</Row>
            <Row label="Terms">{terms ? termsLabel(terms) : ""}</Row>
            <Row label="Due if finalized today">{dueIfToday ?? ""}</Row>
          </dl>
          {reviewNotes.length || findings?.some(isFault) ? (
            <Callout tone="warn" title="Before you finalize">
              <ul className="flex list-disc flex-col gap-1.5 pl-4">
                {reviewNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
                <PrebillItems findings={findings ?? []} lines={state.lines} onLine={goToLine} />
              </ul>
            </Callout>
          ) : null}
          {state.lines.length ? <PrebillNote findings={findings} /> : null}
          {termsOn && review && state.lines.length ? <AgreementTerms me={me} invoiceId={id} version={review.version} lines={state.lines} onLine={goToLine} /> : null}
          {finalizeError ? <Callout tone="danger">{finalizeError}</Callout> : null}
          {invoice.canFinalize ? (
            <>
              {state.lines.length === 0 ? <p className="text-sm text-muted">Add at least one line.</p> : null}
              <p className="text-sm text-muted">Finalizing gives it the next invoice number and locks it. It can be voided, not edited.</p>
            </>
          ) : (
            <>
              <Callout title={invoice.leadName ? `Needs ${invoice.leadName}'s approval` : "Needs an admin's approval"}>
                {requested
                  ? `Approval was requested${invoice.review.requestedAt ? ` on ${formatInstantDay(invoice.review.requestedAt, invoice.firm.timeZone)}` : ""}. Once it is approved you can finalize it.`
                  : "The matter's lead attorney, an admin or the owner approves this invoice before it is finalized. Your draft is saved."}
              </Callout>
              {requested ? null : (
                <Field label="Note to the approver" optional>
                  {(ids) => <Textarea id={ids.id} rows={3} maxLength={500} value={askNote} onChange={(e) => setAskNote(e.target.value)} />}
                </Field>
              )}
            </>
          )}
        </div>
      </Sheet>

      <Dialog
        open={op?.kind === "split"}
        onOpenChange={(open) => {
          if (!open && !opBusy) setOp(null);
        }}
        title={`Split line ${(op?.index ?? 0) + 1}`}
        description={`This line is ${formatHours(opMinutes)} h. The first part keeps the hours you enter; the rest goes to a new line right after it. Recorded time is split the same way.`}
        footer={
          <>
            <Button variant="ghost" disabled={opBusy} onClick={() => setOp(null)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!splitOk || opBusy} onClick={() => void runOp((v) => splitInvoiceLine(id, v, op!.index, splitMinutes!))}>
              Split line
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Hours on the first part" error={splitHours.trim() && !splitOk ? `Enter hours above 0 and below ${formatHours(opMinutes)}` : undefined}>
            {(ids) => (
              <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" autoComplete="off" placeholder="0.0" value={splitHours} onChange={(e) => setSplitHours(e.target.value)} />
            )}
          </Field>
          {opError ? <Callout tone="danger">{opError}</Callout> : null}
        </div>
      </Dialog>

      <Dialog
        open={op?.kind === "move"}
        onOpenChange={(open) => {
          if (!open && !opBusy) setOp(null);
        }}
        title={`Move line ${(op?.index ?? 0) + 1} to another matter`}
        description="The work leaves this draft and waits, unbilled, on the matter you choose. The note is kept on this draft's history."
        footer={
          <>
            <Button variant="ghost" disabled={opBusy} onClick={() => setOp(null)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!moveTo || !moveNote.trim() || opBusy} onClick={() => void runOp((v) => moveInvoiceLine(id, v, op!.index, moveTo, moveNote))}>
              Move work
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Matter">{(ids) => <Select id={ids.id} placeholder="Choose a matter" value={moveTo} onValueChange={setMoveTo} options={moveOptions} />}</Field>
          <Field label="Why it is moving">{(ids) => <Textarea id={ids.id} rows={2} maxLength={500} value={moveNote} onChange={(e) => setMoveNote(e.target.value)} />}</Field>
          {opError ? <Callout tone="danger">{opError}</Callout> : null}
        </div>
      </Dialog>

      <Dialog
        open={op?.kind === "reprice"}
        onOpenChange={(open) => {
          if (!open && !opBusy) setOp(null);
        }}
        title="Update to today's rates?"
        description="Each time line takes its timekeeper's rate for this matter as of today. A rate typed on a line is replaced; write-downs are kept."
        footer={
          <>
            <Button variant="ghost" disabled={opBusy} onClick={() => setOp(null)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={opBusy} onClick={() => void runOp((v) => repriceInvoice(id, v))}>
              Update rates
            </Button>
          </>
        }
      >
        {opError ? <Callout tone="danger">{opError}</Callout> : null}
      </Dialog>
    </div>
  );
}
