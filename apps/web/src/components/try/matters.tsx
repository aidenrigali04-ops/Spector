"use client";

import { clsx } from "clsx";
import { ArrowRightLeft, Check, CalendarDays, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { StatusPill } from "@/components/agreements/status-pill";
import { Avatar, Badge, Button, Checkbox, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, Segmented, Select, Table, TBody, TD, TH, THead } from "@/components/ui";
import { memberName } from "./data/people";
import { clock, dateWithYear, daysBetween, money, nearDate } from "./dates";
import { InvoiceBadge } from "./invoices";
import { clientName, invoiceTotal, isOverdue, patch, update, useDemo } from "./store";
import { STAGES, type Matter, type Stage } from "./types";
import { Block, Crumbs, Fact, Missing, ModulePage, NothingHere, RowLink, SearchField, TRY, lineLink, textLink, useDemoShell } from "./ui";

function useMove() {
  const { notify } = useDemoShell();
  return (m: Matter, stage: Stage) => {
    if (m.stage === stage) return;
    patch("matters", m.id, { stage });
    notify(`${m.name} moved to ${stage}`, { undo: { run: async () => (patch("matters", m.id, { stage: m.stage }), true), done: "Moved back" } });
  };
}

/** The next date on a matter, warm when it's close. */
function Next({ m, today }: { m: Matter; today: string }) {
  if (!m.next) return <span className="text-muted">Nothing due</span>;
  const n = daysBetween(today, m.next.on);
  return <span className={clsx("inline-flex items-center gap-1.5", n < 0 ? "text-danger" : n <= 3 ? "text-warn" : "text-ink-2")}><CalendarDays aria-hidden className="size-3.5 shrink-0" /> {nearDate(m.next.on, today)}</span>;
}

export function MattersHome() {
  const d = useDemo();
  const move = useMove();
  const { own } = useDemoShell();
  const [text, setText] = useState("");
  const [area, setArea] = useState("all");
  const [view, setView] = useState<"board" | "table">("board");
  const [over, setOver] = useState<Stage | null>(null);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = d.matters.filter((m) => (area === "all" || m.area === area) && words.every((w) => `${m.name} ${m.number} ${clientName(d, m.client)}`.toLowerCase().includes(w)));
  return (
    <ModulePage product="matters" title="Matters" count={d.matters.length} actions={<><Segmented aria-label="Layout" value={view} onValueChange={setView} options={[{ value: "board", label: "Board" }, { value: "table", label: "Table" }]} /><Button variant="primary" onClick={() => own("matters")}><Plus aria-hidden /> Open your matter</Button></>}>
      <div className="flex flex-wrap gap-2 border-b border-line px-4 pb-3 md:px-6">
        <SearchField value={text} onChange={setText} label="Name, number or client" />
        <Select aria-label="Practice area" className="w-48!" value={area} onValueChange={setArea} options={[{ value: "all", label: "All practice areas" }, ...[...new Set(d.matters.map((m) => m.area))].sort().map((a) => ({ value: a, label: a }))]} />
      </div>
      {list.length === 0 ? <NothingHere title="No matters match">Try another word or practice area.</NothingHere> : null}
      {list.length > 0 && view === "board" ? (
        <div className="scroll-quiet flex flex-1 gap-3 overflow-x-auto bg-desk p-4 md:px-6" tabIndex={0} role="group" aria-label="Matters by stage">
          {STAGES.map((stage) => {
            const cards = list.filter((m) => m.stage === stage);
            return (
              <section
                key={stage}
                aria-label={stage}
                onDragOver={(e) => (e.preventDefault(), setOver(stage))}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  setOver(null);
                  const m = d.matters.find((x) => x.id === e.dataTransfer.getData("text/plain"));
                  if (m) move(m, stage);
                }}
                className={clsx("flex w-[272px] shrink-0 flex-col gap-2 rounded-lg p-2 transition-colors", over === stage && "bg-cta-soft")}
              >
                <h2 className="px-1 pb-1 font-medium">{stage} <span className="font-normal text-muted">{cards.length}</span></h2>
                {cards.map((m) => (
                  <article key={m.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", m.id)} className="relative cursor-grab rounded-lg bg-card p-3 shadow-xs ring-1 ring-line hover:shadow-raise">
                    <div className="flex items-start gap-2">
                      <Link href={`${TRY}/matters/${m.id}`} draggable={false} className={clsx(textLink, "min-w-0 flex-1 font-medium after:absolute after:inset-0")}>{m.name}</Link>
                      <Menu>
                        <MenuTrigger asChild><IconButton label={`Move ${m.name}`} size="xs" className="z-[1]"><ArrowRightLeft /></IconButton></MenuTrigger>
                        <MenuContent align="end">{STAGES.map((s) => <MenuItem key={s} onSelect={() => move(m, s)}>{s}{s === m.stage ? <Check aria-label="now" className="ml-auto size-4" /> : null}</MenuItem>)}</MenuContent>
                      </Menu>
                    </div>
                    <p className="truncate text-muted">{clientName(d, m.client)}</p>
                    <div className="mt-3 flex items-center justify-between"><Next m={m} today={d.today} /><Avatar name={memberName(m.lead)} size="xs" /></div>
                  </article>
                ))}
                {cards.length === 0 ? <p className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-muted">None</p> : null}
              </section>
            );
          })}
        </div>
      ) : null}
      {list.length > 0 && view === "table" ? (
        <Table label="Matters">
          <THead><tr><TH>Number</TH><TH>Matter</TH><TH>Client</TH><TH>Stage</TH><TH>Lead</TH><TH>Practice area</TH><TH>Next date</TH></tr></THead>
          <TBody>
            {list.map((m) => (
              <tr key={m.id}>
                <TD className="text-ink-2! tabular-nums">{m.number}</TD>
                <TD><Link href={`${TRY}/matters/${m.id}`} className={clsx(textLink, "font-medium whitespace-nowrap")}>{m.name}</Link></TD>
                <TD className="whitespace-nowrap text-ink-2!">{clientName(d, m.client)}</TD>
                <TD><Badge>{m.stage}</Badge></TD>
                <TD className="whitespace-nowrap text-ink-2!">{memberName(m.lead)}</TD>
                <TD className="whitespace-nowrap text-ink-2!">{m.area}</TD>
                <TD className="whitespace-nowrap"><Next m={m} today={d.today} /></TD>
              </tr>
            ))}
          </TBody>
        </Table>
      ) : null}
    </ModulePage>
  );
}

export function MatterPage({ id }: { id: string }) {
  const d = useDemo();
  const move = useMove();
  const m = d.matters.find((x) => x.id === id);
  if (!m) return <Missing what="matter" href={`${TRY}/matters`} back="Back to Matters" />;
  const at = STAGES.indexOf(m.stage);
  const dates = d.events.filter((e) => e.matter === id && e.day >= d.today).sort((a, b) => a.day.localeCompare(b.day));
  const docs = d.docs.filter((x) => x.matter === id);
  const agreements = d.agreements.filter((a) => a.matter === id);
  const invoices = d.invoices.filter((i) => i.matter === id);
  const meetings = d.meetings.filter((x) => x.matter === id);
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/matters`, label: "Matters" }, { label: m.name }]} />
      <div className="border-b border-line px-4 py-4 md:px-6">
        <h1 className="text-xl font-semibold tracking-headline">{m.name}</h1>
        <p className="mt-1 text-muted"><Link href={`${TRY}/clients/${m.client}`} className={clsx(lineLink, "text-cta-ink")}>{clientName(d, m.client)}</Link>, {m.number}</p>
        <ol aria-label="Stage" className="scroll-quiet mt-4 flex max-w-[760px] gap-1 overflow-x-auto">
          {STAGES.map((s, i) => (
            <li key={s} className="min-w-24 flex-1">
              <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => move(m, s)} className={clsx("flex h-8 w-full items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta", i === at ? "bg-cta text-cta-fg" : i < at ? "bg-cta-soft text-cta-ink hover:bg-cta-soft-hover" : "bg-surface text-ink-2 hover:bg-surface-strong")}>
                {i < at ? <Check aria-hidden className="size-3.5" /> : null}{s}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="grid gap-x-10 gap-y-8 px-4 py-6 md:px-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside aria-label="About this matter">
          <p className="text-ink-2">{m.summary}</p>
          <dl className="mt-4 border-t border-line pt-2">
            <Fact label="Practice area">{m.area}</Fact>
            <Fact label="Opened">{dateWithYear(m.opened)}</Fact>
            <Fact label="Team">{m.team.map(memberName).join(", ")}</Fact>
            {m.other.map((o) => <Fact key={o.name} label={o.role}>{o.name}</Fact>)}
          </dl>
        </aside>
        <div className="grid content-start gap-x-10 gap-y-8 xl:grid-cols-2">
          <Block title="Coming up" count={dates.length}>
            <ul className="border-t border-line">
              {dates.map((e) => (
                <li key={e.id} className="flex min-h-13 items-center gap-3 border-b border-line py-2">
                  {e.kind === "Deadline" ? <Checkbox aria-label={`${e.title} done`} checked={Boolean(e.done)} onCheckedChange={(v) => update((x) => ({ ...x, events: x.events.map((y) => (y.id === e.id ? { ...y, done: v === true } : y)) }))} /> : <CalendarDays aria-hidden className="size-4 text-icon" />}
                  <span className="min-w-0 flex-1"><span className={clsx("block font-medium", e.done && "text-muted line-through")}>{e.title}</span>{e.where ? <span className="block truncate text-muted">{e.where}</span> : null}</span>
                  <span className="shrink-0 text-right text-muted">{nearDate(e.day, d.today)}{e.start !== null ? <span className="block">{clock(e.start)}</span> : null}</span>
                </li>
              ))}
            </ul>
            {dates.length === 0 ? <p className="py-3 text-muted">Nothing on the calendar.</p> : null}
          </Block>
          <Block title="Documents" count={docs.length}>
            <ul className="border-t border-line">{docs.map((x) => <RowLink key={x.id} href={`${TRY}/docs/${x.id}`} mark={<ProductLogo product="docs" size={20} />} title={x.title} detail={x.status} end={nearDate(x.updated, d.today)} />)}</ul>
            {docs.length === 0 ? <p className="py-3 text-muted">No documents yet.</p> : null}
          </Block>
          <Block title="Agreements" count={agreements.length}>
            <ul className="border-t border-line">{agreements.map((a) => <RowLink key={a.id} href={`${TRY}/agreements/${a.id}`} mark={<ProductLogo product="agreements" size={20} />} title={a.name} end={<StatusPill status={a.status} />} />)}</ul>
            {agreements.length === 0 ? <p className="py-3 text-muted">No agreement yet.</p> : null}
          </Block>
          <Block title="Invoices" count={invoices.length}>
            <ul className="border-t border-line">{invoices.map((i) => <RowLink key={i.id} href={`${TRY}/invoices/${i.id}`} mark={<ProductLogo product="invoices" size={20} />} title={`Invoice ${i.number}`} detail={money(invoiceTotal(i))} end={<InvoiceBadge invoice={i} overdue={isOverdue(i, d.today)} />} />)}</ul>
            {invoices.length === 0 ? <p className="py-3 text-muted">Nothing billed yet.</p> : null}
          </Block>
          {meetings.length > 0 ? (
            <Block title="Meetings" count={meetings.length}>
              <ul className="border-t border-line">{meetings.map((x) => <RowLink key={x.id} href={`${TRY}/meetings/${x.id}`} mark={<ProductLogo product="meetings" size={20} />} title={x.title} detail={x.notes[0]!.text} end={nearDate(x.on, d.today)} />)}</ul>
            </Block>
          ) : null}
        </div>
      </div>
    </>
  );
}
