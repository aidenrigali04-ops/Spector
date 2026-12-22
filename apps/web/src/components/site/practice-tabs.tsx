"use client";

import { clsx } from "clsx";
import {
  Building2,
  CalendarClock,
  Check,
  FileCheck2,
  FileText,
  Gavel,
  House,
  PenLine,
  Receipt,
  ScrollText,
  Search,
  UserPlus,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { Bezel, IconTile } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";

/*
 * The same workspace on five kinds of matter. Each tab shows what a matter like that keeps on its page and how far one
 * sample has come, step by step. The clients are fictional.
 */

type State = "done" | "now" | "next";
type Step = { name: string; Icon: LucideIcon; when: string; note: string; state: State };
interface Practice {
  id: string;
  label: string;
  Icon: LucideIcon;
  body: string;
  keeps: { Icon: LucideIcon; name: string; value: string }[];
  matter: string;
  where: string;
  steps: Step[];
  ask: string;
}

const step = (name: string, Icon: LucideIcon, when: string, note: string, state: State): Step => ({ name, Icon, when, note, state });

const PRACTICES: Practice[] = [
  {
    id: "litigation",
    label: "Litigation",
    Icon: Gavel,
    body: "Court dates decide the week. The brief, its exhibits and the hearing stay on one page, with every citation checked.",
    keeps: [
      { Icon: CalendarClock, name: "Next date", value: "Hearing, Jan 14" },
      { Icon: FileCheck2, name: "Citations", value: "1 of 4 checked" },
      { Icon: FileText, name: "Exhibits", value: "5 of 6 in" },
    ],
    matter: "Ellis lease dispute",
    where: "Reply brief due today",
    steps: [
      step("Intake", UserPlus, "Dec 18", "Form", "done"),
      step("Conflicts", Search, "Dec 18", "None", "done"),
      step("Engaged", PenLine, "Dec 21", "Signed", "done"),
      step("Brief", FileText, "Jan 11", "Draft 3", "now"),
      step("Hearing", Gavel, "Jan 14", "9:30 AM", "next"),
      step("Invoice", Receipt, "Jan 31", "4.5 h", "next"),
    ],
    ask: "Three citations in the reply brief. Jordan’s mail receipt is still to be added as Exhibit 6.",
  },
  {
    id: "family",
    label: "Family",
    Icon: UsersRound,
    body: "Clients are living through it. They get one private place for messages and papers, and you get the history in order.",
    keeps: [
      { Icon: UsersRound, name: "People on the matter", value: "2 parents, 1 child" },
      { Icon: FileText, name: "Financial papers", value: "9 of 11 in" },
      { Icon: CalendarClock, name: "Next date", value: "Mediation, Jan 20" },
    ],
    matter: "Chen custody change",
    where: "Mediation on January 20",
    steps: [
      step("Intake", UserPlus, "Dec 9", "Profile", "done"),
      step("Conflicts", Search, "Dec 9", "None", "done"),
      step("Engaged", PenLine, "Dec 11", "Signed", "done"),
      step("Papers", FileText, "Jan 8", "9 of 11", "now"),
      step("Mediation", UsersRound, "Jan 20", "10 AM", "next"),
      step("Order", ScrollText, "Feb", "To file", "next"),
    ],
    ask: "Two papers are missing: the December pay stub and the school calendar. A request to Maya is drafted.",
  },
  {
    id: "estates",
    label: "Estates",
    Icon: ScrollText,
    body: "The will, the trust and the people named in them have to agree. Spector reads them together and points at what doesn’t.",
    keeps: [
      { Icon: ScrollText, name: "Documents", value: "Will, trust, 2 powers" },
      { Icon: UsersRound, name: "People named", value: "7" },
      { Icon: PenLine, name: "Signing", value: "Jan 13, in person" },
    ],
    matter: "Marsh estate plan",
    where: "Signing on January 13",
    steps: [
      step("Intake", UserPlus, "Nov 30", "Form", "done"),
      step("Conflicts", Search, "Nov 30", "None", "done"),
      step("Engaged", PenLine, "Dec 2", "Signed", "done"),
      step("Drafts", FileText, "Dec 19", "Approved", "done"),
      step("Review", FileCheck2, "Jan 11", "1 name", "now"),
      step("Signing", ScrollText, "Jan 13", "2 PM", "next"),
    ],
    ask: "The trust calls the trustee Ann Marsh and the will says Anne. One of them needs to change before signing.",
  },
  {
    id: "real-estate",
    label: "Real estate",
    Icon: House,
    body: "A closing is a list that has to reach zero. See what’s signed, what’s late and who you’re waiting for.",
    keeps: [
      { Icon: House, name: "Closing", value: "Jan 29" },
      { Icon: FileCheck2, name: "Closing list", value: "14 of 18 done" },
      { Icon: PenLine, name: "Waiting for", value: "Seller, 2 papers" },
    ],
    matter: "Birch Street purchase",
    where: "Closing on January 29",
    steps: [
      step("Intake", UserPlus, "Dec 14", "Referral", "done"),
      step("Conflicts", Search, "Dec 14", "None", "done"),
      step("Engaged", PenLine, "Dec 15", "Signed", "done"),
      step("Contract", FileText, "Dec 28", "Signed", "done"),
      step("Title", Search, "Jan 12", "2 items", "now"),
      step("Closing", House, "Jan 29", "11 AM", "next"),
    ],
    ask: "Two title items are open: an old mortgage with no release, and a driveway easement the contract doesn’t mention.",
  },
  {
    id: "business",
    label: "Business",
    Icon: Building2,
    body: "Clients come back with the next contract. Everything you’ve agreed for them before is there to work from.",
    keeps: [
      { Icon: Building2, name: "Client since", value: "2023" },
      { Icon: FileText, name: "Agreements on file", value: "26" },
      { Icon: Receipt, name: "Unbilled", value: "3.2 hours" },
    ],
    matter: "Vale Bakery lease",
    where: "Comments due on January 12",
    steps: [
      step("Request", UserPlus, "Jan 4", "Message", "done"),
      step("Conflicts", Search, "Jan 4", "None", "done"),
      step("Review", FileText, "Jan 7", "22 pages", "done"),
      step("Comments", PenLine, "Jan 12", "3 clauses", "now"),
      step("Signature", FileCheck2, "Jan 19", "2 people", "next"),
      step("Invoice", Receipt, "Jan 31", "3.2 h", "next"),
    ],
    ask: "The rent increase isn’t capped in this lease. Their 2023 lease capped it at 3% a year, on page 6.",
  },
];

const LOOK: Record<State, { card: string; icon: string; chip: string; label: string }> = {
  done: { card: "bg-[#eff9f3] ring-[#cfead9]", icon: "text-ok", chip: "bg-ok text-white", label: "Done" },
  now: { card: "bg-warn-soft ring-[#f3dcb0]", icon: "text-warn", chip: "bg-[#fbdfa8] text-[#734400]", label: "Needs you" },
  next: { card: "bg-[#f3f6fb] ring-[rgb(16_34_54/0.07)]", icon: "text-muted", chip: "bg-[#e3e9f2] text-ink-2", label: "Next" },
};

export function PracticeTabs() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const p = PRACTICES[active]!;
  const done = p.steps.filter((s) => s.state === "done").length;

  const onKeyDown = (e: KeyboardEvent) => {
    const last = PRACTICES.length - 1;
    const to = { ArrowRight: active === last ? 0 : active + 1, ArrowLeft: active === 0 ? last : active - 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setActive(to);
    tabs.current[to]?.focus();
  };

  return (
    <section id="areas" aria-labelledby="areas-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="areas-title"
          label="By practice"
          title={
            <>
              Same workspace, <Soft>a different matter every day.</Soft>
            </>
          }
        >
          Pick the work you do. Here&rsquo;s one matter from each, how far it has come, and what Spector says is still open.
        </SectionHead>
        <Bezel className="mt-10 md:mt-12" inner="bg-[linear-gradient(to_bottom,#fff,#fbfcfe)] p-3 md:p-4">
          <div className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:px-0">
            <div role="tablist" aria-label="Practice" onKeyDown={onKeyDown} className="mx-auto flex w-max gap-0.5 rounded-xl bg-[#edf1f7] p-[5px]">
              {PRACTICES.map((x, i) => (
                <button
                  key={x.id}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`area-${x.id}`}
                  aria-selected={i === active}
                  aria-controls="area-panel"
                  tabIndex={i === active ? 0 : -1}
                  onClick={() => setActive(i)}
                  className={clsx(
                    "flex h-[38px] items-center gap-2 rounded-md px-4 text-[14.5px] whitespace-nowrap transition-[background-color,color,box-shadow] focus-visible:outline-2 focus-visible:outline-cta",
                    i === active ? "site-lift bg-paper text-ink" : "text-ink-2 hover:text-ink",
                  )}
                >
                  <x.Icon className={clsx("size-4", i === active && "text-cta")} strokeWidth={1.75} aria-hidden="true" />
                  {x.label}
                </button>
              ))}
            </div>
          </div>

          <div id="area-panel" role="tabpanel" aria-labelledby={`area-${p.id}`} tabIndex={0} className="mt-4 grid grid-cols-1 gap-6 rounded-2xl focus-visible:outline-2 focus-visible:outline-cta lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)] lg:gap-9">
            <div className="px-2 pt-3 lg:pt-7 lg:pb-6 lg:pl-5">
              <h3 className="text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink">{p.label}</h3>
              <p className="mt-2.5 max-w-[46ch] text-[15.5px] leading-[1.6] text-ink-2 lg:min-h-[75px]">{p.body}</p>
              <dl className="mt-6 flex flex-col gap-2">
                {p.keeps.map((k) => (
                  <div key={k.name} className="flex min-h-[54px] items-center gap-3 rounded-[14px] bg-paper py-2 pr-3 pl-2.5 ring-1 ring-line ring-inset">
                    <IconTile>
                      <k.Icon strokeWidth={1.75} />
                    </IconTile>
                    <dt className="text-[14.5px] text-ink">{k.name}</dt>
                    <dd className="ml-auto rounded-full bg-surface px-2.5 py-1 text-right text-[13px] text-ink ring-1 ring-line ring-inset">{k.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="rounded-[18px] bg-paper p-4 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_1px_2px_rgb(16_34_54/0.05),0_10px_26px_-16px_rgb(24_48_120/0.28)] sm:p-5">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="text-[13px] text-muted">{p.where}</p>
                  <p className="mt-0.5 text-[22px] leading-tight font-medium tracking-[-0.035em] text-ink">{p.matter}</p>
                </div>
                <p className="shrink-0 pb-0.5 text-[13px] text-muted">
                  {done} of {p.steps.length} done
                </p>
              </div>
              <ol className="mt-4 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {p.steps.map((s) => {
                  const look = LOOK[s.state];
                  return (
                    <li key={s.name} className={clsx("flex min-h-[158px] min-w-0 flex-col items-center rounded-xl p-1 text-center ring-1 ring-inset sm:min-h-[188px]", look.card)}>
                      <p className="mt-2.5 max-w-full truncate px-0.5 text-[12.5px] font-semibold text-ink">{s.name}</p>
                      <s.Icon className={clsx("mt-3 size-[22px]", look.icon)} strokeWidth={1.6} aria-hidden="true" />
                      <p className="mt-3 text-[12px] text-ink-2">{s.when}</p>
                      <p className="text-[12px] text-ink-2">{s.note}</p>
                      <p className={clsx("mt-auto flex h-[26px] w-full items-center justify-center gap-1 rounded-[9px] text-[11.5px] font-medium", look.chip)}>
                        {s.state === "done" ? <Check className="size-3" strokeWidth={2.5} aria-hidden="true" /> : null}
                        {look.label}
                      </p>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-3 rounded-[14px] bg-desk px-4 py-3.5 text-[14px] leading-[1.6] text-ink-2 sm:min-h-[73px]">
                <b className="font-semibold text-ink">Still open:</b> {p.ask}
              </p>
            </div>
          </div>
        </Bezel>
        <SampleNote>Sample matters. The clients and the details are fictional.</SampleNote>
      </Shell>
    </section>
  );
}
