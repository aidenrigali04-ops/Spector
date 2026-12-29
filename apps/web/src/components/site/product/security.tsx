import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import type { PageQuestion } from "./pages";
import { HeroScene } from "./scene";
import { Ledger, TheWall } from "./security-parts";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Where does my text go when I use the AI?",
    a: "To answer a question or check a brief, Spector sends the passages it needs to AI model providers. To look up a citation, it sends the citation and case name to a public case-law database. Settings tells you what’s kept and for how long.",
  },
  {
    q: "Can Spector send something on its own?",
    a: "No. A letter, filing or agreement waits until a person at your firm approves it. If a recipient, an attachment or a cited fact changes after that, the approval is undone.",
  },
  {
    q: "Can Spector’s AI see past an ethical wall?",
    a: "No. It reads as the person asking. If you can’t open a matter, your chat can’t either, and it won’t mention that the matter exists.",
  },
  {
    q: "Who can change who sees what?",
    a: "People with permission to manage the matter, and owners and admins for roles. Changes to walls and roles go on the record.",
  },
  {
    q: "Can I take my data with me?",
    a: "Yes. Clients and matters export to a spreadsheet, documents to Word or PDF, and calendars to a standard calendar file.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="security" />
      <Shell className="hero-room hero-early">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={clsx(H1, "max-w-[11ch]")}>
            Law firm security you can lean <Turn>on</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[28rem]")}>Ethical walls that hold everywhere. Approval before anything leaves. A record of who did what, the AI included.</p>
          <HeroActions className="mt-8" sample="Read what’s not ready" sampleHref="#not-yet" />
        </div>
      </Shell>
    </section>
  );
}

function Held() {
  return (
    <section aria-labelledby="held-title" className={SECTION_Y}>
      <Shell className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <div>
          <h2 id="held-title" className={H2}>
            It writes. <Soft>You send.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[44ch]")}>Whatever Spector drafts stops at your desk. You approve this letter, to this person, with these attachments. Change any of them and the approval is gone.</p>
        </div>
        <article aria-label="A letter waiting for approval" className="paper overflow-hidden">
          <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-[#14284a] px-6 py-4 text-[15px] text-white sm:px-10">
            <b className="font-medium">Waiting for Dana</b> Drafted by Spector, 9:41 AM
          </p>
          <div className="px-6 py-9 sm:px-10 sm:py-11">
            <p className="text-[15px] leading-7 text-ink-2">
              To <span className="text-ink">Jordan Ellis</span>
              <br />
              With <span className="text-ink">Engagement letter, 3 pages</span>
            </p>
            <p className="mt-6 font-serif text-[18px] leading-[1.7] text-ink">Dear Jordan, thank you for coming in on Tuesday. Attached is the letter that sets out what we&rsquo;ll do and what it will cost. Please read it before you sign, and call me with any questions.</p>
          </div>
        </article>
      </Shell>
    </section>
  );
}

const NOW = ["Ethical walls, in the database", "Approval before anything is sent", "A code by email after your password", "Roles for owners, admins, attorneys, paralegals and billing", "A record nobody can edit", "Limits on how long messages are kept, and legal holds", "Export of your clients, documents and calendars"];
const LATER = ["A SOC 2 report", "Single sign-on", "Sign-in with an authenticator app or passkey", "Rules for how long to keep anything but messages"];

function Honest() {
  return (
    <section id="not-yet" aria-labelledby="honest-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell>
        <h2 id="honest-title" className={clsx(H2, "max-w-[18ch]")}>
          What we have, <Soft>and what we don&rsquo;t yet.</Soft>
        </h2>
        <p className={clsx(LEDE, "mt-5 max-w-[56ch]")}>You have to answer for the tools you use, so here&rsquo;s the whole list. If your firm needs something on the right, wait for it, and tell us it matters to you.</p>
        <div className="mt-10 grid gap-x-16 gap-y-10 md:mt-12 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div>
            <h3 className="border-b-2 border-cta pb-3 text-[17px] font-medium text-cta-ink">Today</h3>
            <ul>
              {NOW.map((x) => (
                <li key={x} className="border-b border-line-strong py-4 text-[19px] leading-[1.35] tracking-[-0.02em] text-ink">
                  {x}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="border-b-2 border-[#7b879a] pb-3 text-[17px] font-medium text-ink-2">Not yet</h3>
            <ul>
              {LATER.map((x) => (
                <li key={x} className="border-b border-line-strong py-4 text-[19px] leading-[1.35] tracking-[-0.02em] text-ink-2">
                  {x}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Shell>
    </section>
  );
}

function WhoCan() {
  const rows: [string, string, string][] = [
    ["Dana Hale", "Runs the case", "text-ink"],
    ["Priya Shah", "Can edit", "text-ink"],
    ["Lee Moran", "Can view", "text-ink"],
    ["Theo Brandt", "Walled off", "text-danger"],
  ];
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">Ellis lease dispute</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Who can see this?</p>
      <ul className="mt-7 border-t border-line">
        {rows.map(([n, a, tone]) => (
          <li key={n} className="flex items-baseline justify-between gap-4 border-b border-line py-[18px] text-[17px]">
            <span className="font-medium tracking-[-0.015em] text-ink">{n}</span>
            <span className={clsx("text-[15.5px]", tone)}>{a}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SecurityPage() {
  return (
    <ProductPage slug="security" questions={QUESTIONS} hero={<Hero />}>
      <TheWall />
      <Held />
      <Ledger />
      <Honest />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>trust us with it.</Soft>
          </>
        }
        lead="Where text goes, who can see it, and how to leave."
        prompt={{ title: "Want to see it hold?", body: "Wall someone off", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="security" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Who can see <Soft>your matters now?</Soft>
          </>
        }
        lead="If that takes more than a minute to answer, set one up here and check again."
        note={`${TRIAL_NOTE} The firm shown is a sample.`}
        picture={<WhoCan />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
