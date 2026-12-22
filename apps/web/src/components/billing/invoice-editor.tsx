"use client";

import {
  LINE_KINDS,
  NET_DAYS,
  billableMinutes,
  dueDate,
  formatHours,
  formatMoney,
  invoiceTotals,
  isDay,
  lineAmountCents,
  parseMoney,
  parseTerms,
  termsLabel,
  termsToText,
  type Discount,
  type LineKind,
  type Terms,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore, type Dispatch } from "react";
import { finalizeInvoice, saveInvoiceDraft } from "@/app/(paper)/(app)/invoices/actions";
import { Button, Callout, FOCUS_RING, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger, Segmented, Select, Sheet, Textarea } from "@/components/ui";
import { formatDay, type DraftInput, type InvoiceDetail, type InvoiceDocData, type InvoiceLine, type InvoiceRecipient } from "@/lib/billing";
import type { WorkItem } from "@/lib/billing-time";
import type { Timekeeper } from "@/server/billing/invoice";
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
}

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
  | { type: "addLine"; kind: LineKind; today: string; timekeeper: Timekeeper | null }
  | { type: "addWork"; items: WorkItem[] }
  | { type: "removeLine"; index: number }
  | { type: "terms"; kind: string; today: string }
  | { type: "set"; patch: Partial<Pick<State, "discountKind" | "discountPercent" | "discountAmount" | "dueOn" | "memo" | "footer">> };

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
            description: "",
            hours: "",
            quantity: "1",
            rate: "",
            timeEntryId: null,
            expenseId: null,
          },
        ],
      };
    case "addWork": {
      // Recorded work as lines: time at its entry's rate (no charge at $0), an expense at its cost.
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
          rate: w.billable === "no_charge" || w.rateCents === 0 ? "" : moneyText(w.rateCents),
          timeEntryId: w.kind === "time" ? w.id : null,
          expenseId: w.kind === "expense" ? w.id : null,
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
  amountCents: number;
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
  const read: LineRead = {
    minutes,
    quantity,
    rateCents: rate.cents,
    amountCents: lineAmountCents({ kind: line.kind, minutes: minutes ?? 0, quantity: quantity ?? 0, rateCents: rate.cents }, increment),
    hoursError,
    quantityError,
    rateError: rate.error,
    valid: !hoursError && !quantityError && !rate.error,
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
    });
  }
  return {
    terms: termsToText(terms),
    memo: state.memo,
    footer: state.footer,
    discount,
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
  dispatch,
}: {
  line: LineState;
  index: number;
  increment: number;
  timekeeperOptions: { value: string; label: string }[];
  dispatch: Dispatch<Action>;
}) {
  const n = index + 1;
  const id = useId();
  const read = readLine(line, increment);
  const time = line.kind === "time";
  const patch = (p: Partial<Omit<LineState, "key" | "kind">>) => dispatch({ type: "line", index, patch: p });
  const billed = time && read.minutes !== null ? billableMinutes(read.minutes, increment) : 0;
  /** A timekeeper who has left the firm is no longer in the list, and still named on the line. */
  const options =
    line.timekeeperId && !timekeeperOptions.some((o) => o.value === line.timekeeperId)
      ? [...timekeeperOptions, { value: line.timekeeperId, label: line.timekeeperName ?? "Former member" }]
      : timekeeperOptions;
  return (
    <li className="flex flex-col gap-3 rounded-md border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-sm bg-surface px-1.5 py-0.5 text-xs font-medium text-ink-2">{KIND_LABELS[line.kind]}</span>
        <IconButton label={`Remove line ${n}`} size="sm" onClick={() => dispatch({ type: "removeLine", index })}>
          <Trash2 aria-hidden />
        </IconButton>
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
          {time && read.minutes !== null && billed !== read.minutes ? <span className={CAPTION}>Billed as {formatHours(billed)} h</span> : null}
        </div>
      </div>
    </li>
  );
});

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <dt className="text-muted">{label}</dt>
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
}: {
  invoice: InvoiceDetail;
  timekeepers: Timekeeper[];
  today: string;
  /** The person typing, for a new time line's timekeeper. */
  me: string;
  /** The matter's unbilled work when the page loaded, for the count on "Add unbilled work". */
  unbilled?: WorkItem[];
}) {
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
      };
    });
  }, [state.lines, timekeepers, increment]);

  const { discountKind, discountPercent, discountAmount } = state;
  const discount = useMemo(() => discountOf({ discountKind, discountPercent, discountAmount }), [discountKind, discountPercent, discountAmount]);
  const totals = useMemo(() => invoiceTotals(docLines, discount.discount), [docLines, discount]);
  const terms = useMemo(() => termsOf(state.termsKind, state.dueOn), [state.termsKind, state.dueOn]);
  const docRecipients = useMemo(() => state.recipients.map((r): InvoiceRecipient => ({ kind: r.kind, name: r.name.trim(), email: r.email.trim() })), [state.recipients]);

  const docData = useMemo(
    (): InvoiceDocData => ({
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
      taxCents: 0,
      totalCents: totals.totalCents,
      memo: state.memo.trim() || null,
      footer: state.footer.trim() || null,
      firm: invoice.firm,
    }),
    [terms, invoice.terms, invoice.clientName, invoice.clientAddress, invoice.matterName, invoice.matterNumber, invoice.firm, docRecipients, docLines, discount, totals, state.memo, state.footer],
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
  const [review, setReview] = useState<{ key: string } | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState<string | null>(null);
  const reviewBusyRef = useRef(false);
  const finalizingRef = useRef(false);

  const openReview = useCallback(async () => {
    if (reviewBusyRef.current || deadRef.current) return;
    reviewBusyRef.current = true;
    if (await flush()) {
      setFinalizeError(null);
      setReview({ key: crypto.randomUUID() });
    } else {
      reviewBusyRef.current = false;
    }
  }, [flush]);

  const closeReview = () => {
    if (finalizingRef.current) return;
    reviewBusyRef.current = false;
    setReview(null);
  };

  const finalize = async () => {
    if (!review || finalizingRef.current) return;
    finalizingRef.current = true;
    setFinalizing(true);
    setFinalizeError(null);
    let result: Awaited<ReturnType<typeof finalizeInvoice>>;
    try {
      result = await finalizeInvoice(id, review.key, versionRef.current);
    } catch {
      result = { ok: false, message: FAILED };
    }
    if (result.ok) {
      router.push(`/invoices/${id}`);
      return;
    }
    finalizingRef.current = false;
    setFinalizing(false);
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
  const reviewNotes = [
    noKeeper ? count(noKeeper, "1 time line names no timekeeper.", "N time lines name no timekeeper.") : null,
    noWords ? count(noWords, "1 line has no description.", "N lines have no description.") : null,
    noAmount ? count(noAmount, "1 line is for $0.00.", "N lines are for $0.00.") : null,
    toAndCc.length === 0 ? "Nobody is named under Bill to." : null,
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
          <Button variant="primary" disabled={Boolean(stale)} onClick={() => void openReview()}>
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
              <ol className="flex flex-col gap-3">
                {state.lines.map((line, i) => (
                  <LineRow key={line.key} line={line} index={i} increment={increment} timekeeperOptions={timekeeperOptions} dispatch={dispatch} />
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
                <MenuContent>
                  {LINE_KINDS.map((kind) => (
                    <MenuItem key={kind} onSelect={() => dispatch({ type: "addLine", kind, today, timekeeper: mine })}>
                      {KIND_LABELS[kind]}
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
              <UnbilledWork
                matterId={invoice.matterId}
                initial={unbilled}
                linked={state.lines}
                room={MAX_LINES - state.lines.length}
                onAdd={(items) => dispatch({ type: "addWork", items })}
              />
            </div>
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

          <Section title="Totals">
            <dl className="flex max-w-sm flex-col gap-1.5">
              <Row label="Subtotal">{formatMoney(totals.subtotalCents)}</Row>
              {totals.discountCents > 0 ? <Row label="Discount">{formatMoney(-totals.discountCents)}</Row> : null}
              <Row label="Tax">None</Row>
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
        title="Review invoice"
        footer={
          <>
            <Button variant="ghost" disabled={finalizing} onClick={closeReview}>
              Keep editing
            </Button>
            {invoice.canFinalize ? (
              <Button variant="primary" disabled={state.lines.length === 0 || finalizing} onClick={() => void finalize()}>
                Finalize invoice
              </Button>
            ) : null}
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
            <Row label="Total due">{formatMoney(totals.totalCents)}</Row>
            <Row label="Terms">{terms ? termsLabel(terms) : ""}</Row>
            <Row label="Due if finalized today">{dueIfToday ?? ""}</Row>
          </dl>
          {reviewNotes.length ? (
            <Callout tone="warn" title="Before you finalize">
              <ul className="list-disc pl-4">
                {reviewNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Callout>
          ) : null}
          {finalizeError ? <Callout tone="danger">{finalizeError}</Callout> : null}
          {invoice.canFinalize ? (
            <>
              {state.lines.length === 0 ? <p className="text-sm text-muted">Add at least one line.</p> : null}
              <p className="text-sm text-muted">Finalizing gives it the next invoice number and locks it. It can be voided, not edited.</p>
            </>
          ) : (
            <Callout title={invoice.leadName ? `Needs ${invoice.leadName}'s approval` : "Needs an admin's approval"}>
              The matter&apos;s lead attorney, an admin or the owner finalizes this invoice. Your draft is saved.
            </Callout>
          )}
        </div>
      </Sheet>
    </div>
  );
}
