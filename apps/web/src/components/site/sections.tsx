import { clsx } from "clsx";
import { Check, CircleCheck, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { siteButton } from "./buttons";
import { Bezel, Face } from "./frame";
import { H2, Label, LEDE, SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";
import { PRICE, SITE_LINKS, START_TRIAL, TRIAL_DAYS } from "./links";
import { LawyerPhoto, ProfilePage } from "./profile-page";
import { TalkToUs } from "./talk-to-us";

/** The landing page's pitch to lawyers: a free public profile, shown as the page clients will see. */
export function ClaimSection() {
  return (
    <section id="lawyers" aria-labelledby="lawyers-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <Bezel inner="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="flex flex-col items-start p-6 md:p-10 lg:py-14 lg:pr-6">
            <Label>For every lawyer</Label>
            <h2 id="lawyers-title" className={clsx(H2, "mt-5 text-[34px]! md:text-[44px]!")}>
              A free profile <Soft>that brings clients to you.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>
              Clients find you by practice area and place, read about your work, and ask for a consultation. It lands in your Spector workspace.
            </p>
            <ul className="mt-7 flex flex-col gap-2.5">
              {["Your bar admission, checked before you’re listed", "A conflict check on every request", "Never a fee per lead, or a share of yours"].map((f) => (
                <li key={f} className="flex items-center gap-2.5 text-[14.5px] text-ink">
                  <Check className="size-4 shrink-0 text-cta" aria-hidden="true" /> {f}
                </li>
              ))}
            </ul>
            <Link href={SITE_LINKS.claimSignUp} className={siteButton("primary", "mt-9 lg:mt-auto")}>
              Create free profile
            </Link>
          </div>
          <div className="site-well relative m-2 mt-0 overflow-hidden rounded-[14px] px-4 pt-6 sm:px-10 sm:pt-10 lg:mt-2 lg:ml-0">
            <div className="overflow-hidden rounded-t-[18px] bg-paper shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_24px_60px_-28px_rgb(24_48_120/0.45)]">
              <ProfilePage compact />
              <dl className="flex h-[156px] flex-col gap-3 px-6 text-[13.5px] max-sm:hidden sm:px-7">
                <div>
                  <dt className="text-[12px] text-muted">Admitted</dt>
                  <dd className="text-ink">New York and New Jersey</dd>
                </div>
                <div>
                  <dt className="text-[12px] text-muted">Speaks</dt>
                  <dd className="text-ink">English and Korean</dd>
                </div>
              </dl>
              <div className="h-[150px] sm:hidden" />
            </div>
            <div className="site-float absolute right-4 bottom-5 w-[286px] rounded-2xl bg-paper p-4 sm:right-6">
              <p className="flex items-center justify-between text-[12px] text-muted">
                <span className="flex items-center gap-1.5">
                  <ProductLogo product="clients" size={14} /> In your workspace
                </span>
                <span className="rounded-full bg-cta-soft px-2 py-0.5 text-[11px] font-medium text-cta-ink">New</span>
              </p>
              <p className="mt-2.5 flex items-center gap-2.5">
                <Face initials="MC" tint="blue" />
                <span className="leading-[1.35]">
                  <b className="block text-[13.5px] font-semibold text-ink">Maya Chen</b>
                  <span className="text-[12px] text-ink-2">Changing a custody schedule</span>
                </span>
              </p>
              <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 text-[12px] font-medium text-ok">
                <CircleCheck className="size-3.5 text-ok-mark" aria-hidden="true" /> No conflicts found
              </p>
            </div>
          </div>
        </Bezel>
        <SampleNote>A sample profile. Elena Park, her firm and Maya Chen are fictional.</SampleNote>
      </Shell>
    </section>
  );
}

const WORKSPACE = ["Every part of Spector", "Citation checks on your drafts", "Letters sent, signed and filed", "Time that becomes an invoice", "Your free lawyer profile"];
const FIRM = [
  "Everything in Workspace, for each person",
  "Ethical walls between colleagues",
  "Approval before anything goes out",
  "Cover for whoever’s away",
  "Help moving your firm in",
];
const PROFILE = ["A public page about your practice", "Your bar admission, checked", "Consultation requests", "You choose who sees it", "Yours if you change firms"];

const Features = ({ items, onBlue = false }: { items: readonly string[]; onBlue?: boolean }) => (
  <ul className={clsx("mt-6 mb-8 flex flex-col gap-3 border-t pt-6 text-[14.5px]", onBlue ? "border-white/25 text-white" : "border-line text-ink")}>
    {items.map((f) => (
      <li key={f} className="flex gap-3">
        <Check className={clsx("mt-[3px] size-4 shrink-0", onBlue ? "text-white" : "text-cta")} aria-hidden="true" />
        {f}
      </li>
    ))}
  </ul>
);

function Plan({ name, tag, body, big, unit, items, action, featured = false }: { name: string; tag: string; body: string; big: string; unit?: string; items: readonly string[]; action: ReactNode; featured?: boolean }) {
  return (
    <div
      className={clsx(
        "flex flex-col rounded-[22px] p-6 md:p-7",
        featured
          ? "bg-cta text-white shadow-[0_24px_60px_-30px_rgb(28_60_170/0.65)] lg:-my-2.5 lg:py-[38px]"
          : "site-card",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[19px] font-medium tracking-[-0.025em]">{name}</h3>
        <span className={clsx("rounded-full px-2.5 py-1 text-[12px] font-medium", featured ? "bg-[rgb(12_35_130/0.35)] text-white" : "bg-cta-soft text-cta-ink")}>{tag}</span>
      </div>
      <p className={clsx("mt-3 text-[14.5px] leading-[1.5] lg:min-h-[44px]", featured ? "text-white" : "text-ink-2")}>{body}</p>
      <p className="mt-5 flex items-baseline gap-2">
        <span className="text-[48px] leading-none font-medium tracking-[-0.055em]">{big}</span>
        {unit ? <span className={clsx("text-[14px]", featured ? "text-white" : "text-muted")}>{unit}</span> : null}
      </p>
      <Features items={items} onBlue={featured} />
      <div className="mt-auto">{action}</div>
    </div>
  );
}

/** The three ways in: a free profile, the workspace at its price after a trial (owner, 2026-12-23), and a firm's own plan. */
export function PlansSection() {
  return (
    <section id="plans" aria-labelledby="plans-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          center
          id="plans-title"
          label="Pricing"
          title={
            <>
              Try it for {TRIAL_DAYS} days. <Soft>Then decide.</Soft>
            </>
          }
        >
          No card to start, and nothing is charged unless you subscribe.{" "}
          <Link href={SITE_LINKS.pricing} className="font-medium whitespace-nowrap text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
            See what&rsquo;s in it
          </Link>
        </SectionHead>
        <div className="mt-12 grid grid-cols-1 gap-4 lg:mt-16 lg:grid-cols-3">
          <Plan
            name="Lawyer profile"
            tag="Free"
            body="For a lawyer who wants to be found by clients."
            big="$0"
            unit="for every lawyer"
            items={PROFILE}
            action={
              <Link href={SITE_LINKS.claimSignUp} className={siteButton("secondary", "w-full")}>
                Create free profile
              </Link>
            }
          />
          <Plan
            featured
            name="Workspace"
            tag={`${TRIAL_DAYS} days free`}
            body="For a lawyer who wants the work in one place."
            big={`$${PRICE}`}
            unit="a month, after the trial"
            items={WORKSPACE}
            action={
              <Link href={SITE_LINKS.startFree} className={siteButton("onBlue", "w-full")}>
                {START_TRIAL}
              </Link>
            }
          />
          <Plan
            name="Firm"
            tag="For your whole team"
            body="For firms sharing clients, matters and a calendar."
            big="Let’s talk"
            items={FIRM}
            action={<TalkToUs plan="Firm" featured={false} />}
          />
        </div>
        <p className="site-label mx-auto mt-8 flex w-fit items-center gap-2.5 rounded-[14px] bg-paper px-4 py-2.5 text-[13.5px] text-ink-2">
          <ShieldCheck className="size-4 shrink-0 text-cta" aria-hidden="true" />
          Your clients&rsquo; information is only ever open to people you give access.
        </p>
      </Shell>
    </section>
  );
}

export type Question = { q: string; a: string };

const LANDING_QUESTIONS: Question[] = [
  {
    q: "Is Spector a law firm?",
    a: "No. Spector is software for lawyers and doesn't give legal advice. You stay responsible for your work, and Spector shows you its sources so you can check them.",
  },
  {
    q: "How does Spector check citations?",
    a: "It looks up each case you cite and compares your quotation and pin cite with the opinion. Anything it can't confirm is marked, and it never shows an unchecked citation as verified.",
  },
  {
    q: "Who can see our clients' information?",
    a: "Only people at your firm who have access. Ethical walls are enforced in the database itself, so a walled colleague gets nothing back anywhere in Spector.",
  },
  {
    q: "What does it cost?",
    a: "The workspace is free for 7 days, then $195 a month. You don't need a card to start. Lawyer and intern profiles are free, and Spector never charges per lead or takes a share of fees.",
  },
  {
    q: "Can I bring my team later?",
    a: "Yes. Start on your own, then invite colleagues and choose who sees each matter.",
  },
];

/** Questions as a stack of cards, one open at a time; the heading and a way to start stay beside them. */
export function FaqSection({
  questions = LANDING_QUESTIONS,
  title = (
    <>
      Questions, <Soft>answered.</Soft>
    </>
  ),
  lead = "The short version: it’s software, not a law firm. It checks its sources, and it asks before anything leaves.",
  prompt = { title: "Still deciding?", body: "Start on your own", href: SITE_LINKS.startFree, action: START_TRIAL },
}: {
  questions?: Question[];
  title?: ReactNode;
  lead?: string;
  prompt?: { title: string; body: string; href: string; action: string };
}) {
  return (
    <section id="faq" aria-labelledby="faq-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <Label>Questions</Label>
          <h2 id="faq-title" className={clsx(H2, "mt-5 max-w-[11ch]")}>
            {title}
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[40ch]")}>{lead}</p>
          <div className="mt-8 max-w-[350px] rounded-[20px] bg-paper p-4 shadow-[0_0_0_1px_rgb(16_34_54/0.03),0_1px_2px_rgb(16_34_54/0.05),0_22px_44px_-26px_rgb(28_52_110/0.4)]">
            <div className="flex items-center gap-3">
              <span className="flex">
                <Face initials="DH" tint="navy" className="ring-2 ring-white" />
                <LawyerPhoto className="-ml-2 size-8 ring-2 ring-white" />
              </span>
              <p className="leading-[1.35]">
                <b className="block text-[14.5px] font-medium text-ink">{prompt.title}</b>
                <span className="text-[13.5px] text-muted">{prompt.body}</span>
              </p>
            </div>
            <Link href={prompt.href} className={siteButton("primary", "mt-4 w-full")}>
              {prompt.action}
            </Link>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          {questions.map(({ q, a }, i) => (
            <details
              key={q}
              name="faq"
              open={i === 0}
              className="site-card group rounded-[18px] transition-shadow open:shadow-[0_0_0_1px_rgb(16_34_54/0.03),0_1px_2px_rgb(16_34_54/0.05),0_24px_44px_-26px_rgb(28_52_110/0.42)]!"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-5 rounded-[18px] py-[17px] pr-4 pl-5 text-[16px] font-medium tracking-[-0.012em] text-ink focus-visible:outline-2 focus-visible:outline-cta [&::-webkit-details-marker]:hidden">
                {q}
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-surface text-ink ring-1 ring-line transition-colors duration-[var(--dur)] ring-inset group-open:bg-[#14284a] group-open:text-white motion-reduce:transition-none"
                >
                  <Plus className="size-3.5 transition-transform duration-[var(--dur)] group-open:rotate-45 motion-reduce:transition-none" />
                </span>
              </summary>
              <p className="max-w-[60ch] pr-14 pb-6 pl-5 text-[15px] leading-[1.65] text-ink-2">{a}</p>
            </details>
          ))}
        </div>
      </Shell>
    </section>
  );
}
