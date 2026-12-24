import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { FaqSection } from "../sections";
import { DocsHero } from "./docs-hero";
import { Numbering, Versions } from "./docs-parts";
import type { PageQuestion } from "./pages";
import { MoreOfSpector, ProductPage } from "./shell";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can I keep using Word?",
    a: "Yes. Open a .docx in Spector with its formatting, and download any document as a .docx or a PDF. Opposing counsel and the court never need to know what you wrote it in.",
  },
  {
    q: "Which numbering styles does it have?",
    a: "Four: 1. a. i., legal (1., 1.1, (a), (i)), multilevel (1., 1.1., 1.1.1.) and outline (I., A., 1.). Headings and lists can share one sequence, and you can restart or continue a list where you need to.",
  },
  {
    q: "Does it handle footnotes and a table of contents?",
    a: "Yes. Footnotes number themselves and sit at the foot of their page. The table of contents builds itself from your headings, with page numbers.",
  },
  {
    q: "Who can see a document?",
    a: "The people on its matter, plus any colleagues you share it with as a viewer, commenter or editor. Someone walled off from the matter can't open it.",
  },
  {
    q: "Does it know legal words?",
    a: "Spelling uses a legal dictionary with Latin terms, terms of art and court abbreviations. Your firm can add its own words, such as clients' names.",
  },
];

/* A page as the court receives it, with each part named beside it. `top` is where the part sits on the page. */
const PARTS: { side: "left" | "right"; top: string; title: string; body: string }[] = [
  { side: "left", top: "2.5%", title: "Header", body: "Once, on every page, with a different first page if you want one." },
  { side: "left", top: "39%", title: "Numbered headings", body: "In the scheme your court or your firm uses." },
  { side: "left", top: "83%", title: "Footnotes", body: "Numbered in order, at the foot of the page they’re on." },
  { side: "right", top: "15%", title: "Table of contents", body: "Built from your headings, with their page numbers." },
  { side: "right", top: "58%", title: "Tables", body: "They split between rows and repeat their heading row." },
  { side: "right", top: "93%", title: "Page numbers", body: "Top or bottom, from page one or page two." },
];

function PartNote({ p }: { p: (typeof PARTS)[number] }) {
  return (
    <li className={clsx("lg:absolute lg:w-full", p.side === "left" ? "lg:right-0 lg:text-right" : "lg:left-0")} style={{ top: p.top }}>
      <span aria-hidden="true" className={clsx("absolute top-3 hidden h-px w-12 bg-[#8fa8e6] lg:block", p.side === "left" ? "-right-14" : "-left-14")} />
      <h3 className="text-[17px] font-medium tracking-[-0.015em] text-ink">{p.title}</h3>
      <p className="mt-1 text-[15px] leading-[1.5] text-ink-2">{p.body}</p>
    </li>
  );
}

function CourtPage() {
  const toc: [string, string][] = [
    ["I. Argument", "1"],
    ["A. Notice was timely", "1"],
    ["B. The increase is unenforceable", "5"],
    ["II. Conclusion", "9"],
  ];
  return (
    <section aria-labelledby="page-parts-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col items-center text-center">
          <h2 id="page-parts-title" className={clsx(H2, "max-w-[20ch]")}>
            Formatted for the clerk, <Soft>not just the screen.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[50ch]")}>Real pages, with the parts a filing needs, laid out the way they&rsquo;ll print.</p>
        </div>
        <div className="mt-12 grid gap-10 md:mt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,600px)_minmax(0,1fr)] lg:gap-16">
          <ul className="relative max-lg:order-2 max-lg:grid max-lg:gap-6 max-lg:sm:grid-cols-2">
            {PARTS.filter((p) => p.side === "left").map((p) => (
              <PartNote key={p.title} p={p} />
            ))}
          </ul>
          <div role="img" aria-label="A page of a brief with a header, contents, numbered headings, a table, a footnote and a page number" className="paper aspect-[8.5/11] overflow-hidden px-[9%] py-[4.5%] font-serif text-[11px] leading-[1.75] text-[#0f2036] sm:text-[14px]">
            <div className="flex h-full flex-col">
              <p className="flex justify-between border-b border-[#0f2036]/25 pb-1.5 text-[0.86em] text-[#46566c]">
                <span>Ellis v. Harbor Point Properties</span> <span>No. 26-1184</span>
              </p>
              <p className="mt-[5%] text-center font-semibold">Contents</p>
              <ul className="mt-1.5">
                {toc.map(([t, n], i) => (
                  <li key={t} className={clsx("flex items-baseline gap-1.5", (i === 1 || i === 2) && "pl-6")}>
                    {t} <span className="flex-1 border-b-2 border-dotted border-[#c3cddc]" /> {n}
                  </li>
                ))}
              </ul>
              <p className="mt-[5%] font-semibold">I. Argument</p>
              <p className="mt-1 font-semibold">A. Notice was timely</p>
              <p className="mt-1.5 indent-7">
                The lease asks for notice &ldquo;in writing, delivered to the Landlord.&rdquo; Harbor Point signed for the letter on March 5.<sup>1</sup> The dates that matter are these:
              </p>
              <table className="mt-3 w-full border-collapse text-left text-[0.92em]">
                <tbody>
                  {[
                    ["Event", "Date", "Exhibit"],
                    ["Letter mailed", "March 2", "B"],
                    ["Letter received", "March 5", "C"],
                    ["Notice period ends", "June 3", "Lease"],
                  ].map((r, i) => (
                    <tr key={r[0]} className={i === 0 ? "bg-[#eef2f9] font-semibold" : ""}>
                      {r.map((c) => (
                        <td key={c} className="border border-[#0f2036]/25 px-2.5 py-0.5">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 indent-7 max-sm:hidden">Harbor Point&rsquo;s own receipt settles the question. The Tenant paid through the last day of the period and returned the keys that afternoon.</p>
              <div className="mt-auto">
                <p className="w-1/3 border-t border-[#0f2036]/40" />
                <p className="mt-1.5 text-[0.86em] leading-[1.55]">
                  <sup>1</sup> Return receipt, Ex. C at 1.
                </p>
                <p className="mt-[3.5%] text-center text-[0.86em]">1</p>
              </div>
            </div>
          </div>
          <ul className="relative max-lg:order-3 max-lg:grid max-lg:gap-6 max-lg:sm:grid-cols-2">
            {PARTS.filter((p) => p.side === "right").map((p) => (
              <PartNote key={p.title} p={p} />
            ))}
          </ul>
        </div>
      </Shell>
    </section>
  );
}

function BlankPage() {
  return (
    <div className="px-8 pt-10 font-serif sm:px-14 sm:pt-16">
      <p className="text-[27px] font-semibold tracking-[-0.02em] text-ink">Untitled document</p>
      <p className="mt-6 flex items-center text-[18px] text-muted">
        <span aria-hidden="true" className="mr-1 h-6 w-0.5 bg-cta" />
        Start writing, or open a Word file
      </p>
      <div aria-hidden="true" className="mt-9 flex flex-col gap-4">
        {["92%", "100%", "84%", "96%", "58%"].map((w) => (
          <span key={w} className="h-2.5 rounded-full bg-[#edf1f8]" style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

export function DocsPage() {
  return (
    <ProductPage slug="docs" questions={QUESTIONS} hero={<DocsHero />}>
      <Numbering />
      <CourtPage />
      <Versions />
      <FaqSection
        questions={QUESTIONS}
        title={
          <>
            Before you <Soft>switch.</Soft>
          </>
        }
        lead="Word files, court formatting, and who sees what."
        prompt={{ title: "Have a draft in Word?", body: "Open it here and keep going", href: SITE_LINKS.startFree, action: START_TRIAL }}
      />
      <MoreOfSpector current="docs" />
      <ClosingCard
        titleId="end-title"
        title={
          <>
            Stop fixing <Soft>the numbering.</Soft>
          </>
        }
        lead="Open the draft you’re working on, or start on a blank page."
        note={TRIAL_NOTE}
        picture={<BlankPage />}
      >
        <Link href="/sign-up" className={siteButton("primary", "mt-8")}>
          {START_TRIAL}
        </Link>
      </ClosingCard>
    </ProductPage>
  );
}
