import { clsx } from "clsx";
import { CalendarClock, Search } from "lucide-react";
import Link from "next/link";
import { ClaimSteps, HERO_LINK, NewTag, Outcome, ProfileHero, STEP_LINK } from "./claim-sections";
import { Bar, BrowserFrame, Face, FRAME, FRAME_SHADOW, Tag } from "./frame";
import { SECTION_Y, SectionHead, Shell, Soft } from "./heading";
import { SITE_LINKS } from "./links";
import { INTERN_PROFILE, ProfilePhoto } from "./profile-page";
import "./site.css";

/*
 * /claim/interns: the claim page for law students, in the lawyer page's shape and shorter. Two pictures: a firm finding
 * the page, and the firm's invitation arriving. Noah Reyes, the other students, the schools and the firms are fictional.
 */

export function InternHero() {
  return (
    <ProfileHero
      word="intern"
      lead="A page about your studies and your work, built for law firms to find you. Interview requests go straight to your Spector workspace."
      aside={
        <>
          Already have an account?{" "}
          <Link href={SITE_LINKS.signIn} className={HERO_LINK}>
            Sign in
          </Link>
        </>
      }
      path="Spector / Interns / Noah Reyes"
      person={INTERN_PROFILE}
      card={
        <>
          <p className="flex items-center justify-between gap-2 text-[12px] text-muted">
            In your workspace <NewTag />
          </p>
          <p className="mt-2 text-[14px] font-semibold text-ink">Interview request from Hale &amp; Ortiz LLP</p>
          <p className="mt-0.5 text-[12.5px] text-ink-2">Summer 2027 internship, family law team</p>
          <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-cta-ink">
            <CalendarClock className="size-3.5" aria-hidden="true" />
            Three times to choose from
          </p>
        </>
      }
      note="A sample profile. Noah Reyes, his school and the firm are fictional."
      signUp={SITE_LINKS.internSignUp}
    />
  );
}

/** A firm looking for a summer intern. */
function SearchPicture() {
  const people = [
    { i: "NR", name: INTERN_PROFILE.name, school: "Kingsbridge Law School, second year", areas: "Family law, litigation, Spanish", you: true },
    { i: "AB", name: "Amara Bello", school: "Eastmoor School of Law, second year", areas: "Family law, mediation, Spanish" },
    { i: "TW", name: "Tessa Ward", school: "Kingsbridge Law School, first year", areas: "Family law, legal aid, Spanish" },
  ];
  return (
    <BrowserFrame path="Spector / Interns">
      <div className="px-4 pt-4 pb-4 text-[13.5px] sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex h-9 min-w-[180px] flex-1 items-center gap-2 rounded-md border border-line-strong px-3 text-ink">
            <Search className="size-3.5 text-muted" aria-hidden="true" /> Family law
          </span>
          {["Brooklyn, NY", "Summer 2027", "Spanish"].map((f) => (
            <span key={f} className="flex h-9 items-center rounded-md bg-cta-soft px-3 text-[13px] font-medium text-cta-ink">
              {f}
            </span>
          ))}
        </div>
        <p className="mt-3.5 text-[12.5px] text-muted">3 law students</p>
        <ul className="mt-1.5">
          {people.map((p) => (
            <li
              key={p.name}
              className={clsx("flex items-center gap-3 rounded-xl px-3 py-3.5", p.you ? "bg-cta-soft/45 ring-1 ring-cta-line" : "border-t border-line first:border-t-0")}
            >
              {p.you ? <ProfilePhoto src={INTERN_PROFILE.photo} className="size-10" /> : <Face initials={p.i} tint="grey" className="size-10 text-[12.5px]!" />}
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">{p.name}</span>
                <span className="block truncate text-[12.5px] text-ink-2">{p.school}</span>
                <span className="block truncate text-[12.5px] text-muted">{p.areas}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 rounded-md border border-line-strong bg-paper px-3 py-1.5 text-[12.5px] font-medium text-ink max-sm:hidden">
                View profile
              </span>
            </li>
          ))}
        </ul>
      </div>
    </BrowserFrame>
  );
}

/** The invitation, with times to pick from, as the student sees it. */
function InterviewPicture() {
  const times = ["Tue, Jan 12, 10:00 AM", "Wed, Jan 13, 2:00 PM", "Thu, Jan 14, 4:30 PM"];
  return (
    <div className={clsx(FRAME, FRAME_SHADOW, "text-[13.5px]")}>
      <Bar>
        Requests from firms <Tag className="ml-auto bg-cta-soft text-cta-ink">1 new</Tag>
      </Bar>
      <div className="px-5 py-5 sm:px-6">
        <div className="flex items-center gap-3">
          <Face initials="PS" className="size-10 text-[12.5px]!" />
          <p className="min-w-0 flex-1 leading-snug">
            <b className="block font-semibold text-ink">Priya Shah</b>
            <span className="text-ink-2">Hale &amp; Ortiz LLP</span>
          </p>
          <span className="shrink-0 self-start text-[12.5px] text-muted">9:14 AM</span>
        </div>
        <p className="mt-4 text-[14.5px] leading-[1.6] text-ink">
          Hi Noah, your moot court work stood out, and many of our family law clients speak Spanish. Could we talk about our summer
          internship?
        </p>
        <p className="mt-5 text-[12.5px] text-muted">Pick a time for a 30-minute video call</p>
        <ul className="mt-2 grid gap-2 sm:grid-cols-3">
          {times.map((t, i) => (
            <li
              key={t}
              className={clsx("rounded-lg px-3 py-2.5 text-[13px] font-medium", i === 0 ? "bg-cta-soft text-cta-ink ring-1 ring-cta" : "text-ink ring-1 ring-line-strong")}
            >
              {t}
            </li>
          ))}
        </ul>
        <p aria-hidden="true" className="mt-4 flex gap-2">
          <span className="grid h-9 place-items-center rounded-md bg-cta px-4 text-[13px] font-medium text-cta-fg">Confirm time</span>
          <span className="grid h-9 place-items-center rounded-md border border-line-strong bg-paper px-4 text-[13px] font-medium text-ink">Reply</span>
        </p>
      </div>
      <div className="flex items-center gap-3 border-t border-line px-5 py-3.5 sm:px-6">
        <Face initials="EP" tint="grey" className="size-9" />
        <p className="min-w-0 flex-1 leading-snug">
          <b className="block truncate font-semibold text-ink">Park Family Law</b>
          <span className="block truncate text-ink-2">Could you send us a writing sample?</span>
        </p>
        <span className="shrink-0 text-[12.5px] text-muted">Yesterday</span>
      </div>
    </div>
  );
}

export function InternOutcomes() {
  return (
    <section id="found" aria-labelledby="found-title" className={clsx("scroll-mt-20", SECTION_Y, "pt-10!")}>
      <Shell>
        <SectionHead
          id="found-title"
          label="Your profile"
          title={
            <>
              Get noticed <Soft>by firms that hire interns.</Soft>
            </>
          }
        >
          One page that says what you study, what you’re good at and when you’re free, in front of the firms that use Spector.
        </SectionHead>
        <div className="mt-10 flex flex-col gap-4 md:mt-12">
          <Outcome id="firms" title="Be there when a firm looks." picture={<SearchPicture />} note="A sample search. The students and schools are fictional.">
            <p>Firms search by practice area, city, season and language. Your page answers all four, so the firms that fit can find you.</p>
          </Outcome>
          <Outcome id="requests" title="Go straight to the interview." picture={<InterviewPicture />} note="A sample request. The people and firms are fictional.">
            <p>A firm that likes your page writes to you and offers a few times. Pick one, or reply with a question.</p>
          </Outcome>
        </div>
      </Shell>
    </section>
  );
}

const STEPS = [
  ["Sign up with your email", "Free, with a code sent to your inbox. No card."],
  ["Add your studies", "Your school, your year, and the work you’re proud of."],
  ["Say what you’re looking for", "Practice areas, city, and when you can start."],
  ["Choose who sees it", "Only you, anyone with the link, or firms searching Spector."],
] as const;

export function HowToClaimIntern() {
  return (
    <ClaimSteps
      steps={STEPS}
      signUp={SITE_LINKS.internSignUp}
      note={
        <>
          Already admitted to the bar?{" "}
          <Link href={SITE_LINKS.claim} className={STEP_LINK}>
            Claim a lawyer profile
          </Link>
        </>
      }
    />
  );
}
