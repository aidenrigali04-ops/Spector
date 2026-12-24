import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import type { PageQuestion } from "./pages";
import { MoreOfSpector, ProductPage } from "./shell";
import { VerifyAnatomy } from "./verify-anatomy";
import { VerifyHero } from "./verify-hero";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "How does Spector check that a case is real?",
    a: "It looks up the reporter, volume and page among published opinions on CourtListener, then compares the case name, court and year with yours. If nothing matches, the citation is marked unverified and stays that way until you replace it.",
  },
  {
    q: "Is Spector a citator?",
    a: "No. It looks for signs that a case was overruled or questioned, and it can miss them. Keep using your usual citator for good-law checks. Spector handles the rest: whether the case exists, says what you quote, and says it on that page.",
  },
  {
    q: "Which courts does it cover?",
    a: "Published opinions from federal and state courts across the United States. When a source is outside what Spector can check, it says so rather than guessing.",
  },
  {
    q: "Can it check a brief someone else wrote?",
    a: "Yes. Open the other side's brief and Spector checks its citations in the same way. A misquoted case is worth knowing about before you write your reply.",
  },
  {
    q: "Does it change my brief?",
    a: "Only when you tell it to. It shows you the difference and offers a correction, and you decide whether to use it.",
  },
];

/* What each result means, on the page of a brief where a lawyer would look for it. */
const AUTHORITIES: { name: string; cite: string; page: string; status: string; tone: string; means: string; next: string }[] = [
  { name: "Mercer v. Dunmore Supply", cite: "41 N.E.3d 118 (Mass. 2015)", page: "4, 9", status: "Verified", tone: "text-ok", means: "All six checks passed.", next: "Open the passage and cite it." },
  { name: "Harlow v. Pine Ridge Co.", cite: "98 F.4th 205 (1st Cir. 2024)", page: "8", status: "Caution", tone: "text-warn", means: "It’s real, but something limits it, or Spector isn’t sure.", next: "Read the passage before you rely on it." },
  { name: "In re Calloway Trust", cite: "88 F.4th 1022 (9th Cir. 2023)", page: "11", status: "Unverified", tone: "text-danger", means: "A check failed. Here, no such opinion was found.", next: "Replace it or cut the point." },
  { name: "Tidewater Tenants v. Oakes", cite: "No. 21-0418 (Suffolk Hous. Ct. 2022)", page: "12", status: "Not covered", tone: "text-ink-2", means: "Outside what Spector can check. It may well be real.", next: "Check it by hand." },
];

function TableOfAuthorities() {
  return (
    <section aria-labelledby="green-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
        <div className="lg:pt-10">
          <h2 id="green-title" className={H2}>
            &ldquo;Verified&rdquo; <Soft>has to be earned.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[40ch]")}>
            A citation is only as good as its worst check. If one is uncertain, the result goes down, never up. If one didn&rsquo;t run, it isn&rsquo;t verified.
          </p>
          <p className="mt-5 text-[16px] leading-[1.6] text-ink-2">
            Only need to know that a case is real?{" "}
            <Link href={SITE_LINKS.citations} className="font-medium whitespace-nowrap text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-current">
              Check it free
            </Link>
            .
          </p>
        </div>
        <article className="paper px-5 py-9 sm:px-12 sm:py-14">
          <h3 className="text-center font-serif text-[17px] font-semibold text-ink">Table of Authorities</h3>
          <p className="mt-6 flex justify-between border-b border-line-strong pb-2 font-serif text-[14px] text-ink-2">
            <span>Cases</span> <span>Page</span>
          </p>
          <ul>
            {AUTHORITIES.map((a) => (
              <li key={a.name} className="border-b border-line py-5 last:border-b-0 last:pb-0">
                <p className="flex items-baseline gap-2 font-serif text-[16.5px] leading-[1.5] text-ink sm:text-[18px]">
                  <span>
                    <i>{a.name}</i>, {a.cite}
                  </span>
                  <span aria-hidden="true" className="min-w-6 flex-1 translate-y-[-3px] border-b-2 border-dotted border-[#c3cddc]" />
                  <span className="shrink-0">{a.page}</span>
                </p>
                <p className="mt-2 grid gap-x-6 gap-y-0.5 text-[14.5px] leading-[1.5] text-ink-2 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)]">
                  <b className={clsx("font-semibold", a.tone)}>{a.status}</b>
                  <span>{a.means}</span>
                  <span className="text-ink">{a.next}</span>
                </p>
              </li>
            ))}
          </ul>
        </article>
      </Shell>
    </section>
  );
}

/* Real authorities, kept to what is well known about each. */
const RECORD: { when: string; title: ReactNode; body: ReactNode }[] = [
  {
    when: "2023",
    title: (
      <>
        <i className="font-serif">Mata v. Avianca</i>, Southern District of New York
      </>
    ),
    body: "Two lawyers and their firm were fined $5,000 after filing a brief that cited opinions an AI chatbot had made up.",
  },
  {
    when: "2024",
    title: "ABA Formal Opinion 512",
    body: "The ABA’s first formal guidance on generative AI. Lawyers can use it, and they stay responsible for checking what it gives them.",
  },
  {
    when: "Every filing",
    title: (
      <a href="https://www.law.cornell.edu/rules/frcp/rule_11" className="underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
        Federal Rule of Civil Procedure 11
      </a>
    ),
    body: "Your signature says you made a reasonable inquiry, and that your legal contentions have support. That includes every case you cite.",
  },
];

function WhyItMatters() {
  return (
    <section aria-labelledby="why-title" className={SECTION_Y}>
      <Shell>
        <h2 id="why-title" className={clsx(H2, "max-w-[18ch]")}>
          The signature on the brief <Soft>is still yours.</Soft>
        </h2>
        <dl className="mt-10 border-t border-line-strong md:mt-12">
          {RECORD.map((r) => (
            <div key={r.when} className="grid gap-x-10 gap-y-2 border-b border-line-strong py-7 md:grid-cols-[180px_minmax(0,5fr)_minmax(0,6fr)] md:items-baseline">
              <dt className="contents">
                <span className="text-[28px] font-medium tracking-[-0.035em] text-[#66758c]">{r.when}</span>
                <span className="text-[20px] leading-[1.35] font-medium tracking-[-0.02em] text-ink">{r.title}</span>
              </dt>
              <dd className="text-[16px] leading-[1.6] text-ink-2">{r.body}</dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

/** The brief after its check: what the closing card promises. */
export function CheckedBrief() {
  const rows: [string, string, string][] = [
    ["Mercer v. Dunmore Supply", "Verified", "text-ok"],
    ["Alder v. Westbrook", "Quotation corrected", "text-ok"],
    ["Harlow v. Pine Ridge Co.", "Pin cite moved to 219", "text-ok"],
    ["In re Calloway Trust", "Removed by you", "text-ink-2"],
  ];
  return (
    <div className="px-6 pt-8 sm:px-10 sm:pt-11">
      <p className="text-[15px] font-semibold text-ink">Reply brief, ready to file</p>
      <p className="mt-1 text-[14px] text-muted">Four citations checked. None left open.</p>
      <ul className="mt-6 border-t border-line">
        {rows.map(([name, state, tone]) => (
          <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line py-4">
            <i className="font-serif text-[17px] text-ink">{name}</i>
            <span className={clsx("text-[14px] font-medium", tone)}>{state}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VerifyPage() {
  return (
    <ProductPage slug="verify" questions={QUESTIONS} hero={<VerifyHero />}>
      <VerifyAnatomy />
      <TableOfAuthorities />
      <WhyItMatters />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>trust it.</Soft>
          </>
        }
        lead="What Spector checks, what it can’t, and who decides."
        prompt={{ title: "Have a brief open?", body: "Bring it and see what comes back", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="verify" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Find it before <Soft>the other side does.</Soft>
          </>
        }
        lead="Bring the brief you’re filing next. Spector checks its citations and shows you each passage."
        note={`${TRIAL_NOTE} The brief shown is a sample.`}
        picture={<CheckedBrief />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
