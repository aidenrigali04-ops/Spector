import { clsx } from "clsx";
import { Check, CircleCheck, CornerDownRight } from "lucide-react";
import type { ReactNode } from "react";
import { PRODUCT_NAMES, ProductLogo, type Product } from "@/components/brand/logos";
import { Face } from "./frame";
import { H2, Label, LEDE, SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";

/*
 * The practice around the chat: six products, one picture each, then the eight of them around Spector. Each picture is
 * drawn at the app's own sizes and announced once, as an image with a name, so a screen reader hears what it shows
 * instead of every label inside it. People and firms are fictional.
 */

function Feature({
  product,
  title,
  body,
  picture,
  alt,
  id,
  className,
  well,
}: {
  product: Product;
  title: string;
  body: string;
  picture: ReactNode;
  alt: string;
  id?: string;
  className?: string;
  well?: string;
}) {
  return (
    <li id={id} className={clsx("site-card flex min-w-0 scroll-mt-24 flex-col rounded-[22px] p-[9px]", className)}>
      <div role="img" aria-label={alt} className={clsx("site-well relative h-[272px] overflow-hidden rounded-[14px] text-[12.5px] text-ink", well)}>
        {picture}
      </div>
      <div className="px-3.5 pt-5 pb-5 md:px-4">
        <h3 className="flex items-center gap-3 text-[18px] font-medium tracking-[-0.025em] text-ink">
          <span aria-hidden="true" className="grid size-[32px] place-items-center rounded-[10px] bg-cta-soft">
            <ProductLogo product={product} size={19} />
          </span>
          {title}
        </h3>
        <p className="mt-2.5 max-w-[56ch] text-[15px] leading-[1.55] text-ink-2">{body}</p>
      </div>
    </li>
  );
}

/* ---------- Pictures ---------- */

/** The check on a new client: the names it looked at, around the one that asked. */
function ConflictPicture() {
  const names: { n: string; what: string; at: string; near?: boolean }[] = [
    { n: "Harbor Point Properties", what: "Other side", at: "left-[4%] top-[7%] sm:top-[17%]", near: true },
    { n: "Harbor Dental Group", what: "Client since 2024", at: "right-[3%] top-[12%] max-sm:hidden" },
    { n: "Ellison Trust", what: "Former client", at: "left-[7%] bottom-[23%] max-sm:hidden" },
    { n: "J. Ellis Roofing", what: "Witness, 2023", at: "right-[5%] bottom-[20%] sm:bottom-[28%]" },
  ];
  return (
    <>
      <div className="site-dots absolute inset-0 [mask-image:radial-gradient(60%_80%_at_50%_45%,#000,transparent)]" />
      <div className="absolute top-[46%] left-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="relative grid size-[340px] place-items-center">
          <span className="site-sweep absolute inset-0 rounded-full" />
          <span className="absolute inset-0 rounded-full border border-dashed border-[rgb(36_87_245/0.2)]" />
          <span className="absolute inset-[52px] rounded-full border border-[rgb(36_87_245/0.16)]" />
          <span className="absolute inset-[104px] rounded-full border border-[rgb(36_87_245/0.16)] bg-[rgb(36_87_245/0.06)]" />
          <Face initials="JE" tint="blue" className="relative size-[60px]! text-[17px]! shadow-[0_0_0_5px_#fff,0_14px_28px_-8px_rgb(28_60_170/0.55)]" />
        </div>
      </div>
      {names.map((x) => (
        <div key={x.n} className={clsx("site-float absolute flex items-center gap-2.5 rounded-xl bg-paper py-2 pr-3.5 pl-2.5", x.at)}>
          <span className="grid size-[22px] place-items-center rounded-full bg-ok-soft text-ok">
            <Check className="size-3" strokeWidth={2.5} />
          </span>
          <span className="leading-[1.35]">
            <b className="block text-[12.5px] font-semibold">{x.n}</b>
            <span className="text-[11px] text-muted">{x.what}</span>
          </span>
        </div>
      ))}
      <div className="site-lift absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-paper py-1.5 pr-3.5 pl-2 text-[12.5px] font-medium whitespace-nowrap text-ok">
        <CircleCheck className="size-4 text-ok-mark" /> Jordan Ellis: no conflicts found
      </div>
    </>
  );
}

/** A page of the brief with one suggested change, waiting for a yes. */
function DraftPicture() {
  return (
    <div className="absolute inset-x-5 top-6 bottom-0 sm:inset-x-8">
      <div className="h-full rounded-t-lg bg-paper px-6 pt-4 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_18px_40px_-18px_rgb(24_48_120/0.35)]">
        <p className="text-center font-serif text-[12px] text-muted">Reply brief</p>
        <p className="mt-2 font-serif text-[14.5px] leading-[1.75]">
          Under the lease, notice takes effect when it is{" "}
          <span className="rounded-[3px] bg-danger-soft px-0.5 text-danger line-through">mailed to</span>{" "}
          <span className="rounded-[3px] bg-ok-soft px-0.5 text-ok">received by</span> the other party.
        </p>
        <span className="mt-3 block h-1.5 w-full rounded-full bg-[#edf0f5]" />
        <span className="mt-2.5 block h-1.5 w-4/5 rounded-full bg-[#edf0f5]" />
      </div>
      <div className="site-float absolute right-0 bottom-3 w-[244px] rounded-xl bg-paper p-3 sm:-right-3">
        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <ProductLogo product="docs" size={13} /> Lease agreement.pdf, page 9
        </p>
        <p className="mt-1 font-serif text-[13px] leading-[1.4]">&ldquo;Effective on the day it is received&rdquo;</p>
        <p className="mt-2.5 flex gap-1.5 text-[11.5px] font-medium">
          <span className="site-blue rounded-md px-3 py-1 text-white">Accept</span>
          <span className="rounded-md px-3 py-1 text-ink-2 ring-1 ring-line-strong ring-inset">Decline</span>
        </p>
      </div>
    </div>
  );
}

/** The client's thread, under the firm's own name. */
function ThreadPicture() {
  return (
    <div className="absolute inset-0 flex flex-col px-5 pt-4 leading-[1.45]">
      <p className="flex items-center gap-2.5 border-b border-line pb-3">
        <span className="grid size-8 place-items-center rounded-[9px] bg-[#1d3059] font-serif text-[14px] font-semibold text-white">H</span>
        <span className="leading-tight">
          <b className="block text-[13px] font-semibold">Hale &amp; Ortiz LLP</b>
          <span className="text-[11.5px] text-muted">Your lease dispute</span>
        </span>
      </p>
      <p className="mt-4 max-w-[82%] rounded-[14px] rounded-bl-[5px] bg-paper px-3.5 py-2.5 shadow-[0_1px_3px_rgb(16_34_54/0.09)]">
        I found the mail receipt from March 2. Do you need the original?
      </p>
      <p className="mt-2 ml-auto max-w-[82%] rounded-[14px] rounded-br-[5px] bg-cta px-3.5 py-2.5 text-white">
        A photo is fine for today, Jordan. Please keep the original safe.
      </p>
      <p className="mt-2 flex w-fit items-center gap-2.5 rounded-[14px] rounded-bl-[5px] bg-paper p-2 pr-4 shadow-[0_1px_3px_rgb(16_34_54/0.09)]">
        <span className="grid h-9 w-8 place-items-center rounded-md bg-[repeating-linear-gradient(to_bottom,#e3e9f4_0_2px,#f7f9fc_2px_6px)] ring-1 ring-line" />
        <span className="leading-tight">
          <b className="block text-[12px] font-semibold">Receipt, March 2.jpg</b>
          <span className="text-[11px] text-muted">Saved to the matter</span>
        </span>
      </p>
    </div>
  );
}

/** A week with every matter on it, by hour. */
function CalendarPicture() {
  const events: { d: number; s: number; h: number; t: string; m: string; c: string }[] = [
    { d: 0, s: 0.3, h: 1, t: "Intake call", m: "Vale Bakery", c: "bg-[#f1edff] border-[#7c5cf0] text-[#4f35b5]" },
    { d: 0, s: 1.9, h: 1.5, t: "Fix citations", m: "Ellis", c: "bg-cta-soft border-cta text-cta-ink" },
    { d: 1, s: 1, h: 1.7, t: "Exhibits", m: "Ellis", c: "bg-cta-soft border-cta text-cta-ink" },
    { d: 2, s: 0.4, h: 1.2, t: "Will review", m: "Marsh", c: "bg-warn-soft border-warn-mark text-warn" },
    { d: 2, s: 2.1, h: 1.3, t: "Papers", m: "Chen", c: "bg-[#f1edff] border-[#7c5cf0] text-[#4f35b5]" },
    { d: 3, s: 0.5, h: 2, t: "Hearing", m: "Ellis", c: "bg-cta border-[#1a3fd1] text-white" },
    { d: 4, s: 0.3, h: 1.3, t: "Draft terms", m: "Osei", c: "bg-ok-soft border-ok-mark text-ok" },
    { d: 4, s: 2, h: 1.2, t: "Title call", m: "Birch Street", c: "bg-warn-soft border-warn-mark text-warn" },
  ];
  const HOUR = 48;
  return (
    <div className="absolute top-4 bottom-0 left-4 w-[560px] overflow-hidden rounded-t-xl sm:right-5 sm:left-5 sm:w-auto bg-paper shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_12px_30px_-16px_rgb(24_48_120/0.3)]">
      <div className="grid grid-cols-[40px_repeat(5,minmax(0,1fr))] border-b border-line text-center">
        <span />
        {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d, i) => (
          <p key={d} className="border-l border-line py-1.5 leading-tight">
            <span className="block text-[11px] text-muted">{d}</span>
            <span className={clsx("mx-auto mt-0.5 grid size-6 place-items-center rounded-full text-[13px] font-medium", i === 0 && "bg-cta text-white")}>{11 + i}</span>
          </p>
        ))}
      </div>
      <div className="grid grid-cols-[40px_repeat(5,minmax(0,1fr))] border-b border-line text-[11px]">
        <span className="pt-1.5 pr-1.5 text-right text-[10.5px] text-muted">All day</span>
        <p className="border-l border-line p-[3px]">
          <span className="block truncate rounded-md bg-[#e8a01c] px-1.5 py-[3px] font-semibold text-[#2b1a00]">Brief due</span>
        </p>
        <span className="border-l border-line" />
        <span className="border-l border-line" />
        <span className="border-l border-line" />
        <span className="border-l border-line" />
      </div>
      <div className="relative grid grid-cols-[40px_repeat(5,minmax(0,1fr))]" style={{ height: HOUR * 5 }}>
        <div className="text-right text-[10.5px] text-muted">
          {["9 AM", "10 AM", "11 AM", "12 PM", "1 PM"].map((h) => (
            <p key={h} className="pr-1.5" style={{ height: HOUR }}>
              {h}
            </p>
          ))}
        </div>
        {[0, 1, 2, 3, 4].map((d) => (
          <div key={d} className="relative border-l border-line bg-[repeating-linear-gradient(to_bottom,rgb(16_34_54/0.06)_0_1px,transparent_1px_48px)]">
            {events
              .filter((e) => e.d === d)
              .map((e) => (
                <p
                  key={e.t}
                  className={clsx("absolute inset-x-[3px] overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 text-[11px] leading-[1.3]", e.c)}
                  style={{ top: e.s * HOUR, height: e.h * HOUR - 3 }}
                >
                  <b className="block truncate font-semibold">{e.t}</b>
                  <span className="block truncate">{e.m}</span>
                </p>
              ))}
          </div>
        ))}
        <span className="absolute left-[37px] h-px w-[calc((100%-40px)/5+3px)] bg-danger-mark" style={{ top: HOUR * 1.55 }}>
          <span className="absolute -top-[3px] left-0 size-[7px] rounded-full bg-danger-mark" />
        </span>
      </div>
    </div>
  );
}

/** The engagement letter on the client's phone. */
function PhonePicture() {
  return (
    <>
      <div className="absolute top-6 left-1/2 w-[246px] -translate-x-1/2 rounded-t-[36px] bg-[#0f2036] px-[7px] pt-[7px] shadow-[0_24px_60px_-20px_rgb(16_34_80/0.55)]">
        <div className="h-[300px] overflow-hidden rounded-t-[29px] bg-paper">
          <p className="flex items-center justify-between px-5 pt-2.5 text-[11px] font-semibold">
            4:12
            <span className="h-[15px] w-[58px] rounded-full bg-[#0f2036]" />
            <span className="flex h-[9px] w-[18px] items-center rounded-[3px] p-px ring-1 ring-[rgb(16_34_54/0.4)]">
              <span className="h-full w-3/4 rounded-[1.5px] bg-ink" />
            </span>
          </p>
          <div className="px-4 pt-4">
            <p className="text-[11px] text-muted">Hale &amp; Ortiz LLP</p>
            <p className="mt-0.5 font-serif text-[18px] leading-[1.25]">Engagement letter</p>
            <div className="mt-3 rounded-xl bg-cta-soft/70 px-3 pt-1.5 pb-1 ring-1 ring-cta-line ring-inset">
              <p className="text-[10.5px] text-cta-ink">Sign here</p>
              <p className="font-serif text-[23px] leading-[34px] italic">Jordan Ellis</p>
            </div>
            <span className="site-blue mt-3 grid h-10 place-items-center rounded-md text-[13px] font-medium text-white">Sign and finish</span>
          </div>
        </div>
      </div>
      <div className="site-float absolute bottom-8 left-[5%] rounded-xl bg-paper px-3 py-2.5 max-sm:hidden lg:max-xl:hidden">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold">
          <Face initials="DH" tint="navy" className="size-6! text-[9.5px]!" /> Dana Hale
        </p>
        <p className="mt-1 flex items-center gap-1 text-[11px] text-ok">
          <Check className="size-3" strokeWidth={2.5} /> Signed for the firm
        </p>
      </div>
      <div className="site-float absolute top-14 right-[5%] rounded-xl bg-paper px-3 py-2.5 max-sm:hidden lg:max-xl:hidden">
        <p className="text-[12px] font-semibold">Signing record</p>
        <p className="mt-0.5 text-[11px] text-muted">Kept on the matter</p>
      </div>
    </>
  );
}

/** Hours by week, billed and still to bill. */
function BillingPicture() {
  const weeks: [string, number, number][] = [
    ["Dec 7", 74, 0],
    ["Dec 14", 92, 0],
    ["Dec 21", 48, 0],
    ["Dec 28", 60, 10],
    ["Jan 4", 98, 16],
    ["Jan 11", 34, 52],
  ];
  return (
    <div className="absolute inset-0 flex flex-col px-5 pt-5 pb-4 sm:px-6">
      <div className="flex items-start justify-between gap-4">
        <p>
          <span className="block text-[12.5px] text-muted">Ellis lease dispute, hours</span>
          <span className="text-[32px] leading-10 font-medium tracking-[-0.05em]">46.5</span>
        </p>
        <p className="flex gap-3.5 pt-0.5 text-[12px] text-ink-2">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-cta" /> Billed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#b9cbff]" /> To bill
          </span>
        </p>
      </div>
      <div className="mt-3 grid min-h-0 flex-1 grid-cols-6 gap-2.5 sm:gap-3">
        {weeks.map(([w, billed, open], i) => (
          <div key={w} className="flex min-w-0 flex-col justify-end text-center">
            {open ? <span className="mb-[3px] rounded-[5px] bg-[repeating-linear-gradient(135deg,#c4d4ff_0_4px,#d7e2ff_4px_8px)]" style={{ height: open }} /> : null}
            <span className="rounded-[5px] bg-cta" style={{ height: billed }} />
            <span className={clsx("mt-2 truncate text-[11px]", i === 5 ? "font-semibold text-cta-ink" : "text-muted")}>{w}</span>
          </div>
        ))}
      </div>
      <p className="site-float absolute top-[60px] left-[40%] flex items-center gap-2 rounded-xl bg-paper px-3 py-2 text-[12px] font-medium max-sm:hidden">
        <CornerDownRight className="size-3.5 text-cta" /> 4.5 hours ready to invoice
      </p>
    </div>
  );
}

export function PracticeSection() {
  return (
    <section id="practice" aria-labelledby="practice-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="practice-title"
          label="Your practice"
          title={
            <>
              Everything between <Soft>the first call and the final invoice.</Soft>
            </>
          }
        >
          Six parts of running a practice, each made to do its job well and to pass what it knows to the next.
        </SectionHead>
        <ul className="mt-10 grid grid-cols-1 gap-4 md:mt-12 lg:grid-cols-12">
          <Feature
            className="lg:col-span-7"
            product="clients"
            title="A conflict check on every request"
            body="A new request is checked against the clients, opposing parties and witnesses your firm already knows, before you reply."
            alt="A conflict check for Jordan Ellis. Four similar names are cleared and no conflicts are found."
            picture={<ConflictPicture />}
          />
          <Feature
            className="lg:col-span-5"
            product="docs"
            title="Drafts that show their source"
            body="Spector suggests a change and the passage behind it. You accept it or you don’t."
            alt="A reply brief with a suggested change from mailed to received, and the lease passage that supports it."
            picture={<DraftPicture />}
          />
          <Feature
            id="portal"
            className="lg:col-span-5"
            product="messages"
            title="Clients hear from you in one place"
            body="A portal in your firm’s name for messages, files and signatures. What they send is saved to the matter."
            alt="A message thread in the client portal of Hale and Ortiz LLP. The client sends a photo of a receipt, which is saved to the matter."
            picture={<ThreadPicture />}
          />
          <Feature
            className="lg:col-span-7"
            product="calendar"
            title="Every matter on one calendar"
            body="Hearings, deadlines and client calls sit side by side, so you see the week a brief is due before it arrives."
            alt="A week in Calendar with entries from four matters, including a brief due on Monday and a hearing on Thursday."
            picture={<CalendarPicture />}
          />
          <Feature
            className="lg:col-span-6"
            product="agreements"
            title="Signed before they’ve left the building"
            body="Send an engagement letter and your client signs it on any phone. The signing record stays with the matter."
            alt="An engagement letter being signed on a phone by Jordan Ellis, after Dana Hale signed for the firm."
            picture={<PhonePicture />}
          />
          <Feature
            className="lg:col-span-6"
            product="invoices"
            title="Time that turns into an invoice"
            body="Hours are kept on the matter as you work. When it’s time to bill, they’re already there."
            alt="A chart of billed and unbilled hours by week, with 4.5 hours ready to invoice."
            picture={<BillingPicture />}
          />
        </ul>
        <Hub />
        <SampleNote>The people, firms and figures in these pictures are fictional.</SampleNote>
      </Shell>
    </section>
  );
}

/* ---------- The hub ---------- */

/** Where each product sits, in the drawing's own 1120 by 400 units; the line runs from it to the middle. */
const NODES: { product: Product; x: number; y: number }[] = [
  { product: "clients", x: 236, y: 50 },
  { product: "matters", x: 152, y: 150 },
  { product: "docs", x: 152, y: 250 },
  { product: "calendar", x: 236, y: 350 },
  { product: "agreements", x: 884, y: 50 },
  { product: "messages", x: 968, y: 150 },
  { product: "invoices", x: 968, y: 250 },
  { product: "verify", x: 884, y: 350 },
];

function Hub() {
  return (
    <div className="site-card relative mt-4 overflow-hidden rounded-[22px] px-5 pt-12 pb-10 md:pt-14 md:pb-14">
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(46%_54%_at_50%_70%,#e6ecfe,transparent)]" />
      <div className="relative flex flex-col items-center text-center">
        <Label>One file</Label>
        <h3 className={clsx(H2, "mt-5 text-[30px]! md:text-[38px]!")}>
          Eight products, <Soft>one set of facts.</Soft>
        </h3>
        <p className={clsx(LEDE, "mt-4 max-w-[44ch] text-balance")}>
          A client added in one is there in the rest. Nobody types a name twice, and Spector can answer from all of it.
        </p>
      </div>

      <div className="relative mx-auto mt-8 h-[400px] max-w-[1120px] max-lg:hidden">
        <svg aria-hidden="true" viewBox="0 0 1120 400" preserveAspectRatio="none" className="absolute inset-0 size-full" fill="none">
          {NODES.map((n) => {
            const mid = n.x + (560 - n.x) * 0.52;
            return (
              <path
                key={n.product}
                className="site-flow"
                d={`M${n.x} ${n.y} C ${mid} ${n.y}, ${mid} 200, 560 200`}
                stroke="#a9bdf6"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        <span aria-hidden="true" className="absolute top-1/2 left-1/2 size-[372px] -translate-1/2 rounded-full border border-dashed border-[rgb(36_87_245/0.18)]" />
        <span aria-hidden="true" className="absolute top-1/2 left-1/2 size-[262px] -translate-1/2 rounded-full border border-[rgb(36_87_245/0.12)]" />
        <HubMark className="absolute top-1/2 left-1/2 -translate-1/2" />
        <ul>
          {NODES.map((n) => (
            <li
              key={n.product}
              className="site-lift absolute flex h-12 -translate-1/2 items-center gap-2.5 rounded-full bg-paper pr-5 pl-2 text-[14.5px] text-ink"
              style={{ left: `${(n.x / 1120) * 100}%`, top: n.y }}
            >
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-cta-soft">
                <ProductLogo product={n.product} size={18} />
              </span>
              {PRODUCT_NAMES[n.product]}
            </li>
          ))}
        </ul>
      </div>

      <div className="relative mt-9 flex flex-col items-center gap-8 lg:hidden">
        <HubMark />
        <ul className="flex max-w-[460px] flex-wrap justify-center gap-2.5">
          {NODES.map((n) => (
            <li key={n.product} className="site-lift flex h-11 items-center gap-2 rounded-full bg-paper pr-4 pl-2 text-[14px] text-ink">
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-cta-soft">
                <ProductLogo product={n.product} size={16} />
              </span>
              {PRODUCT_NAMES[n.product]}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function HubMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={clsx("grid size-[152px] place-items-center rounded-full bg-[rgb(36_87_245/0.09)]", className)}>
      <span className="grid size-[92px] place-items-center rounded-[26px] bg-paper shadow-[0_1px_2px_rgb(16_34_54/0.06),0_22px_44px_-14px_rgb(28_60_170/0.5)]">
        <span className="grid size-[76px] place-items-center rounded-[20px] bg-cta">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
          <img src="/brand/spector-logo-white.png" alt="" width={46} height={46} loading="lazy" />
        </span>
      </span>
    </span>
  );
}
