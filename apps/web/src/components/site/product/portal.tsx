import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Face } from "../frame";
import { H2, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import type { PageQuestion } from "./pages";
import { YourName } from "./portal-parts";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, MoreOfSpector, ProductPage, Turn } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Do clients need an account?",
    a: "No. The form is a page on the web, and a letter to sign opens from a link in their email. There’s no password to make and nothing to install. A sign-in is there for the clients you want to give one.",
  },
  {
    q: "Can clients log in to see their matter?",
    a: "Yes, if you’d like them to. You give a client a sign-in from their record, and they find their agreements and the updates you’ve shared, in your name. When you ask for a document they send it there, from a phone if they like. They never see your notes, your drafts or another client.",
  },
  {
    q: "Does it carry our name or Spector’s?",
    a: "Yours. Your logo, name and color are at the top of every page a client opens. You set them once, under Brand.",
  },
  {
    q: "Is sending the form the same as hiring us?",
    a: "No. It creates a lead for you to review. Nobody is a client until a lawyer clears conflicts and the engagement letter is signed.",
  },
  {
    q: "Will it work on an old phone?",
    a: "It works in the phone’s own browser. The pages are short, the text is large, and all of it can be used with a keyboard or a screen reader.",
  },
];

function Hero() {
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white">
      <HeroScene name="portal" />
      <Shell className="hero-high">
        <div className="mx-auto max-w-[900px] text-center text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)]">
          <h1 id="page-title" className={H1}>
            A client portal they&rsquo;ll actually <Turn>use</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mx-auto mt-6 max-w-[36rem]")}>Clients ask for help, book a call and sign their letter in your firm&rsquo;s name. No account, no password, no app.</p>
          <HeroActions center className="mt-8" sample="See what clients sign" sampleHref="/product/agreements" />
        </div>
      </Shell>
    </section>
  );
}

const BOTH: { them: string; you: string }[] = [
  { them: "Sends the form at 9:40 on a Sunday night", you: "A new lead on Monday, with the conflict search done" },
  { them: "Picks Thursday at 2:00", you: "A consultation on your calendar, on Maya’s record" },
  { them: "Reads the letter on the train", you: "You can see it’s been opened" },
  { them: "Signs with a thumb", you: "It’s your turn to sign, and the matter can open" },
  { them: "Saves the signed copy", you: "The same copy, filed on the client’s record" },
];

function TwoSides() {
  return (
    <section aria-labelledby="sides-title" className={SECTION_Y}>
      <Shell>
        <h2 id="sides-title" className={clsx(H2, "max-w-[18ch]")}>
          One tap for Maya. <Soft>One less call for you.</Soft>
        </h2>
        <div className="mt-10 md:mt-14">
          <div className="flex items-center justify-between pb-4 text-[16px] font-medium text-ink sm:grid sm:grid-cols-2 sm:gap-20">
            <p className="flex items-center gap-3 sm:justify-end">
              Maya <Face initials="MC" tint="pale" className="size-9! text-[12px]!" />
            </p>
            <p className="flex items-center gap-3">
              <Face initials="DH" tint="navy" className="size-9! text-[12px]!" /> You
            </p>
          </div>
          <ol>
            {BOTH.map((b) => (
              <li key={b.them} className="relative grid gap-1.5 border-t border-line-strong py-6 sm:grid-cols-2 sm:items-center sm:gap-20 sm:py-7">
                <p className="text-[20px] leading-[1.3] font-medium tracking-[-0.025em] text-ink sm:text-right sm:text-[24px]">{b.them}</p>
                {/* The span from one side to the other. */}
                <svg aria-hidden="true" viewBox="0 0 80 24" className="absolute top-1/2 left-1/2 w-14 -translate-x-1/2 -translate-y-1/2 max-sm:hidden">
                  <path d="M2 20 Q40 -4 78 20" fill="none" stroke="#2457f5" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
                <p className="text-[17px] leading-[1.45] text-cta-ink sm:text-[19px]">{b.you}</p>
              </li>
            ))}
          </ol>
        </div>
        <SampleNote>Maya is fictional. The steps are how it works today.</SampleNote>
      </Shell>
    </section>
  );
}

function Nothing() {
  return (
    <section aria-labelledby="nothing-title" className={SECTION_Y}>
      <Shell>
        <div className="overflow-hidden rounded-[14px] bg-[#0a4fdc] px-6 py-12 text-white sm:px-14 sm:py-20">
          <h2 id="nothing-title" className="text-[44px] leading-[1.02] font-medium tracking-[-0.05em] sm:text-[72px] lg:text-[96px]">
            <span className="block">No account.</span> <span className="block">No password.</span> <span className="block">No app.</span>
          </h2>
          <p className="mt-8 max-w-[52ch] text-[17px] leading-7 text-white">Your clients are at work, on a bus, or up at midnight worrying. A letter they can open from an email gets read. One behind a login waits for Monday.</p>
        </div>
      </Shell>
    </section>
  );
}

function Lead() {
  return (
    <div className="px-6 pt-9 sm:px-10 sm:pt-12">
      <p className="text-[15px] text-ink-2">From your website, Sunday 9:40 PM</p>
      <p className="mt-1 text-[26px] leading-tight font-medium tracking-[-0.035em] text-ink sm:text-[32px]">Maya Chen</p>
      <dl className="mt-7 border-t border-line text-[16px]">
        {[
          ["Needs", "A new custody schedule"],
          ["Other side", "Aaron Chen"],
          ["Conflicts", "Nothing found. Yours to clear"],
          ["Booked", "Thursday, 2:00 PM"],
        ].map(([k, v]) => (
          <div key={k} className="grid grid-cols-[104px_minmax(0,1fr)] border-b border-line py-4">
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function PortalPage() {
  return (
    <ProductPage slug="portal" questions={QUESTIONS} hero={<Hero />}>
      <YourName />
      <Nothing />
      <TwoSides />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>send the link.</Soft>
          </>
        }
        lead="What clients can do today, and what’s still to come."
        prompt={{ title: "Have a website?", body: "Add your form to it", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="portal" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Somebody needs a lawyer <Soft>tonight.</Soft>
          </>
        }
        lead="Give them a way to reach you before Monday, and wake up to a lead you can act on."
        note={`${TRIAL_NOTE} The person shown is fictional.`}
        picture={<Lead />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
