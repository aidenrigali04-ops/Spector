import { clsx } from "clsx";
import { ArrowUp, ChevronsUpDown, FileText, MessageSquare, Plus, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ProductLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { Bezel } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";

/*
 * The workspace, open on one matter in the week of its hearing: the firm's rail, the matter's numbers and calendar,
 * and Spector beside it with an answer from the file and a reply waiting for approval. Drawn, not a screenshot, so it
 * stays sharp and loads with the page. The people, the firm and the case are fictional (the note says so).
 */

const RAIL: { product: Product; label: string; count?: string; on?: boolean; unread?: boolean }[] = [
  { product: "clients", label: "Clients", count: "38" },
  { product: "matters", label: "Matters", count: "12", on: true },
  { product: "docs", label: "Docs", count: "214" },
  { product: "calendar", label: "Calendar" },
  { product: "agreements", label: "Agreements", count: "3" },
  { product: "invoices", label: "Invoices", count: "7" },
  { product: "messages", label: "Messages", count: "2", unread: true },
];

const MATTERS = [
  ["Ellis lease dispute", "bg-cta"],
  ["Osei prenuptial", "bg-[#1f9d55]"],
  ["Marsh estate plan", "bg-[#e8a01c]"],
  ["Vale Bakery lease", "bg-[#7c5cf0]"],
] as const;

const HOURS = [38, 55, 30, 72, 48, 88, 64];

function Rail() {
  return (
    <div className="hidden flex-col border-r border-line p-3 xl:flex">
      <p className="flex items-center gap-2.5 border-b border-line px-1.5 pt-1 pb-3">
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-[9px] bg-[#1d3059] font-serif text-[14px] font-semibold text-white">
          H
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <b className="block truncate text-[13px] font-semibold">Hale &amp; Ortiz</b>
          <span className="text-[11px] text-muted">6 people</span>
        </span>
        <ChevronsUpDown className="size-3.5 text-muted" aria-hidden="true" />
      </p>
      <ul className="mt-3 flex flex-col gap-0.5">
        {RAIL.map((r) => (
          <li
            key={r.label}
            className={clsx("flex h-[31px] items-center gap-2.5 rounded-lg px-2 text-[12.5px]", r.on ? "bg-cta-soft font-medium text-cta-ink" : "text-ink-2")}
          >
            <ProductLogo product={r.product} size={16} />
            <span className="flex-1">{r.label}</span>
            {r.count ? (
              <span className={clsx("text-[11px]", r.unread ? "rounded-full bg-cta px-1.5 leading-[17px] font-medium text-white" : r.on ? "" : "text-muted")}>{r.count}</span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-5 px-2 text-[11px] font-medium text-muted">Your open matters</p>
      <ul className="mt-1.5 mb-4 flex flex-col">
        {MATTERS.map(([name, dot]) => (
          <li key={name} className="flex h-[29px] items-center gap-2.5 px-2 text-[12.5px] text-ink-2">
            <span aria-hidden="true" className={clsx("size-[7px] rounded-full", dot)} />
            <span className="truncate">{name}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto rounded-xl bg-cta-soft p-3 ring-1 ring-[rgb(36_87_245/0.12)]">
        <p className="text-[11px] font-medium text-cta-ink">Your hours this week</p>
        <p className="mt-0.5 text-[21px] leading-7 font-medium tracking-[-0.04em]">26.5</p>
        <div aria-hidden="true" className="mt-2 flex h-8 items-end gap-1">
          {HOURS.map((h, i) => (
            <span key={i} className="flex-1 rounded-[3px] bg-cta" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

const TILES: { label: string; value: string; aside?: string; fill: number; bar: string }[] = [
  { label: "Days to the hearing", value: "3", aside: "Thu", fill: 86, bar: "bg-cta" },
  { label: "Citations to fix", value: "3", aside: "of 4", fill: 25, bar: "bg-warn-mark" },
  { label: "Exhibits ready", value: "5", aside: "of 6", fill: 83, bar: "bg-ok-mark" },
  { label: "Unbilled hours", value: "4.5", fill: 40, bar: "bg-cta" },
];

type Entry = { time: string; dot: string; title: string; note?: string; tag?: string; focus?: boolean };
const DAYS: { day: string; n: string; sub: string; tone: string; entries: Entry[]; free?: string; wide?: boolean }[] = [
  {
    day: "Mon",
    n: "11",
    sub: "Today",
    tone: "bg-warn-soft ring-[#f3dcb0]",
    entries: [
      { time: "9:00 AM", dot: "bg-cta", title: "Fix citations", note: "Reply brief" },
      { time: "5:00 PM", dot: "bg-warn-mark", title: "Reply brief due", tag: "Deadline", focus: true },
    ],
  },
  {
    day: "Tue",
    n: "12",
    sub: "2 entries",
    tone: "bg-[#f2f5fa] ring-[rgb(16_34_54/0.06)]",
    wide: true,
    entries: [
      { time: "10:00 AM", dot: "bg-[#7c5cf0]", title: "Exhibit list", note: "Sam Ortiz" },
      { time: "3:30 PM", dot: "bg-cta", title: "Outline argument" },
    ],
  },
  {
    day: "Wed",
    n: "13",
    sub: "1 entry",
    tone: "bg-[#f2f5fa] ring-[rgb(16_34_54/0.06)]",
    wide: true,
    entries: [{ time: "2:00 PM", dot: "bg-[#7c5cf0]", title: "Practice argument", note: "Dana and Sam" }],
    free: "Free until 2:00",
  },
  {
    day: "Thu",
    n: "14",
    sub: "Hearing",
    tone: "bg-cta-soft ring-[#cddaff]",
    entries: [{ time: "9:30 AM", dot: "bg-cta", title: "Motion to dismiss", note: "Courtroom 6B", tag: "Hearing" }],
  },
  {
    day: "Fri",
    n: "15",
    sub: "1 entry",
    tone: "bg-ok-soft ring-[#cbe8d6]",
    entries: [{ time: "2:00 PM", dot: "bg-ok-mark", title: "Call with Jordan", note: "What happens next" }],
    free: "Free after 3:00",
  },
];

function Week() {
  return (
    <ol className="grid grid-cols-3 gap-2 md:grid-cols-5">
      {DAYS.map((d) => (
        <li key={d.day} className={clsx("min-w-0 flex-col rounded-xl p-1.5 ring-1 ring-inset md:min-h-[290px]", d.tone, d.wide ? "hidden md:flex" : "flex")}>
          <p className="px-1.5 pt-1.5 text-[12.5px] font-semibold">
            {d.day} {d.n}
          </p>
          <p className={clsx("px-1.5 pb-2 text-[11px]", d.sub === "Today" ? "font-medium text-warn" : d.sub === "Hearing" ? "font-medium text-cta-ink" : "text-muted")}>{d.sub}</p>
          <div className="flex flex-1 flex-col gap-1.5">
            {d.entries.map((e) => (
              <div
                key={e.title}
                className={clsx(
                  "rounded-[9px] bg-paper p-2 shadow-[0_1px_2px_rgb(16_34_54/0.07)]",
                  e.focus ? "border-l-2 border-warn-mark ring-2 ring-[rgb(232_160_28/0.28)]" : "",
                )}
              >
                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="whitespace-nowrap">{e.time}</span>
                  <span aria-hidden="true" className={clsx("size-1.5 shrink-0 rounded-full", e.dot)} />
                </p>
                <p className="mt-0.5 text-[12px] leading-[1.35] font-semibold">{e.title}</p>
                {e.note ? <p className="text-[11px] leading-[1.4] text-muted">{e.note}</p> : null}
                {e.tag ? (
                  <span className={clsx("mt-1.5 inline-block rounded-full px-1.5 py-px text-[10.5px] font-medium", e.tag === "Deadline" ? "bg-warn-soft text-warn" : "bg-cta-soft text-cta-ink")}>
                    {e.tag}
                  </span>
                ) : null}
              </div>
            ))}
            {d.free ? <p className="mt-auto rounded-[9px] border border-dashed border-[rgb(16_34_54/0.16)] px-1 py-2 text-center text-[11px] text-ink-2">{d.free}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

const FILES: { product: Product; name: string; note: string; state: string; tone: string }[] = [
  { product: "docs", name: "Reply brief, draft 3", note: "Edited 8:52 AM", state: "3 citations need you", tone: "bg-warn-soft text-warn" },
  { product: "agreements", name: "Engagement letter", note: "Jordan Ellis", state: "Signed", tone: "bg-ok-soft text-ok" },
  { product: "invoices", name: "Invoice 0147", note: "Sent Dec 21", state: "Paid", tone: "bg-ok-soft text-ok" },
];

function Matter() {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line px-4">
        <p className="min-w-0 truncate text-[13px]">
          <span className="text-muted">Matters</span>
          <span aria-hidden="true" className="mx-2 text-[#c3cbd7]">/</span>
          <b className="font-semibold">Ellis lease dispute</b>
        </p>
        <span className="ml-auto hidden h-8 w-[164px] items-center gap-2 rounded-lg border border-line px-2.5 text-[12px] text-muted sm:flex">
          <Search className="size-3.5" aria-hidden="true" /> Search
          <kbd className="ml-auto rounded-[5px] bg-surface px-1.5 font-sans text-[10.5px] leading-[18px]">⌘K</kbd>
        </span>
        <span className="site-blue flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium text-white max-sm:ml-auto">
          <Plus className="size-3.5" aria-hidden="true" /> New
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3">
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {TILES.map((t) => (
            <div key={t.label} className="rounded-xl px-3 pt-2.5 pb-3 ring-1 ring-line ring-inset">
              <dt className="truncate text-[11.5px] text-muted">{t.label}</dt>
              <dd>
                <span className="text-[22px] leading-8 font-medium tracking-[-0.04em]">{t.value}</span>
                {t.aside ? <span className="ml-1.5 text-[11.5px] text-muted">{t.aside}</span> : null}
                <span aria-hidden="true" className="mt-1 block h-[3px] rounded-full bg-[#e9edf4]">
                  <span className={clsx("block h-full rounded-full", t.bar)} style={{ width: `${t.fill}%` }} />
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 grid flex-1">
          <Week />
        </div>
        <ul className="mt-2 rounded-xl ring-1 ring-line ring-inset">
          {FILES.map((f) => (
            <li key={f.name} className="flex h-[42px] items-center gap-2.5 border-t border-line px-3 text-[12.5px] first:border-t-0">
              <ProductLogo product={f.product} size={16} />
              <b className="truncate font-medium">{f.name}</b>
              <span className="truncate text-[11.5px] text-muted max-sm:hidden">{f.note}</span>
              <span className={clsx("ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", f.tone)}>{f.state}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const Source = ({ Icon, children }: { Icon: LucideIcon; children: ReactNode }) => (
  <span className="mt-1.5 flex w-fit items-center gap-1.5 rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-ink-2">
    <Icon className="size-3" aria-hidden="true" />
    {children}
  </span>
);

function Beside() {
  return (
    <div className="flex min-w-0 flex-col border-t border-line bg-[#fbfcfe] p-3 lg:border-t-0 lg:border-l">
      <p className="flex h-8 items-center gap-2 px-1 text-[13px] font-semibold">
        <SpectorMark size={20} /> Spector
        <span className="ml-auto rounded-full bg-cta-soft px-2 py-0.5 text-[11px] font-medium text-cta-ink">This matter</span>
      </p>
      <p className="mt-3 ml-auto max-w-[90%] rounded-[14px] rounded-br-[5px] bg-cta px-3 py-2 text-[12.5px] leading-[1.45] text-white">
        What&rsquo;s still open before Thursday?
      </p>
      <div className="mt-3 rounded-xl bg-paper p-3 text-[12.5px] leading-[1.45] shadow-[0_1px_2px_rgb(16_34_54/0.05)] ring-1 ring-line">
        <p>Two things in the file need you:</p>
        <ol className="mt-2 flex flex-col gap-2.5">
          <li>
            <b className="font-semibold">Three citations in the reply brief.</b> It&rsquo;s due today at 5:00.
            <Source Icon={FileText}>Reply brief, draft 3</Source>
          </li>
          <li>
            <b className="font-semibold">Exhibit 6 is missing.</b> Jordan found the mail receipt this morning.
            <Source Icon={MessageSquare}>Message, 10:42 AM</Source>
          </li>
        </ol>
      </div>
      <div className="mt-2 rounded-xl bg-paper p-3 shadow-[0_1px_2px_rgb(16_34_54/0.05)] ring-1 ring-line">
        <p className="flex items-center gap-1.5 text-[11.5px] text-muted">
          <ProductLogo product="messages" size={14} /> Reply to Jordan Ellis
        </p>
        <p className="mt-1.5 text-[12.5px] leading-[1.5]">
          Thank you, Jordan. Please send <span className="rounded bg-cta-soft px-1 text-cta-ink">a photo of the receipt</span> today and keep the original safe.
        </p>
        <span className="site-blue mt-3 grid h-9 place-items-center rounded-md text-[12.5px] font-medium text-white">Approve and send</span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 px-1 text-[11px] text-muted">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-ok-mark" /> Nothing is sent until you approve it
      </p>
      <div className="site-lift mt-3 flex h-10 items-center rounded-lg bg-paper pr-1.5 pl-3.5 text-[12.5px] text-muted lg:mt-auto">
        Ask about this matter
        <span aria-hidden="true" className="site-blue ml-auto grid size-7 place-items-center rounded-md text-white">
          <ArrowUp className="size-3.5" />
        </span>
      </div>
    </div>
  );
}

export function MatterSection() {
  return (
    <section id="product" aria-labelledby="product-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="product-title"
          label="The workspace"
          more={{ href: "/product/matters", label: "See Matters" }}
          title={
            <>
              Open a matter, <Soft>see all of it.</Soft>
            </>
          }
        >
          The deadlines, the drafts, the messages and the money sit on one page. Spector reads the same file you do, so its answers start from your case.
        </SectionHead>
        <Bezel className="mt-10 md:mt-12" inner="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_272px] xl:grid-cols-[192px_minmax(0,1fr)_280px]">
          <Rail />
          <Matter />
          <Beside />
        </Bezel>
        <SampleNote>A sample matter. The people, the firm and the case are fictional.</SampleNote>
      </Shell>
    </section>
  );
}
