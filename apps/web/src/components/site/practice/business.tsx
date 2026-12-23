import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { HERO_LEDE, MoreOfSpector, ProductPage } from "../product/shell";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { TEMPLATES } from "../templates/catalog";
import { Certificate } from "./certificate";
import { Compare } from "./compare";
import { RedlineHero } from "./redline-hero";
import { Tide } from "./tide";
import "./business.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "What happens to tracked changes in a Word file?",
    a: "Spector opens the file as it was before them and tells you it left them out, so accept them in Word first. After that, two versions compare word for word, tracked or not.",
  },
  {
    q: "Can the other side see my suggestions?",
    a: "Only if you show them. Suggestions stay in Docs for you and your colleagues, and a Word or PDF copy goes out without the ones you haven’t accepted.",
  },
  {
    q: "Does it know what’s usual in the market?",
    a: "No. It reads the contracts you keep in it and tells you what your own client has signed. What other companies accept is your judgment.",
  },
  {
    q: "Does Spector keep the cap table?",
    a: "No. The certificate on this page is for explaining what a paper does. Keep the cap table where you keep it now, and the signed papers behind it in the company’s matter.",
  },
  {
    q: "Can everyone sign in Spector?",
    a: "Yes, each from their own link, on a phone or a computer, in the order you choose. The signed copy is filed under the client and the matter with its certificate.",
  },
];

const PAPERS = TEMPLATES.filter((t) => t.shelf.slug === "start-ups").length;

function Hero() {
  return (
    <section aria-labelledby="page-title" className="bus-hero">
      <Clouds name="pricing" className="bus-sky" />
      <RedlineHero>
        <p className={clsx(HERO_LEDE, "max-w-[31rem]")}>Redline the contract, see what your client agreed to last time, and keep the company’s papers in one place.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={SITE_LINKS.startFree} className={siteButton("white")}>
            {START_TRIAL}
          </Link>
          <Link href="/try/matters/seriesa" className={siteButton("glass")}>
            Open a sample deal
          </Link>
        </div>
      </RedlineHero>
    </section>
  );
}

function TheVersions() {
  return (
    <section aria-labelledby="compare-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="compare-title" className={clsx(H2, "max-w-[14ch]")}>
            One letter came out. <Soft>Nobody mentioned it.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Put what you sent beside what came back. Every change shows, marked or not, and the ones that could cost your client the most come first.</p>
        </div>
        <Compare />
        <div className="flex flex-col lg:flex-row lg:items-baseline lg:justify-between lg:gap-10">
          <SampleNote>It’s worked out in your browser, and nothing you paste is sent to us. The clause and the note on it are made up.</SampleNote>
          <p className="mt-4 text-[15px] leading-6">
            <Link href="/product/docs" className="font-medium text-cta-ink underline decoration-cta-ink/35 underline-offset-4 hover:decoration-current">
              Docs keeps every version and compares any two
            </Link>
          </p>
        </div>
      </Shell>
    </section>
  );
}

function HighWater() {
  return (
    <section aria-labelledby="tide-title" className={SECTION_Y}>
      <Shell>
        <h2 id="tide-title" className={H2}>
          Every contract leaves a mark. <br className="max-md:hidden" />
          <Soft>Know the highest one.</Soft>
        </h2>
        <p className={clsx(LEDE, "mt-5 max-w-[62ch]")}>Keep what a client has signed in one matter and ask how far they’ve gone before. The answer names the contract, and you can open it and read the words yourself.</p>
        <Tide />
        <SampleNote>Tidewater Robotics, its customers and their contracts are made up.</SampleNote>
      </Shell>
    </section>
  );
}

function WhoOwnsIt() {
  return (
    <section aria-labelledby="own-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="own-title" className={clsx(H2, "max-w-[15ch]")}>
            Every new paper <Soft>cuts the company again.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Walk your founders through it before they sign. Change the money or the cap and see what each of them has left.</p>
        </div>
        <Certificate />
        <div className="flex flex-col lg:flex-row lg:items-baseline lg:justify-between lg:gap-10">
          <SampleNote>It leaves out discounts, convertible notes and a plan made larger in the round. Tidewater Robotics and its owners are made up.</SampleNote>
          <p className="mt-4 text-[15px] leading-6">
            <Link href="/legal-templates/start-ups" className="font-medium text-cta-ink underline decoration-cta-ink/35 underline-offset-4 hover:decoration-current">
              See all {PAPERS} free papers for a start-up
            </Link>
          </p>
        </div>
      </Shell>
    </section>
  );
}

function SignaturePage() {
  return (
    <div className="bus-signed">
      <p>The parties have signed this agreement on January 29, 2027.</p>
      <div>
        <p>
          Tidewater Robotics, Inc.
          <b className="font-signature">Kai Lindqvist</b>
          Kai Lindqvist, Chief Executive Officer
        </p>
        <p>
          Fathom Ventures II, L.P.
          <b className="font-signature-casual">R. Adeyemi</b>
          Ruth Adeyemi, Managing Partner
        </p>
      </div>
      <p>Signature page to the stock purchase agreement</p>
    </div>
  );
}

export function BusinessPage() {
  return (
    <ProductPage slug="business-law" questions={QUESTIONS} hero={<Hero />}>
      <TheVersions />
      <HighWater />
      <WhoOwnsIt />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>bring a deal in</Soft>
          </>
        }
        lead="What it does with a redline, a signature and a cap table, and what stays your call."
      />
      <MoreOfSpector current="business-law" />
      <ClosingCard
        titleId="closing-title"
        title={
          <>
            Start with the contract <Soft>that’s due back tonight.</Soft>
          </>
        }
        lead="Open the draft, redline it, and see what changed since the last one they sent."
        note={TRIAL_NOTE}
        picture={<SignaturePage />}
      >
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
            {START_TRIAL}
          </Link>
          <Link href="/try/matters/seriesa" className={siteButton("secondary")}>
            Open a sample deal
          </Link>
        </div>
      </ClosingCard>
    </ProductPage>
  );
}
