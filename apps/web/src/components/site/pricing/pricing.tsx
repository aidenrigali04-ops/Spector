import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteUrl } from "@/lib/site-url";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { OFFER, PRICE, SITE_LINKS, START_TRIAL, TRIAL_DAYS, TRIAL_NOTE } from "../links";
import { ScenePicture } from "../product/scene";
import { LawyerPhoto } from "../profile-page";
import { FaqSection, type Question } from "../sections";
import { breadcrumbs, faqPage, jsonLd, SITE_PAGES } from "../site-pages";
import { TalkToUs } from "../talk-to-us";
import { Everything } from "./everything";
import { PriceHero } from "./hero";
import { PaidFor } from "./paid-for";

const QUESTIONS: Question[] = [
  {
    q: `What happens after ${TRIAL_DAYS} days?`,
    a: `Spector asks if you’d like to keep going at $${PRICE} a month. We don’t take a card at the start, so nothing can be charged before you say yes.`,
  },
  {
    q: "Is there anything I only get on a bigger plan?",
    a: "No. Every part of Spector is in the one price. Firms talk to us because they need more seats and help moving in, not to unlock a feature.",
  },
  {
    q: "What do my clients pay?",
    a: "Nothing. They fill in your intake form, book a time, and read and sign their letter without an account. Searching the lawyer directory and asking for a consultation is free too.",
  },
  {
    q: "Do you take a share of what I earn?",
    a: "Never. Spector doesn’t charge per lead and doesn’t take a cut of your fees. Your public profile is free, whether or not you use the workspace.",
  },
  {
    q: "Can I take my work with me?",
    a: "Yes. Documents download as Word or PDF files, invoices as PDFs, and your calendar as a calendar file.",
  },
];

function Data() {
  const { path, description } = SITE_PAGES.pricing;
  return jsonLd([
    {
      "@type": "Product",
      name: "Spector",
      description,
      brand: { "@type": "Brand", name: "Spector" },
      url: new URL(path, siteUrl()).toString(),
      image: new URL("/site/og/pricing.jpg", siteUrl()).toString(),
      offers: [
        { ...OFFER, name: "Workspace", url: new URL(SITE_LINKS.startFree, siteUrl()).toString() },
        { "@type": "Offer", name: "Lawyer profile", price: "0", priceCurrency: "USD", url: new URL(SITE_LINKS.claim, siteUrl()).toString() },
      ],
    },
    breadcrumbs(["Pricing", path]),
    faqPage(QUESTIONS),
  ]);
}

/** Two smaller ways in, each with its own picture: only a profile, or a whole firm. */
function OtherWays() {
  return (
    <section aria-labelledby="ways-title" className={SECTION_Y}>
      <Shell>
        <h2 id="ways-title" className={H2}>
          Less than that, <Soft>or a lot more.</Soft>
        </h2>
        <div className="mt-9 grid gap-x-6 gap-y-12 md:mt-12 md:grid-cols-2">
          <Way
            title="Only want to be found?"
            body="A public profile is free for every lawyer. Clients read about your work and ask for a consultation."
            picture={
              <span className="site-well grid size-full place-items-center">
                <span className="site-float flex w-[78%] max-w-[380px] items-center gap-4 rounded-[18px] bg-paper p-5">
                  <LawyerPhoto className="size-16 sm:size-[72px]" />
                  <span className="min-w-0">
                    <b className="block text-[19px] leading-6 font-medium tracking-[-0.025em] text-ink">Elena Park</b>
                    <span className="block text-[14.5px] text-ink-2">Family lawyer, Brooklyn</span>
                    <span className="mt-1 block text-[13.5px] font-medium text-cta-ink">Taking new clients</span>
                  </span>
                </span>
              </span>
            }
            action={
              <Link href={SITE_LINKS.claimSignUp} className={siteButton("secondary")}>
                Create free profile
              </Link>
            }
          />
          <Way
            title="More than one lawyer?"
            body="Tell us how many people you are. We’ll agree a price for the firm and help bring your clients and matters in."
            picture={<ScenePicture name="small-firms" sizes="(max-width: 767px) 92vw, 580px" className="size-full object-cover object-[50%_100%]" />}
            action={<TalkToUs plan="Firm" featured={false} className="w-auto!" />}
          />
        </div>
      </Shell>
    </section>
  );
}

function Way({ title, body, picture, action }: { title: string; body: string; picture: ReactNode; action: ReactNode }) {
  return (
    <div>
      <div className="aspect-[16/9] overflow-hidden rounded-[18px] bg-[#e9effd]">{picture}</div>
      <h3 className="mt-6 text-[24px] leading-[1.2] font-medium tracking-[-0.03em] text-ink md:text-[28px]">{title}</h3>
      <p className={clsx(LEDE, "mt-2 mb-5 max-w-[46ch]")}>{body}</p>
      {action}
    </div>
  );
}

/** What a trial can hold, a day at a time. Every line is something the product does today. */
const WEEK = [
  ["Day 1", "Bring your client list in from a spreadsheet"],
  ["Day 2", "Check the brief you’re about to file"],
  ["Day 3", "Send an engagement letter to sign"],
  ["Day 4", "Put this month’s deadlines in"],
  ["Day 5", "Turn the week’s hours into an invoice"],
  ["Days 6 and 7", "Nothing due"],
] as const;

export function PricingPage() {
  return (
    <HeroPage data={Data()} hero={<PriceHero />}>
      <PaidFor />
      <Everything />
      <OtherWays />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before <Soft>you pay.</Soft>
          </>
        }
        lead="What’s in the price, what isn’t, and when it starts."
        prompt={{ title: "Rather see it first?", body: "Open a sample firm, no account", href: SITE_LINKS.demo, action: "Try the sample firm" }}
      />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Your first week <Soft>is on us.</Soft>
          </>
        }
        lead="Bring one real matter. By Friday you’ll know whether Spector belongs in your practice."
        note={TRIAL_NOTE}
        picture={
          <ol className="px-6 pt-7 sm:px-9 sm:pt-9">
            {WEEK.map(([day, what], i) => (
              <li key={day} className="grid grid-cols-[96px_minmax(0,1fr)] gap-4 border-b border-line py-[15px] text-[15.5px] leading-[1.4] sm:grid-cols-[116px_minmax(0,1fr)]">
                <span className="text-muted">{day}</span>
                <span className={i === WEEK.length - 1 ? "text-ink-2" : "text-ink"}>{what}</span>
              </li>
            ))}
          </ol>
        }
      >
        <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </HeroPage>
  );
}
