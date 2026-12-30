"use client";

import { INVOICE_WORDS_MAX, formatHours, formatMoney, parseTerms, termsLabel, type InvoiceInWords, type ReadInvoiceWords, type WorkChoice } from "@spector/core";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createInvoiceDraft } from "@/app/(paper)/(app)/invoices/actions";
import { createInvoiceFromWords } from "@/app/(paper)/(app)/invoices/in-words-actions";
import { formatDay } from "@/lib/billing";
import type { Choice } from "@/server/billing/invoices";
import { useAsking } from "../ai/asking";
import { SpectorMark } from "../brand/logos";
import { Button, Callout, Field, Select, Textarea } from "../ui";

/*
 * Starting an invoice, on its own page and from the list: choose the matter, or say what to bill (M5, Slice 6e). Spector
 * says how it reads the words, and nothing is made until the person presses Create draft.
 */

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
type Read = Extract<ReadInvoiceWords, { status: "read" }>;

export function StartInvoice({
  matters,
  matterId,
  wordsFor,
  cancel,
  onStarted,
}: {
  matters: Choice[];
  /** Already chosen, when the link came from a matter. */
  matterId: string | null;
  /** Who may say it in words, when that's on. */
  wordsFor: string | null;
  cancel: React.ReactNode;
  onStarted: (id: string) => void;
}) {
  const [chosen, setChosen] = useState(matterId ?? "");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { asked, send, stop, dismiss } = useAsking<{ typed: string }, { read: ReadInvoiceWords }>(`${wordsFor ?? ""}:invoice-in-words`, (got) => (typeof got.status === "string" ? { read: got as unknown as ReadInvoiceWords } : null));
  // What was read goes with the form it was read for.
  const gone = useRef(dismiss);
  useEffect(() => {
    gone.current = dismiss;
  });
  useEffect(() => () => gone.current(), []);

  const typed = wordsFor ? text.trim() : "";
  const reply = asked?.typed === typed ? asked.reply : null;
  const asking = reply?.status === "asking";
  const answer = reply?.status === "read" ? reply.read : null;
  const which = answer?.status === "which" ? answer.matters : null;
  const said =
    asking ? "Reading it."
    : reply?.status === "failed" ? reply.message
    : answer?.status === "read" ? "Spector has read it. Check it, then create the draft."
    : answer?.status === "not_an_invoice" ? "This doesn't ask for an invoice, so Spector left it."
    : answer?.status === "refused" ? "Spector couldn't read this."
    : which ? (which.length ? "Which matter is it for?" : "Spector didn't find the matter in this. Choose it under Matter.")
    : "";

  const ask = (matter: string) => {
    setError(null);
    void send({ typed }, "/api/billing/invoices/words", { words: typed, matterId: matter || null });
  };
  const run = (make: () => ReturnType<typeof createInvoiceDraft>) => {
    setError(null);
    start(async () => {
      const r = await make();
      if (!r.ok) return setError(r.message);
      onStarted(r.id);
    });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (typed) return asking ? undefined : ask(chosen);
    if (chosen) run(() => createInvoiceDraft(chosen));
  };

  const words = wordsFor && matters.length > 0;
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {words ? (
        <Field label="What to bill" optional hint={typed ? undefined : "For example: June's time, net 15, 10% off"}>
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              rows={3}
              maxLength={INVOICE_WORDS_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (typed && !asking && !answer) ask(chosen);
                }
              }}
            />
          )}
        </Field>
      ) : null}
      {words ? (
        <p role="status" className={answer?.status === "read" || !said ? "sr-only" : "-mt-2 text-sm text-ink-2"}>
          {said}
        </p>
      ) : null}
      {which?.length ? (
        <ul aria-label="Matters it may be for" className="-mt-2 flex flex-col items-start gap-1.5">
          {which.map((m) => (
            <li key={m.id} className="max-w-full">
              <Button
                size="sm"
                variant="secondary"
                className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal"
                onClick={() => {
                  setChosen(m.id);
                  ask(m.id);
                }}
              >
                {m.label}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {answer?.status === "read" && reply?.status === "read" ? (
        <Reading
          key={reply.sendId}
          read={answer}
          pending={pending}
          error={error}
          onCreate={() => run(() => createInvoiceFromWords(answer.matter.id, draftOf(answer.invoice)))}
          onDismiss={() => {
            setError(null);
            dismiss();
          }}
        />
      ) : (
        <>
          {matters.length > 0 || !wordsFor ? (
            <Field label="Matter" optional={Boolean(typed)} hint={typed && !chosen && !which ? "Spector finds it in your words, or choose it." : undefined}>
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={chosen}
                  onValueChange={(id) => {
                    setChosen(id);
                    // What was said was about the matter as it was.
                    dismiss();
                  }}
                  placeholder={matters.length ? "Choose a matter" : "No matters you can bill on"}
                  disabled={matters.length === 0}
                  options={matters.map((m) => ({ value: m.id, label: m.label }))}
                />
              )}
            </Field>
          ) : null}
          {error ? <Callout tone="danger">{error}</Callout> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {asking ? (
              <Button type="button" variant="ghost" onClick={stop}>
                Stop
              </Button>
            ) : (
              cancel
            )}
            {typed && chosen && !asking ? (
              <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => createInvoiceDraft(chosen))}>
                Start empty draft
              </Button>
            ) : null}
            {typed ? (
              <Button type="submit" variant="primary" loading={asking} disabled={pending || (reply?.status === "failed" && reply.final) || answer?.status === "not_an_invoice" || answer?.status === "refused" || (which !== null && !chosen)}>
                <Sparkles aria-hidden />
                Fill in with Spector
              </Button>
            ) : (
              <Button type="submit" variant="primary" disabled={pending || !chosen}>
                Start draft
              </Button>
            )}
          </div>
        </>
      )}
    </form>
  );
}

const draftOf = (i: InvoiceInWords) => ({ work: i.work.map((w) => w.id), free: i.free, fees: i.fees.map(({ kind, words, cents }) => ({ kind, words, cents })), terms: i.terms, discount: i.discount, memo: i.memo });

const DAYS = ({ from, to }: NonNullable<InvoiceInWords["days"]>) => (from && from === to ? formatDay(from) : from && to ? `${formatDay(from)} to ${formatDay(to)}` : from ? `From ${formatDay(from)}` : `Through ${formatDay(to!)}`);
const CHOICE: Record<WorkChoice, string> = { only: "Only", leave_out: "Left out", no_charge: "No charge" };

/** The words an amount was read from, to hold it against. */
const From = ({ words }: { words: string }) => <span className="block text-ink-2">From your words: “{words}”</span>;

/** What the words come to, before anything is made. */
function Reading({ read, pending, error, onCreate, onDismiss }: { read: Read; pending: boolean; error: string | null; onCreate: () => void; onDismiss: () => void }) {
  const heading = useId();
  const { matter, invoice, draftId } = read;
  const create = useRef<HTMLButtonElement>(null);
  // The button that asked is gone, and the keyboard with it, unless the person has gone on to another field.
  useEffect(() => {
    if (!document.activeElement?.matches("input, textarea, select, button, a")) create.current?.focus();
  }, []);

  const free = new Set(invoice.free);
  const entries = invoice.work.filter((w) => w.kind === "time").length;
  const costs = invoice.work.length - entries;
  const minutes = invoice.work.reduce((sum, w) => sum + (w.minutes ?? 0), 0);
  const work = invoice.work.reduce((sum, w) => sum + (free.has(w.id) ? 0 : w.cents), 0);
  const total = work + invoice.fees.reduce((sum, f) => sum + f.cents, 0);
  const terms = invoice.terms ? parseTerms(invoice.terms) : null;
  const rows: [string, React.ReactNode][] = [
    [
      "Work",
      <>
        {invoice.work.length ? [entries ? count(entries, "time entry", "time entries") : null, costs ? count(costs, "expense", "expenses") : null, minutes ? `${formatHours(minutes)} hours` : null, formatMoney(work)].filter(Boolean).join(", ") : "None"}
        {invoice.days ? <span className="block text-ink-2">{DAYS(invoice.days)}</span> : null}
        {invoice.stays ? <span className="block text-ink-2">{count(invoice.stays, "other stays unbilled", "others stay unbilled")}</span> : null}
      </>,
    ],
    ...invoice.choices.map(({ what, words, work: its }): [string, React.ReactNode] => [
      CHOICE[what],
      <>
        “{words}”
        <ul className="text-ink-2">
          {its.map((w) => (
            <li key={w.id} className="break-words">
              {[formatDay(w.day), w.who, w.words].filter(Boolean).join(" · ")}
            </li>
          ))}
        </ul>
      </>,
    ]),
    ...invoice.fees.map((f): [string, React.ReactNode] => [
      f.kind === "expense" ? "Expense" : "Flat fee",
      <>
        {f.words}, {formatMoney(f.cents)}
        <From words={f.from} />
      </>,
    ]),
    ...(invoice.discount ? [[
            "Discount",
            <>
              {invoice.discount.kind === "percent" ? `${invoice.discount.basisPoints / 100}%` : formatMoney(invoice.discount.cents)}
              {invoice.discountFrom ? <From words={invoice.discountFrom} /> : null}
            </>,
          ] as [string, React.ReactNode]] : []),
    ...(terms ? [["Terms", termsLabel(terms)] as [string, React.ReactNode]] : []),
    ...(invoice.memo ? [["Memo", invoice.memo] as [string, React.ReactNode]] : []),
  ];
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3 rounded-md border border-line-strong bg-paper p-3 text-sm text-ink">
      <h3 id={heading} className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
        <SpectorMark size={14} /> Spector reads it as
      </h3>
      <p className="font-semibold break-words">{matter.label}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        {rows.map(([label, value], i) => (
          <div key={i} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
        <div className="contents font-semibold">
          <dt>Total</dt>
          <dd>
            {formatMoney(total)} <span className="font-normal text-ink-2">{invoice.discount ? "before the discount and any tax" : "before any tax"}</span>
          </dd>
        </div>
      </dl>
      {invoice.notes.length ? (
        <ul className="flex flex-col gap-0.5 text-ink-2">
          {invoice.notes.map((note, i) => (
            <li key={i} className="break-words">
              {note}
            </li>
          ))}
        </ul>
      ) : null}
      {draftId ? (
        <p className="text-ink-2">
          This matter already has a{" "}
          <Link href={`/invoices/${draftId}/edit`} className="font-medium text-cta-ink underline">
            draft invoice
          </Link>
          . This would be another.
        </p>
      ) : null}
      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
        <Button ref={create} type="button" variant="primary" disabled={pending} onClick={onCreate}>
          Create draft
        </Button>
      </div>
    </section>
  );
}
