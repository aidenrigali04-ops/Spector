import { clsx } from "clsx";
import { BadgeCheck, CircleCheck, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLogo, SpectorMark } from "@/components/brand/logos";
import { visitsWords } from "@/components/profile/share/visits";
import { siteButton } from "./buttons";
import { Bar, BrowserFrame, FRAME, FRAME_SHADOW, Tag } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";
import { SITE_LINKS } from "./links";
import { LAWYER_PROFILE, LawyerPhoto, ProfilePage, SAMPLE_LAWYER, type SampleProfile } from "./profile-page";
import { HeroSky } from "./sky";
import "./site.css";

/*
 * /claim: the pitch to lawyers. The hero puts the words on the left and the profile on the right. Then the four places
 * a profile works, one picture each: a search results page, an AI assistant's answer, the request in Clients, and a
 * firm looking through the directory. Elena Park, her clients and the firms are fictional.
 */

const FLOAT_SHADOW = "shadow-[0_1px_2px_rgb(10_20_50/0.06),0_22px_48px_-20px_rgb(20_44_120/0.42)]";

/** The sky, the words and the page being claimed. Both claim pages open with it. */
export function ProfileHero({ word, lead, aside, path, person, card, note, signUp }: {
  /** Whose profile: "Claim your free lawyer profile". */
  word: string;
  lead: string;
  aside: ReactNode;
  path: string;
  person: SampleProfile;
  /** What arrives because of the page, over the picture's lower corner. */
  card: ReactNode;
  note: string;
  signUp: string;
}) {
  return (
    <section className="relative isolate overflow-hidden bg-white pb-16 md:pb-24" aria-labelledby="claim-title">
      <HeroSky scrim />
      <Shell className="grid grid-cols-1 gap-12 pt-32 md:pt-40 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-14">
        <div className="text-white [text-shadow:0_1px_16px_rgb(8_36_140/0.28)] lg:pt-6">
          <h1 id="claim-title" className="max-w-[11ch] text-[44px] leading-[1.02] font-semibold tracking-[-0.04em] sm:text-[60px] lg:text-[66px]">
            Claim your free {word} <em className="font-serif font-normal tracking-[-0.02em]">profile</em>
          </h1>
          <p className="mt-6 max-w-[30rem] text-pretty text-[17px] leading-7 text-white/90 md:text-[19px] md:leading-8">{lead}</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link href={signUp} className={siteButton("white")}>
              {word === "intern" ? "Create intern profile" : "Create free profile"}
            </Link>
            <a href="#how" className={siteButton("glass")}>
              How it works
            </a>
          </div>
          <p className="mt-5 max-w-[34ch] text-[14px] text-white/85">
            {aside}
          </p>
        </div>

        <div className="relative pb-24 lg:-mr-10 lg:pb-16">
          <BrowserFrame path={path}>
            <ProfilePage person={person} compact />
          </BrowserFrame>
          <div className={clsx("absolute bottom-0 left-4 w-[300px] rounded-xl border border-line bg-paper p-4 sm:-left-3 lg:-left-8", FLOAT_SHADOW)}>{card}</div>
        </div>
      </Shell>
      <Shell>
        <SampleNote className="lg:text-right">{note}</SampleNote>
      </Shell>
    </section>
  );
}

export const HERO_LINK = "font-medium text-white underline decoration-white/50 underline-offset-4 hover:decoration-white";

/** A person hasn't seen this yet. */
export const NewTag = () => <span className="rounded-md bg-cta-soft px-1.5 py-0.5 text-[11px] font-medium text-cta-ink">New</span>;

export function ClaimHero() {
  return (
    <ProfileHero
      word="lawyer"
      lead="A page about your practice, built to be found on Google and read by AI assistants. Consultation requests go straight to your Spector workspace."
      aside={
        <>
          Already use Spector?{" "}
          <Link href={SITE_LINKS.signIn} className={HERO_LINK}>
            Sign in
          </Link>{" "}
          and turn it on in Settings.
        </>
      }
      path="Spector / Lawyers / Elena Park"
      person={LAWYER_PROFILE}
      card={
        <>
          <p className="flex items-center justify-between gap-2 text-[12px] text-muted">
            <span className="flex items-center gap-1.5">
              <ProductLogo product="clients" size={14} /> In your workspace
            </span>
            <NewTag />
          </p>
          <p className="mt-2 text-[14px] font-semibold text-ink">Consultation request from Maya Chen</p>
          <p className="mt-0.5 text-[12.5px] text-ink-2">Changing a custody schedule after a move</p>
          <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-ok">
            <CircleCheck className="size-3.5 text-ok-mark" aria-hidden="true" />
            No conflicts found
          </p>
        </>
      }
      note="A sample profile. Elena Park and her firm are fictional."
      signUp={SITE_LINKS.claimSignUp}
    />
  );
}

/* ---------- The four pictures ---------- */

const Skeleton = ({ widths }: { widths: string[] }) => (
  <div aria-hidden="true" className="flex flex-col gap-2 px-1 py-3 opacity-70">
    <span className="h-2 w-28 rounded-full bg-[#e6e9ef]" />
    <span className="h-3 w-3/5 rounded-full bg-[#dde2ea]" />
    {widths.map((w) => (
      <span key={w} className="h-2 rounded-full bg-[#eceff4]" style={{ width: w }} />
    ))}
  </div>
);

/** A search results page with the profile at the top, and the structured data behind it. */
function SearchPicture() {
  const data: [string, string][] = [
    ["Type", "Attorney"],
    ["Name", SAMPLE_LAWYER.name],
    ["Practice", "Family law"],
    ["Area served", "Brooklyn, NY"],
    ["Languages", SAMPLE_LAWYER.languages],
    ["Admitted", "New York, New Jersey"],
  ];
  return (
    <div className="relative pb-24 sm:pr-24 sm:pb-16">
      <div className={clsx(FRAME, FRAME_SHADOW)}>
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-line-strong px-4 text-[14px] text-ink shadow-[0_1px_2px_rgb(10_20_50/0.05)]">
            <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
            <span className="truncate">family lawyer brooklyn korean</span>
            <X className="ml-auto size-4 shrink-0 text-muted" aria-hidden="true" />
          </span>
        </div>
        <div className="px-5 pt-4 pb-3 sm:px-6">
          <div className="-mx-2 rounded-xl bg-cta-soft/45 p-3 ring-1 ring-cta-line">
            <p className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-full bg-paper ring-1 ring-line">
                <SpectorMark size={16} />
              </span>
              <span className="leading-tight">
                <span className="block text-[13px] text-ink">Spector</span>
                <span className="block text-[12px] text-muted">Spector &rsaquo; Lawyers &rsaquo; Elena Park</span>
              </span>
            </p>
            <p className="mt-2 text-[18px] leading-snug text-cta-ink">Elena Park, Family Law Attorney in Brooklyn, NY</p>
            <p className="mt-1 text-[13.5px] leading-[1.5] text-ink-2">
              Family law attorney at Park Family Law. Divorce, child custody, prenuptial agreements and mediation. Speaks English and
              Korean.
            </p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
              <span className="flex items-center gap-1 font-medium text-cta-ink">
                <BadgeCheck className="size-3.5" aria-hidden="true" /> Bar admission verified
              </span>
              <span className="text-ink-2">Free first consultation</span>
            </p>
          </div>
          <Skeleton widths={["92%", "70%"]} />
          <Skeleton widths={["84%"]} />
        </div>
      </div>
      <div className={clsx("absolute right-0 bottom-0 w-[248px] rounded-xl border border-line bg-paper p-4", FLOAT_SHADOW)}>
        <p className="text-[12px] text-muted">
          What search engines read
        </p>
        <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
          {data.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="truncate font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** An AI assistant answering with the profile, and citing it. */
function AnswerPicture() {
  return (
    <div className={clsx(FRAME, FRAME_SHADOW, "flex flex-col text-[14px] leading-[1.55]")}>
      <Bar>
        <span className="grid size-6 place-items-center rounded-md bg-ink/[0.06]">
          <Sparkles className="size-3.5 text-ink-2" aria-hidden="true" />
        </span>
        AI assistant
      </Bar>
      <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
        <p className="ml-auto max-w-[80%] rounded-2xl bg-surface px-4 py-2.5 text-ink">
          I need a family lawyer in Brooklyn who speaks Korean. Who should I talk to?
        </p>
        <div className="flex gap-3">
          <span aria-hidden="true" className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-ink/[0.06]">
            <Sparkles className="size-3.5 text-ink-2" />
          </span>
          <div className="min-w-0 text-ink">
            <p>
              <b className="font-semibold">Elena Park</b> at Park Family Law is a family law attorney in Brooklyn. She handles divorce,
              child custody and prenuptial agreements, and she speaks English and Korean.
              <sup className="ml-0.5 rounded bg-cta-soft px-1 text-[10.5px] font-semibold text-cta-ink">1</sup>
            </p>
            <p className="mt-2.5">
              Her New York bar admission is verified on her profile, and she offers a free first consultation.
              <sup className="ml-0.5 rounded bg-cta-soft px-1 text-[10.5px] font-semibold text-cta-ink">1</sup>
            </p>
            <p className="mt-4 text-[12px] text-muted">Sources</p>
            <p className="mt-1.5 flex w-fit max-w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-[13px]">
              <span className="text-[11px] font-semibold text-cta-ink">1</span>
              <SpectorMark size={14} />
              <span className="truncate text-ink">Elena Park, Family law attorney in Brooklyn</span>
              <span className="shrink-0 text-muted max-sm:hidden">Spector</span>
            </p>
          </div>
        </div>
      </div>
      <div className="m-3 mt-1 flex h-11 items-center rounded-full border border-line px-4 text-muted">Ask anything</div>
    </div>
  );
}

const SAMPLE_VISITS = [1, 0, 2, 1, 0, 0, 3, 2, 1, 1, 0, 0, 2, 4, 1, 2, 1, 0, 0, 3, 2, 2, 1, 5, 1, 0, 2, 3, 2, 3];

/** What the Share tab says about a page, and the request in Clients that came of it. */
function ClientsPicture() {
  const words = visitsWords({
    opened: SAMPLE_VISITS.reduce((a, b) => a + b, 0),
    from: { card: 14, signature: 12, website: 0, other: 19 },
    saved: 0,
    asked: 0,
    days: [],
  });
  return (
    <div className="flex flex-col gap-4 text-[13.5px]">
      <div className={clsx(FRAME, FRAME_SHADOW, "flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:gap-10")}>
        <div className="min-w-0 sm:flex-1">
          <p className="text-[15px] font-semibold text-ink">{words.lead}</p>
          <p className="mt-1 text-ink-2">{words.rest}</p>
        </div>
        <div aria-hidden="true" className="flex h-14 items-end gap-[2px] border-b border-line-strong sm:w-[42%]">
          {SAMPLE_VISITS.map((n, i) => (
            <span key={i} className="flex-1 rounded-t-[2px] bg-cta" style={{ height: `${n * 20}%` }} />
          ))}
        </div>
      </div>
      <div className={clsx(FRAME, FRAME_SHADOW)}>
        <Bar>
          <ProductLogo product="clients" size={16} /> Clients
          <Tag className="ml-auto bg-cta-soft text-cta-ink">1 new request</Tag>
        </Bar>
        <ul className="p-2">
          <li className="flex gap-3 rounded-xl bg-[#fafbfc] px-3 py-3.5 ring-1 ring-line">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#dbe5ff] text-[12px] font-semibold text-cta-ink">
              MC
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <b className="font-semibold text-ink">Maya Chen</b>
                <span className="shrink-0 text-[12.5px] text-muted">Today, 9:14 AM</span>
              </p>
              <p className="text-ink-2">Changing a custody schedule after a move</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-ok">
                <CircleCheck className="size-3.5 text-ok-mark" aria-hidden="true" /> No conflicts found
              </p>
              <p aria-hidden="true" className="mt-3 flex gap-2">
                <span className="grid h-8 place-items-center rounded-md bg-cta px-3.5 text-[13px] font-medium text-cta-fg">Reply</span>
                <span className="grid h-8 place-items-center rounded-md border border-line-strong bg-paper px-3.5 text-[13px] font-medium text-ink">Book a call</span>
              </p>
            </div>
          </li>
          <li className="flex gap-3 px-3 py-3">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-[12px] font-semibold text-ink-2">
              DO
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <b className="font-semibold text-ink">Daniel Osei</b>
                <span className="shrink-0 text-[12.5px] text-muted">Yesterday</span>
              </p>
              <p className="truncate text-ink-2">A prenuptial agreement before a June wedding</p>
              <p className="mt-1 text-[12.5px] font-medium text-ink-2">Replied</p>
            </div>
          </li>
        </ul>
      </div>
    </div>
  );
}

/** A firm looking through the directory, and the request it sends. */
function FirmsPicture() {
  const people = [
    { i: "EP", name: "Elena Park", firm: "Park Family Law", areas: "Divorce, child custody, mediation", you: true },
    { i: "HL", name: "Hana Lee", firm: "Lee & Moran LLP", areas: "Divorce, adoption" },
    { i: "DC", name: "Daniel Cho", firm: "Cho Family Law", areas: "Custody, prenuptial agreements" },
  ];
  return (
    <div className="relative pb-28 sm:pb-24">
      <BrowserFrame path="Spector / Lawyers">
        <div className="px-4 pt-4 pb-3 text-[13.5px] sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-9 min-w-[180px] flex-1 items-center gap-2 rounded-md border border-line-strong px-3 text-ink">
              <Search className="size-3.5 text-muted" aria-hidden="true" /> Family law
            </span>
            {["Brooklyn, NY", "Korean", "Verified"].map((f) => (
              <span key={f} className="flex h-9 items-center gap-1.5 rounded-md bg-cta-soft px-3 text-[13px] font-medium text-cta-ink">
                {f === "Verified" ? <BadgeCheck className="size-3.5" aria-hidden="true" /> : null}
                {f}
              </span>
            ))}
          </div>
          <p className="mt-3.5 text-[12.5px] text-muted">3 lawyers</p>
          <ul className="mt-1.5">
            {people.map((p) => (
              <li
                key={p.name}
                className={clsx("flex items-center gap-3 rounded-xl px-3 py-3", p.you ? "bg-cta-soft/45 ring-1 ring-cta-line" : "border-t border-line first:border-t-0")}
              >
                {p.you ? (
                  <LawyerPhoto className="size-10" />
                ) : (
                  <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-[12.5px] font-semibold text-ink-2">
                    {p.i}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 font-semibold text-ink">
                    {p.name} <BadgeCheck className="size-3.5 text-cta" aria-label="Bar admission verified" />
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {p.firm}. {p.areas}
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0 rounded-md border border-line-strong bg-paper px-3 py-1.5 text-[12.5px] font-medium text-ink max-sm:hidden">
                  View profile
                </span>
              </li>
            ))}
          </ul>
        </div>
      </BrowserFrame>
      <div className={clsx("absolute right-4 bottom-0 w-[316px] max-w-[calc(100%-32px)] rounded-xl border border-line bg-paper p-4 sm:right-8", FLOAT_SHADOW)}>
        <p className="flex items-center justify-between gap-2 text-[12px] text-muted">
          Consultation request <NewTag />
        </p>
        <p className="mt-1.5 text-[14px] font-semibold text-ink">Priya Shah, Hale &amp; Ortiz LLP</p>
        <p className="mt-1 text-[13px] leading-[1.5] text-ink-2">
          A client of ours needs a custody lawyer in Brooklyn who speaks Korean. Could we refer her to you?
        </p>
      </div>
    </div>
  );
}

/* ---------- The section ---------- */

export function Outcome({ id, title, children, picture, note }: { id: string; title: string; children: ReactNode; picture: ReactNode; note: string }) {
  return (
    <div id={id} className="site-card grid scroll-mt-24 grid-cols-1 rounded-[24px] p-[9px] lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <div className="flex flex-col justify-center px-4 py-8 sm:px-8 lg:pr-10">
        <h3 className="max-w-[16ch] text-balance text-[28px] leading-[1.08] font-medium tracking-[-0.04em] text-ink md:text-[34px]">{title}</h3>
        <div className="mt-4 flex max-w-[42ch] flex-col gap-4 text-[16px] leading-[1.65] text-ink-2">{children}</div>
        <SampleNote className="mt-6!">{note}</SampleNote>
      </div>
      <div className="site-well flex min-w-0 flex-col justify-center rounded-[16px] p-4 sm:p-8 lg:p-10">{picture}</div>
    </div>
  );
}

const Facts = ({ items }: { items: string[] }) => (
  <ul className="flex flex-col gap-2 text-[15px] text-ink">
    {items.map((f) => (
      <li key={f} className="flex items-center gap-2.5">
        <CircleCheck className="size-4 shrink-0 text-cta" aria-hidden="true" />
        {f}
      </li>
    ))}
  </ul>
);

export function ClaimOutcomes() {
  return (
    <section id="found" aria-labelledby="found-title" className={clsx("scroll-mt-20", SECTION_Y, "pt-10!")}>
      <Shell>
        <SectionHead
          id="found-title"
          label="Your profile"
          title={
            <>
              Be found <Soft>by the people looking for you.</Soft>
            </>
          }
        >
          One page about your practice, built to show up where clients and firms search, and to turn a visit into a consultation.
        </SectionHead>

        <div className="mt-10 flex flex-col gap-4 md:mt-12">
          <Outcome
            id="search"
            title="Show up when clients search."
            picture={<SearchPicture />}
            note="A sample search. Elena Park is fictional."
          >
            <p>
              Your profile is a fast public page with your name, practice areas, city, languages and bar admission marked up in the
              structured data Google reads. It&rsquo;s listed in Spector&rsquo;s sitemap, and links to it show a clean preview.
            </p>
            <Facts items={["Structured data search engines read", "A fast page on a clean address", "A share image for every link"]} />
          </Outcome>

          <Outcome
            id="ai"
            title="Be the answer when clients ask AI."
            picture={<AnswerPicture />}
            note="A sample answer. Assistants decide what they show; your profile gives them clear facts to work from."
          >
            <p>
              Clients ask AI assistants for a lawyer too. Assistants answer from pages they can read, so your profile states the
              facts plainly: what you practice, where, in which languages, and where you&rsquo;re admitted.
            </p>
            <p>A verified bar admission and a page that links back to you make it an easy source to quote.</p>
          </Outcome>

          <Outcome
            id="requests"
            title="Turn a visit into a new client."
            picture={<ClientsPicture />}
            note="A sample workspace. The clients and the numbers are fictional."
          >
            <p>
              Clients request a consultation from your page, without making an account. The request arrives in Clients with a
              conflict check already run, and you reply or book a call from there.
            </p>
            <p>
              Your business card and email signature come with your page and lead back to it, and you see how often each one is
              used.
            </p>
          </Outcome>

          <Outcome
            id="firms"
            title="Get noticed by firms, not just clients."
            picture={<FirmsPicture />}
            note="A sample directory search. The lawyers and the firm are fictional."
          >
            <p>
              Firms look for lawyers too, for referrals, co-counsel and their next hire. Only bar-verified lawyers are listed, so your
              page tells them who you are and where you&rsquo;re admitted at a glance.
            </p>
            <p>When a firm wants to talk, its request reaches you the same way a client&rsquo;s does.</p>
          </Outcome>
        </div>
      </Shell>
    </section>
  );
}

const STEPS = [
  ["Sign up with your email", "Free, with a code sent to your inbox. No card."],
  ["Describe your practice", "Your firm, practice areas and where you work, with work you’re proud of."],
  ["Add your bar number", "We check it against the state bar's records before you're listed."],
  ["Press Publish", "You get a link, a business card and an email signature to share. Take the page down any time."],
] as const;

export function HowToClaim() {
  return (
    <ClaimSteps
      steps={STEPS}
      signUp={SITE_LINKS.claimSignUp}
      note={
        <>
          Until your bar admission is checked, your page works by link and says so. Still in law school?{" "}
          <Link href={SITE_LINKS.claimIntern} className={STEP_LINK}>
            See intern profiles
          </Link>
        </>
      }
    />
  );
}

export const STEP_LINK = "font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current";

/** How claiming works: a real sequence, so the steps are numbered. */
export function ClaimSteps({ steps, note, signUp }: { steps: readonly (readonly [title: string, body: string])[]; note: ReactNode; signUp: string }) {
  return (
    <section id="how" aria-labelledby="how-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="how-title"
          label="How it works"
          title={
            <>
              Live <Soft>in about two minutes.</Soft>
            </>
          }
        >
          <p>Four steps, and nothing is public until you say so.</p>
          <Link href={signUp} className={siteButton("primary", "mt-5")}>
            Create your profile
          </Link>
        </SectionHead>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 md:mt-12 lg:grid-cols-4">
          {steps.map(([title, body], i) => (
            <li key={title} className="site-card flex flex-col rounded-[20px] p-6">
              <span aria-hidden="true" className="text-[44px] leading-none font-medium tracking-[-0.05em] text-cta">
                {i + 1}
              </span>
              <h3 className="mt-6 text-[17px] font-medium tracking-[-0.02em] text-ink">{title}</h3>
              <p className="mt-1.5 text-[15px] leading-6 text-ink-2">{body}</p>
            </li>
          ))}
        </ol>
        <p className="mt-5 text-[14px] text-muted">{note}</p>
      </Shell>
    </section>
  );
}
