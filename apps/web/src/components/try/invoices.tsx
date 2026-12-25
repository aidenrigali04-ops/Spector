"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Checkbox, Dialog, Field, IconButton, Input, Select, Table, TBody, TD, TH, THead } from "@/components/ui";
import { FIRM, ME, memberName } from "./data/people";
import { RATE } from "./data/work";
import { addDays, dateWithYear, money, shortDate } from "./dates";
import { clientName, invoiceTotal, isOverdue, matterName, newId, patch, update, useDemo } from "./store";
import { NowYours } from "./own-work";
import type { Invoice, Line, TimeEntry } from "./types";
import { Crumbs, Missing, ModulePage, NothingHere, SearchField, TRY, textLink, useDemoShell, ViewTabs } from "./ui";

export function InvoiceBadge({ invoice, overdue }: { invoice: Invoice; overdue: boolean }) {
  return overdue ? <Badge tone="danger">Past due</Badge> : <Badge tone={invoice.status === "Paid" ? "ok" : invoice.status === "Sent" ? "blue" : "neutral"}>{invoice.status}</Badge>;
}

const sum = (list: Invoice[]) => list.reduce((n, i) => n + invoiceTotal(i), 0);

export function InvoicesHome() {
  const d = useDemo();
  const router = useRouter();
  // One asked for in the chat opens here, on its matter.
  const params = useSearchParams();
  const asked = params.get("new") === "1";
  const [text, setText] = useState("");
  const [show, setShow] = useState<"all" | "Draft" | "open" | "late" | "Paid">("all");
  const [creating, setCreating] = useState(false);
  const late = d.invoices.filter((i) => isOverdue(i, d.today));
  const open = d.invoices.filter((i) => i.status === "Sent" && !isOverdue(i, d.today));
  const draft = d.invoices.filter((i) => i.status === "Draft");
  const paid = d.invoices.filter((i) => i.status === "Paid");
  const pick = { all: d.invoices, Draft: draft, open, late, Paid: paid }[show];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = pick.filter((i) => words.every((w) => `${i.number} ${clientName(d, i.client)} ${matterName(d, i.matter)}`.toLowerCase().includes(w))).sort((a, b) => b.number.localeCompare(a.number));
  const bar = [
    { label: "Past due", list: late, key: "late" as const, dot: "bg-danger-mark" },
    { label: "Open", list: open, key: "open" as const, dot: "bg-cta" },
    { label: "Not sent yet", list: draft, key: "Draft" as const, dot: "bg-icon" },
    { label: "Paid", list: paid, key: "Paid" as const, dot: "bg-ok-mark" },
  ];
  const total = sum(d.invoices);
  const trust = Object.entries(d.trust).filter(([, n]) => n > 0);
  return (
    <ModulePage product="invoices" title="Invoices" actions={<><SearchField value={text} onChange={setText} label="Number, client or matter" /><Button variant="primary" onClick={() => setCreating(true)}><Plus aria-hidden /> Create invoice</Button></>}>
      <section aria-label="Money" className="px-4 pt-2 pb-6 md:px-6">
        <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">{bar.map((b) => <i key={b.label} className={b.dot} style={{ width: `${(sum(b.list) / total) * 100}%` }} />)}</div>
        <dl className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-5">
          {bar.map((b) => (
            <div key={b.label}>
              <dt className="flex items-center gap-2 text-muted"><i aria-hidden className={`size-2 rounded-full ${b.dot}`} />{b.label}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums">{money(sum(b.list))}</dd>
            </div>
          ))}
          <div className="lg:border-l lg:border-line lg:pl-5">
            <dt className="text-muted">Held in trust, {trust.length} clients</dt>
            <dd className="mt-0.5 text-xl font-semibold tabular-nums">{money(trust.reduce((n, [, v]) => n + v, 0))}</dd>
          </div>
        </dl>
      </section>
      <ViewTabs label="Status" value={show} onChange={setShow} tabs={[{ value: "all", label: "All", count: d.invoices.length }, ...bar.map((b) => ({ value: b.key, label: b.label, count: b.list.length }))]} />
      {list.length === 0 ? <NothingHere title="No invoices here">Create one from a matter’s time.</NothingHere> : (
        <Table label="Invoices">
          <THead><tr><TH>Invoice</TH><TH>Client</TH><TH>Matter</TH><TH>Status</TH><TH>Due</TH><TH align="right">Amount</TH></tr></THead>
          <TBody>
            {list.map((i) => (
              <tr key={i.id} className="cursor-pointer" onClick={() => router.push(`${TRY}/invoices/${i.id}`)}>
                <TD><Link href={`${TRY}/invoices/${i.id}`} className={`${textLink} font-medium`} onClick={(e) => e.stopPropagation()}>{i.number}</Link></TD>
                <TD className="whitespace-nowrap">{clientName(d, i.client)}</TD>
                <TD className="whitespace-nowrap text-ink-2!">{matterName(d, i.matter)}</TD>
                <TD><InvoiceBadge invoice={i} overdue={isOverdue(i, d.today)} /></TD>
                <TD className="whitespace-nowrap text-ink-2!">{i.paid ? `Paid ${shortDate(i.paid)}` : i.due ? shortDate(i.due) : "Not sent"}</TD>
                <TD numeric>{money(invoiceTotal(i))}</TD>
              </tr>
            ))}
          </TBody>
        </Table>
      )}
      {asked ? <CreateInvoice key={params.toString()} matter={params.get("matter")} onClose={() => router.replace(`${TRY}/invoices`)} /> : creating ? <CreateInvoice matter={null} onClose={() => setCreating(false)} /> : null}
    </ModulePage>
  );
}

const costOf = (by: string, hours: number) => Math.round(hours * (RATE[by] ?? 0) * 100) / 100;
const lineOf = ({ what, by, on, hours }: Omit<TimeEntry, "id" | "matter">): Line => ({ what, by, on, hours, amount: costOf(by, hours) });

/** A draft from a matter's unbilled time, all of it unless the visitor leaves some out, and anything they add. */
function CreateInvoice({ matter: asked, onClose }: { matter: string | null; onClose: () => void }) {
  const d = useDemo();
  const router = useRouter();
  const matters = d.matters.filter((m) => m.stage !== "Closed" || m.id === asked);
  const [matter, setMatter] = useState(() => matters.find((m) => m.id === asked)?.id ?? matters[0]?.id ?? "");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [what, setWhat] = useState("");
  const [hours, setHours] = useState("1.0");
  const time = d.time.filter((t) => t.matter === matter);
  const picked = time.filter((t) => !left.has(t.id));
  const h = Number(hours);
  const more = what.trim() === "" ? [] : [lineOf({ what: what.trim(), by: ME, on: d.today, hours: h })];
  const lines = [...picked.map(lineOf), ...more];
  const ok = lines.length > 0 && (more.length === 0 || (Number.isFinite(h) && h > 0 && h <= 100));
  const create = () => {
    const m = d.matters.find((x) => x.id === matter);
    if (!m || !ok) return;
    const id = newId("inv");
    const number = String(Math.max(...d.invoices.map((i) => Number(i.number))) + 1);
    const billed = new Set(picked.map((t) => t.id));
    update((x) => ({ ...x, time: x.time.filter((t) => !billed.has(t.id)), invoices: [{ id, number, client: m.client, matter: m.id, status: "Draft", issued: null, due: null, paid: null, lines }, ...x.invoices] }));
    // In the place of the address that opened this, so Back doesn't open it again.
    router[asked ? "replace" : "push"](`${TRY}/invoices/${id}`);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Create invoice"
      footer={
        <>
          <p className="mr-auto font-medium tabular-nums">{ok ? money(lines.reduce((n, l) => n + l.amount, 0)) : null}</p>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok} onClick={create}>Create draft</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Matter">{({ id }) => <Select id={id} value={matter} onValueChange={(v) => (setMatter(v), setLeft(new Set()))} options={matters.map((m) => ({ value: m.id, label: m.name }))} />}</Field>
        {time.length > 0 ? (
          <fieldset>
            <legend className="text-sm font-medium">Unbilled time</legend>
            <ul className="mt-1 border-b border-line">
              {time.map((t) => (
                <li key={t.id} className="border-t border-line">
                  <label className="flex items-start gap-3 py-2.5 text-sm">
                    <Checkbox
                      className="mt-0.5"
                      checked={!left.has(t.id)}
                      onCheckedChange={(on) =>
                        setLeft((was) => {
                          const next = new Set(was);
                          if (on === true) next.delete(t.id);
                          else next.add(t.id);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block">{t.what}</span>
                      <span className="block text-muted">{memberName(t.by)}, {shortDate(t.on)}, {t.hours} {t.hours === 1 ? "hour" : "hours"}</span>
                    </span>
                    <span className="tabular-nums">{money(costOf(t.by, t.hours))}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : (
          <p className="text-sm text-muted">Nothing is waiting to be billed on this matter. Add the work below.</p>
        )}
        <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
          <Field label="Other work" optional={time.length > 0} hint={`Your rate is $${RATE[ME]} an hour.`}>{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} value={what} onChange={(e) => setWhat(e.target.value)} />}</Field>
          <Field label="Hours">{({ id }) => <Input id={id} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
        </div>
      </div>
    </Dialog>
  );
}

export function InvoicePage({ id }: { id: string }) {
  const d = useDemo();
  const { notify } = useDemoShell();
  const [billed, setBilled] = useState(false);
  const i = d.invoices.find((x) => x.id === id);
  if (!i) return <Missing what="invoice" href={`${TRY}/invoices`} back="Back to Invoices" />;
  const client = d.clients.find((c) => c.id === i.client);
  const total = invoiceTotal(i);
  const trust = d.trust[i.client] ?? 0;
  const pay = (fromTrust: boolean) => {
    setBilled(true);
    update((x) => ({ ...x, trust: fromTrust ? { ...x.trust, [i.client]: Math.round((trust - total) * 100) / 100 } : x.trust, invoices: x.invoices.map((y) => (y.id === i.id ? { ...y, status: "Paid", paid: x.today } : y)) }));
    notify(`Invoice ${i.number} marked paid`, { undo: { run: async () => (update((x) => ({ ...x, trust: { ...x.trust, [i.client]: trust }, invoices: x.invoices.map((y) => (y.id === i.id ? i : y)) })), true), done: "Payment removed" } });
  };
  return (
    <div className="flex min-h-full flex-col">
      <Crumbs items={[{ href: `${TRY}/invoices`, label: "Invoices" }, { label: i.number }]} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 md:px-6">
        <h1 className="text-xl font-semibold tracking-headline">Invoice {i.number}</h1>
        <InvoiceBadge invoice={i} overdue={isOverdue(i, d.today)} />
        <div className="ml-auto flex flex-wrap gap-2">
          {i.status === "Draft" ? <Button variant="primary" disabled={i.lines.length === 0} onClick={() => (setBilled(true), patch("invoices", i.id, { status: "Sent", issued: d.today, due: addDays(d.today, 30) }), notify("Sent in the sample. No real email goes out."))}>Approve and send</Button> : null}
          {i.status === "Sent" && trust >= total ? <Button onClick={() => pay(true)}>Pay from trust</Button> : null}
          {i.status === "Sent" ? <Button variant="primary" onClick={() => pay(false)}>Receive payment</Button> : null}
        </div>
      </div>
      {billed ? <div className="px-4 py-3 md:px-6"><NowYours step="invoices" action="Bill your own client">{i.status === "Paid" ? "Paid, and the client’s balance is up to date." : "Sent, and due in 30 days. You can mark it paid from here."}</NowYours></div> : null}
      <div className="flex-1 bg-desk px-3 py-6 md:px-6">
        <article aria-label={`Invoice ${i.number}`} className="mx-auto max-w-[820px] bg-paper px-5 py-8 shadow-xs ring-1 ring-line md:px-12 md:py-12">
          <div className="flex flex-wrap justify-between gap-6">
            <div><p className="text-md font-semibold">{FIRM.name}</p><p className="text-muted">{FIRM.address}</p></div>
            <div className="sm:text-right"><p className="text-muted">{i.status === "Paid" ? "Paid" : "Amount due"}</p><p className="text-3xl font-semibold tracking-headline tabular-nums">{money(total)}</p></div>
          </div>
          <dl className="mt-8 grid grid-cols-2 gap-4 border-y border-line py-4 sm:grid-cols-4">
            <div><dt className="text-muted">Bill to</dt><dd><Link href={`${TRY}/clients/${i.client}`} className={textLink}>{client?.name}</Link></dd></div>
            <div><dt className="text-muted">Matter</dt><dd><Link href={`${TRY}/matters/${i.matter}`} className={textLink}>{matterName(d, i.matter)}</Link></dd></div>
            <div><dt className="text-muted">Issued</dt><dd>{i.issued ? dateWithYear(i.issued) : "Not sent"}</dd></div>
            <div><dt className="text-muted">{i.paid ? "Paid" : "Due"}</dt><dd>{i.paid ? dateWithYear(i.paid) : i.due ? dateWithYear(i.due) : "30 days after sending"}</dd></div>
          </dl>
          <Table label="Work and expenses" className="mt-6">
            <THead><tr><TH>Date</TH><TH>Work</TH><TH>By</TH><TH align="right">Hours</TH><TH align="right">Amount</TH>{i.status === "Draft" ? <TH><span className="sr-only">Remove</span></TH> : null}</tr></THead>
            <TBody>
              {i.lines.map((l, n) => ({ l, n })).sort((a, b) => a.l.on.localeCompare(b.l.on)).map(({ l, n }) => (
                <tr key={n}>
                  <TD className="whitespace-nowrap text-ink-2!">{shortDate(l.on)}</TD>
                  <TD className="min-w-48 py-2">{l.what}</TD>
                  <TD className="whitespace-nowrap text-ink-2!">{memberName(l.by)}</TD>
                  <TD numeric>{l.hours === null ? "Expense" : l.hours.toFixed(1)}</TD>
                  <TD numeric>{money(l.amount)}</TD>
                  {i.status === "Draft" ? <TD><IconButton label={`Remove ${l.what}`} size="sm" onClick={() => patch("invoices", i.id, (x) => ({ lines: x.lines.filter((_, k) => k !== n) }))}><Trash2 /></IconButton></TD> : null}
                </tr>
              ))}
            </TBody>
          </Table>
          <p className="mt-5 flex justify-end gap-10 text-md font-semibold"><span>Total</span><span className="tabular-nums">{money(total)}</span></p>
          {i.status !== "Paid" ? <p className="mt-8 text-muted">{clientName(d, i.client)} has {money(trust)} in trust.</p> : null}
        </article>
      </div>
    </div>
  );
}
