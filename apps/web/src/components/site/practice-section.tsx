import { clsx } from "clsx";
import { Check, CircleCheck, CornerDownRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLogo, type Product } from "@/components/brand/logos";
import { ProductLogo as PortalLogo } from "./demo/marks";
import { Face } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";
import { PRODUCT_PAGES, type ProductSlug } from "./product/pages";

/*
 * The practice around the chat: six products, one picture each, and each card leads to its product's page. Each picture is
 * drawn at the app's own sizes and announced once, as an image with a name, so a screen reader hears what it shows
 * instead of every label inside it. People and firms are fictional.
 */

function Feature({
  product,
  page,
  title,
  body,
  picture,
  alt,
  id,
  className,
  well,
}: {
  product: Product | "portal";
  /** The page that tells the rest. */
  page: ProductSlug;
  title: string;
  body: string;
  picture: ReactNode;
  alt: string;
  id?: string;
  className?: string;
  well?: string;
}) {
  return (
    <li id={id} className={clsx("site-card group relative flex min-w-0 scroll-mt-24 flex-col rounded-[22px] p-[9px]", className)}>
      <div role="img" aria-label={alt} className={clsx("site-well relative h-[272px] overflow-hidden rounded-[14px] text-[12.5px] text-ink", well)}>
        {picture}
      </div>
      <div className="px-3.5 pt-5 pb-5 md:px-4">
        <h3 className="flex items-center gap-3 text-[18px] font-medium tracking-[-0.025em] text-ink">
          <span aria-hidden="true" className="grid size-[32px] place-items-center rounded-[10px] bg-cta-soft">
            {product === "portal" ? <PortalLogo product="portal" size={19} /> : <ProductLogo product={product} size={19} />}
          </span>
          {title}
        </h3>
        <p className="mt-2.5 max-w-[56ch] text-[15px] leading-[1.55] text-ink-2">{body}</p>
        {/* The link covers the card, so the whole of it can be clicked. */}
        <Link
          href={PRODUCT_PAGES[page].path}
          className="mt-3 inline-block text-[15px] font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 group-hover:decoration-cta after:absolute after:inset-0 after:rounded-[22px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-cta"
        >
          See {PRODUCT_PAGES[page].name}
        </Link>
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

/** What the firm asked a client for, in the portal, and the photo they sent back. */
function RequestPicture() {
  return (
    <div className="absolute inset-0 flex flex-col px-5 pt-4 leading-[1.45]">
      <p className="flex items-center gap-2.5 border-b border-line pb-3">
        <span className="grid size-8 place-items-center rounded-[9px] bg-[#1d3059] font-serif text-[14px] font-semibold text-white">H</span>
        <span className="leading-tight">
          <b className="block text-[13px] font-semibold">Hale &amp; Ortiz LLP</b>
          <span className="text-[11.5px] text-muted">Your lease dispute</span>
        </span>
      </p>
      <div className="mt-4 rounded-[14px] bg-paper p-4 shadow-[0_1px_3px_rgb(16_34_54/0.09)]">
        <b className="block text-[14px] font-semibold">Your mail receipt from March 2</b>
        <p className="mt-1 text-ink-2">It shows the day you mailed the notice. A photo is fine. Please keep the original safe.</p>
        <p className="mt-3 flex items-center gap-2.5 border-t border-line pt-3">
          <span className="grid h-9 w-8 place-items-center rounded-md bg-[repeating-linear-gradient(to_bottom,#e3e9f4_0_2px,#f7f9fc_2px_6px)] ring-1 ring-line" />
          <span className="leading-tight">
            <b className="block text-[12px] font-semibold">Receipt, March 2.jpg</b>
            <span className="text-[11px] text-muted">Sent to Hale &amp; Ortiz</span>
          </span>
          <CircleCheck className="ml-auto size-[18px] text-ok" />
        </p>
      </div>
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

/** The engagement letter as the client signs it: the firm's signature on it already, and theirs going on. */
function LetterPicture() {
  return (
    <div className="absolute inset-0 grid place-items-center p-4">
      <div className="w-full max-w-[432px] rounded-2xl bg-paper px-5 pt-4 pb-4 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_24px_50px_-22px_rgb(24_48_120/0.45)] sm:px-7 sm:pb-5">
        <p className="flex items-baseline justify-between gap-3 whitespace-nowrap">
          <span className="font-serif text-[18px] font-semibold tracking-[-0.02em] sm:text-[19px]">Engagement letter</span>
          <span className="text-[12px] text-muted">Hale &amp; Ortiz</span>
        </p>
        <p className="mt-2 font-serif text-[13px] leading-[1.55] text-ink-2">We&rsquo;ll represent you in the dispute with your landlord over 14 Quay Street.</p>
        <div className="mt-2.5 grid grid-cols-2 gap-5">
          <div>
            <p className="flex h-[46px] items-end border-b border-ink/40 px-1 pb-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of a signature, already sized. */}
              <img src="/site/signature-dana.webp" alt="" width={132} height={28} loading="lazy" />
            </p>
            <p className="mt-1.5 truncate text-[11.5px] text-muted">Dana Hale, for the firm</p>
          </div>
          <div>
            <p className="flex h-[46px] items-end border-b-2 border-cta bg-cta-soft px-1.5 pb-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small drawing of a signature, already sized. */}
              <img src="/site/signature-jordan.webp" alt="" width={132} height={24} loading="lazy" />
            </p>
            <p className="mt-1.5 truncate text-[11.5px] text-muted">Jordan Ellis, client</p>
          </div>
        </div>
        <span className="site-blue mt-3 grid h-9 place-items-center rounded-md text-[13px] font-medium text-white">Finish signing</span>
      </div>
    </div>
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
            page="clients"
            title="A conflict check on every request"
            body="A new request is checked against the clients, opposing parties and witnesses your firm already knows, before you reply."
            alt="A conflict check for Jordan Ellis. Four similar names are cleared and no conflicts are found."
            picture={<ConflictPicture />}
          />
          <Feature
            className="lg:col-span-5"
            product="docs"
            page="docs"
            title="Drafts that show their source"
            body="Spector suggests a change and the passage behind it. You accept it or you don’t."
            alt="A reply brief with a suggested change from mailed to received, and the lease passage that supports it."
            picture={<DraftPicture />}
          />
          <Feature
            id="portal"
            className="lg:col-span-5"
            product="portal"
            page="portal"
            title="Clients hear from you in one place"
            body="A portal in your firm’s name for updates, files and signatures. What they send goes on the matter once you accept it."
            alt="The client portal of Hale and Ortiz LLP. The firm asked for a mail receipt, and the client has sent a photo of it."
            picture={<RequestPicture />}
          />
          <Feature
            className="lg:col-span-7"
            product="calendar"
            page="calendar"
            title="Every matter on one calendar"
            body="Hearings, deadlines and client calls sit side by side, so you see the week a brief is due before it arrives."
            alt="A week in Calendar with entries from four matters, including a brief due on Monday and a hearing on Thursday."
            picture={<CalendarPicture />}
          />
          <Feature
            className="lg:col-span-6"
            product="agreements"
            page="agreements"
            title="Signed before they’ve left the building"
            body="Send an engagement letter and your client signs it on any phone. The signing record stays with the matter."
            alt="An engagement letter from Hale and Ortiz. Dana Hale has signed for the firm, and the client, Jordan Ellis, is signing."
            picture={<LetterPicture />}
          />
          <Feature
            className="lg:col-span-6"
            product="invoices"
            page="invoices"
            title="Time that turns into an invoice"
            body="Hours are kept on the matter as you work. When it’s time to bill, they’re already there."
            alt="A chart of billed and unbilled hours by week, with 4.5 hours ready to invoice."
            picture={<BillingPicture />}
          />
        </ul>
        <SampleNote>The people, firms and figures in these pictures are fictional.</SampleNote>
      </Shell>
    </section>
  );
}
