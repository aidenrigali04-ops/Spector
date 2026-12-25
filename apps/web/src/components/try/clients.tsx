"use client";

import { FileText, Mail, MapPin, Phone, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { StatusPill } from "@/components/agreements/status-pill";
import { Avatar, Badge, Button, Monogram, Table, TBody, TD, TH, THead } from "@/components/ui";
import { ME, memberName } from "./data/people";
import { dateWithYear, money, nearDate } from "./dates";
import { invoiceTotal, isOverdue, matterName, useDemo } from "./store";
import type { Client, Demo } from "./types";
import { InvoiceBadge } from "./invoices";
import { Block, Crumbs, Fact, Missing, ModulePage, NothingHere, RowLink, SearchField, SortHead, TRY, textLink, useDemoShell, ViewTabs } from "./ui";

const TONE = { Lead: "blue", Active: "ok", Past: "neutral" } as const;
const open = (d: Demo, c: Client) => d.matters.filter((m) => m.client === c.id && m.stage !== "Closed").length;

/** What happened for a client, newest first, from every product. */
function activity(d: Demo, client: string) {
  return [
    ...d.docs.filter((x) => x.client === client).map((x) => ({ on: x.updated, what: `${memberName(x.owner)} worked on ${x.title}`, href: `${TRY}/docs/${x.id}` })),
    ...d.agreements.filter((a) => a.client === client).flatMap((a) => a.history.map((h) => ({ on: h.on, what: `${a.name}: ${h.what}`, href: `${TRY}/agreements/${a.id}` }))),
    ...d.invoices.filter((i) => i.client === client).flatMap((i) => [...(i.issued ? [{ on: i.issued, what: `Invoice ${i.number} sent, ${money(invoiceTotal(i))}`, href: `${TRY}/invoices/${i.id}` }] : []), ...(i.paid ? [{ on: i.paid, what: `Invoice ${i.number} paid`, href: `${TRY}/invoices/${i.id}` }] : [])]),
    ...d.meetings.filter((m) => m.client === client).map((m) => ({ on: m.on, what: `Meeting: ${m.title}`, href: `${TRY}/meetings/${m.id}` })),
  ].sort((a, b) => b.on.localeCompare(a.on));
}

export function ClientsHome() {
  const d = useDemo();
  const [text, setText] = useState("");
  const [view, setView] = useState<"all" | "mine" | "Lead" | "Past">("all");
  const [sort, setSort] = useState<{ key: "name" | "last"; up: boolean }>({ key: "name", up: true });
  const { own } = useDemoShell();
  const inView = (c: Client, v = view) => v === "all" || (v === "mine" ? c.attorney === ME : c.status === v);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const last = new Map(d.clients.map((c) => [c.id, activity(d, c.id)[0]?.on ?? c.since]));
  const list = d.clients
    .filter((c) => inView(c) && words.every((w) => `${c.name} ${c.contact} ${c.email} ${c.phone} ${c.area}`.toLowerCase().includes(w)))
    .sort((a, b) => (sort.key === "name" ? a.name.localeCompare(b.name) : last.get(a.id)!.localeCompare(last.get(b.id)!)) * (sort.up ? 1 : -1));
  const n = (v: typeof view) => d.clients.filter((c) => inView(c, v)).length;
  return (
    <ModulePage
      product="clients"
      title="Clients"
      count={d.clients.length}
      actions={
        <>
          <SearchField value={text} onChange={setText} label="Name, email or phone" />
          <Button variant="primary" onClick={() => own("clients")}>
            <Plus aria-hidden /> Add your client
          </Button>
        </>
      }
    >
      <ViewTabs label="View" value={view} onChange={setView} tabs={[{ value: "all", label: "All clients", count: n("all") }, { value: "mine", label: "My clients", count: n("mine") }, { value: "Lead", label: "Leads", count: n("Lead") }, { value: "Past", label: "Past", count: n("Past") }]} />
      {list.length === 0 ? <NothingHere title="No clients match">Try another word or view.</NothingHere> : null}
      {list.length > 0 ? (
        <>
          <Table label="Clients" className="hidden md:block">
            <THead>
              <tr>
                <TH><SortHead k="name" sort={sort} onSort={setSort}>Name</SortHead></TH>
                <TH>Status</TH>
                <TH>Attorney</TH>
                <TH>Practice area</TH>
                <TH align="right">Open matters</TH>
                <TH><SortHead k="last" sort={sort} onSort={setSort}>Last activity</SortHead></TH>
                <TH>Email</TH>
              </tr>
            </THead>
            <TBody>
              {list.map((c) => (
                <tr key={c.id}>
                  <TD>
                    <span className="flex items-center gap-2.5">
                      {c.kind === "Company" ? <Monogram name={c.name} /> : <Avatar name={c.name} size="xs" />}
                      <Link href={`${TRY}/clients/${c.id}`} className={`${textLink} font-medium`}>{c.name}</Link>
                    </span>
                  </TD>
                  <TD><Badge tone={TONE[c.status]}>{c.status}</Badge></TD>
                  <TD className="text-ink-2!">{memberName(c.attorney)}</TD>
                  <TD className="text-ink-2!">{c.area}</TD>
                  <TD numeric>{open(d, c)}</TD>
                  <TD className="text-ink-2!">{nearDate(last.get(c.id)!, d.today)}</TD>
                  <TD className="text-ink-2!">{c.email}</TD>
                </tr>
              ))}
            </TBody>
          </Table>
          <ul className="px-4 md:hidden">
            {list.map((c) => (
              <RowLink key={c.id} href={`${TRY}/clients/${c.id}`} mark={<Monogram name={c.name} />} title={c.name} detail={`${c.status}, ${c.area}`} end={nearDate(last.get(c.id)!, d.today)} />
            ))}
          </ul>
        </>
      ) : null}
    </ModulePage>
  );
}

export function ClientPage({ id }: { id: string }) {
  const d = useDemo();
  const [all, setAll] = useState(false);
  const c = d.clients.find((x) => x.id === id);
  if (!c) return <Missing what="client" href={`${TRY}/clients`} back="Back to Clients" />;
  const matters = d.matters.filter((m) => m.client === id);
  const docs = d.docs.filter((x) => x.client === id);
  const agreements = d.agreements.filter((a) => a.client === id);
  const invoices = d.invoices.filter((i) => i.client === id);
  const events = activity(d, id);
  const owed = invoices.filter((i) => i.status === "Sent").reduce((n, i) => n + invoiceTotal(i), 0);
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/clients`, label: "Clients" }, { label: c.name }]} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-4 md:px-6">
        {c.kind === "Company" ? <Monogram name={c.name} className="size-10! rounded-lg! text-md!" /> : <Avatar name={c.name} size="lg" />}
        <h1 className="text-xl font-semibold tracking-headline">{c.name}</h1>
        <Badge tone={TONE[c.status]}>{c.status}</Badge>
      </div>
      <div className="grid gap-x-10 gap-y-8 px-4 py-6 md:px-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside aria-label="About this client" className="flex flex-col gap-4">
          {c.about ? <p className="text-ink-2">{c.about}</p> : null}
          <ul className="flex flex-col gap-2 text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-icon [&>li]:flex [&>li]:gap-2.5">
            <li><Mail aria-hidden /> {c.email}</li>
            <li><Phone aria-hidden /> {c.phone}</li>
            <li><MapPin aria-hidden /> {c.address}</li>
          </ul>
          <dl className="border-t border-line pt-2">
            <Fact label="Contact">{c.contact}, {c.title}</Fact>
            <Fact label="Attorney">{memberName(c.attorney)}</Fact>
            <Fact label="Practice area">{c.area}</Fact>
            <Fact label="Client since">{dateWithYear(c.since)}</Fact>
            <Fact label="Owes">{money(owed)}</Fact>
            <Fact label="In trust">{money(d.trust[c.id] ?? 0)}</Fact>
          </dl>
        </aside>
        <div className="grid content-start gap-x-10 gap-y-8 xl:grid-cols-2">
          <Block title="Matters" count={matters.length}>
            <ul className="border-t border-line">{matters.map((m) => <RowLink key={m.id} href={`${TRY}/matters/${m.id}`} mark={<ProductLogo product="matters" size={20} />} title={m.name} detail={m.next ? `Next: ${m.next.what}` : m.area} end={m.stage} />)}</ul>
            {matters.length === 0 ? <p className="py-3 text-muted">No matters yet.</p> : null}
          </Block>
          <Block title="Agreements" count={agreements.length}>
            <ul className="border-t border-line">{agreements.map((a) => <RowLink key={a.id} href={`${TRY}/agreements/${a.id}`} mark={<ProductLogo product="agreements" size={20} />} title={a.name} detail={matterName(d, a.matter) || "Firm-wide"} end={<StatusPill status={a.status} />} />)}</ul>
            {agreements.length === 0 ? <p className="py-3 text-muted">Nothing sent yet.</p> : null}
          </Block>
          <Block title="Documents" count={docs.length}>
            <ul className="border-t border-line">{docs.map((x) => <RowLink key={x.id} href={`${TRY}/docs/${x.id}`} mark={<ProductLogo product="docs" size={20} />} title={x.title} detail={x.kind} end={nearDate(x.updated, d.today)} />)}</ul>
            {docs.length === 0 ? <p className="flex items-center gap-2 py-3 text-muted"><FileText aria-hidden className="size-4" /> No documents yet.</p> : null}
          </Block>
          <Block title="Invoices" count={invoices.length}>
            <ul className="border-t border-line">{invoices.map((i) => <RowLink key={i.id} href={`${TRY}/invoices/${i.id}`} mark={<ProductLogo product="invoices" size={20} />} title={`Invoice ${i.number}, ${money(invoiceTotal(i))}`} detail={matterName(d, i.matter)} end={<InvoiceBadge invoice={i} overdue={isOverdue(i, d.today)} />} />)}</ul>
            {invoices.length === 0 ? <p className="py-3 text-muted">Nothing billed yet.</p> : null}
          </Block>
          <Block title="Activity" className="xl:col-span-2">
            <ol className="border-t border-line">
              {(all ? events : events.slice(0, 8)).map((e, i) => (
                <li key={i} className="flex justify-between gap-4 border-b border-line py-2.5">
                  <Link href={e.href} className={`${textLink} min-w-0`}>{e.what}</Link>
                  <span className="shrink-0 text-muted">{nearDate(e.on, d.today)}</span>
                </li>
              ))}
            </ol>
            {events.length > 8 ? <Button variant="ghost" className="mt-2" onClick={() => setAll((v) => !v)}>{all ? "Show less" : `Show all ${events.length}`}</Button> : null}
            {events.length === 0 ? <p className="py-3 text-muted">Nothing has happened yet.</p> : null}
          </Block>
        </div>
      </div>
    </>
  );
}
