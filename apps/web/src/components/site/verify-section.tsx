"use client";

import { clsx } from "clsx";
import { CircleAlert, CircleCheck, FileText, SearchX, ShieldCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { siteButton } from "./buttons";
import { Bar, Bezel, Tag } from "./frame";
import { SampleNote, SECTION_Y, SectionHead, Shell, Soft } from "./heading";
import { SITE_LINKS, START_TRIAL } from "./links";

/*
 * Verify, shown working. A brief with all four citations already checked: pick one in the brief or in
 * the list, and fix it. Under it, the one word that changes a holding, set large. The cases are fictional
 * (the note under the frame says so), and the matter is the same Ellis lease dispute the rest of the page follows.
 */

type Kind = "quote" | "page" | "missing" | "verified";

interface Cite {
  id: string;
  caseName: string;
  kind: Kind;
  /** The brief's sentence around the citation, before and after the fix. */
  render: (fixed: boolean, cite: ReactNode) => ReactNode;
  /** What Spector found, in one line, before and after the fix. */
  note: (fixed: boolean) => ReactNode;
  fix?: string;
}

const STATUS: Record<Kind | "fixed", { label: string; Icon: typeof CircleCheck; text: string; mark: string; line: string; soft: string }> = {
  quote: { label: "Quote differs", Icon: CircleAlert, text: "text-danger", mark: "text-danger-mark", line: "decoration-danger-mark", soft: "bg-danger-soft" },
  page: { label: "Wrong page", Icon: TriangleAlert, text: "text-warn", mark: "text-warn-mark", line: "decoration-warn-mark", soft: "bg-warn-soft" },
  missing: { label: "No such case", Icon: SearchX, text: "text-danger", mark: "text-danger-mark", line: "decoration-danger-mark", soft: "bg-danger-soft" },
  verified: { label: "Verified", Icon: CircleCheck, text: "text-ok", mark: "text-ok-mark", line: "decoration-ok-mark", soft: "bg-ok-soft" },
  fixed: { label: "Fixed", Icon: CircleCheck, text: "text-ok", mark: "text-ok-mark", line: "decoration-ok-mark", soft: "bg-ok-soft" },
};

const Case = ({ children }: { children: ReactNode }) => <i>{children}</i>;

const CITES: Cite[] = [
  {
    id: "alder",
    caseName: "Alder v. Westbrook",
    kind: "quote",
    render: (fixed, cite) => (
      <>
        The notice period began when the tenant mailed her letter on March 2. {cite} (&ldquo;The notice period began on the day the tenant{" "}
        {fixed ? "received" : "sent"} the letter.&rdquo;).
      </>
    ),
    note: (fixed) =>
      fixed ? (
        "Your quote now matches the opinion. Check that your argument still holds."
      ) : (
        <>Your brief says &ldquo;sent&rdquo;. The opinion says &ldquo;received&rdquo;, at p. 52.</>
      ),
    fix: "Use the opinion's words",
  },
  {
    id: "harlow",
    caseName: "Harlow v. Pine Ridge Co.",
    kind: "page",
    render: (_fixed, cite) => <>A covenant not to compete must be reasonable in scope. {cite}</>,
    note: (fixed) => (fixed ? "The pin cite now points to page 219." : "Cited at 214. The passage is on 219."),
    fix: "Change the pin cite to 219",
  },
  {
    id: "calloway",
    caseName: "In re Calloway Trust",
    kind: "missing",
    render: (fixed, cite) =>
      fixed ? (
        <span className="text-muted line-through decoration-danger-mark/60">A trustee&rsquo;s duty of candor runs to every beneficiary. {cite}</span>
      ) : (
        <>A trustee&rsquo;s duty of candor runs to every beneficiary. {cite}</>
      ),
    note: (fixed) =>
      fixed ? "Marked for removal. Find a case that supports the point, or cut it." : "No reported opinion matches 88 F.4th 1022. It stays marked until you replace it.",
    fix: "Remove the citation",
  },
  {
    id: "mercer",
    caseName: "Mercer v. Dunmore Supply",
    kind: "verified",
    render: (_fixed, cite) => <>A restriction broader than the employer&rsquo;s goodwill requires is unenforceable. {cite}</>,
    note: () => "The case exists, and the pin cite and the proposition match the opinion.",
  },
];

const CITATION_TEXT: Record<string, (fixed: boolean) => ReactNode> = {
  alder: () => (
    <>
      <Case>Alder v. Westbrook</Case>, 212 N.E.3d 40, 52 (Mass. App. Ct. 2021)
    </>
  ),
  harlow: (fixed) => (
    <>
      <Case>Harlow v. Pine Ridge Co.</Case>, 98 F.4th 205, {fixed ? "219" : "214"} (1st Cir. 2024).
    </>
  ),
  calloway: () => (
    <>
      <Case>In re Calloway Trust</Case>, 88 F.4th 1022 (9th Cir. 2023).
    </>
  ),
  mercer: () => (
    <>
      <Case>Mercer v. Dunmore Supply</Case>, 41 N.E.3d 118, 126 (Mass. 2015).
    </>
  ),
};

/** The word that changes the holding, as the brief has it and as the opinion has it. */
function Difference() {
  const quote = "mt-4 text-balance font-serif text-[21px] leading-[1.35] tracking-[-0.01em] text-ink md:text-[25px]";
  return (
    <figure className="mt-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="site-card rounded-[20px] p-6 md:p-7">
          <p className="flex items-center justify-between gap-3 text-[13.5px] text-muted">
            Your brief, at 52
            <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[12px] font-medium text-danger">Quote differs</span>
          </p>
          <p className={quote}>
            &ldquo;The notice period began on the day the tenant <del className="rounded-[5px] bg-danger-soft px-1.5 text-danger no-underline">sent</del> the letter.&rdquo;
          </p>
        </div>
        <div className="site-card rounded-[20px] p-6 md:p-7">
          <p className="flex items-center justify-between gap-3 text-[13.5px] text-muted">
            <span>
              <i className="font-serif text-[14.5px]">Alder v. Westbrook</i>, page 52
            </span>
            <span className="rounded-full bg-ok-soft px-2.5 py-0.5 text-[12px] font-medium text-ok">The opinion</span>
          </p>
          <p className={quote}>
            &ldquo;The notice period began on the day the tenant <ins className="rounded-[5px] bg-ok-soft px-1.5 text-ok no-underline">received</ins> the letter.&rdquo;
          </p>
        </div>
      </div>
      <figcaption className="sr-only">One word differs, and it changes the holding.</figcaption>
    </figure>
  );
}

export function VerifySection() {
  const [selected, select] = useState("alder");
  const [fixed, setFixed] = useState<Record<string, boolean>>({});
  const statusOf = (c: Cite) => STATUS[fixed[c.id] ? "fixed" : c.kind];
  const left = CITES.filter((c) => c.kind !== "verified" && !fixed[c.id]).length;
  const settled = CITES.length - left;

  const citeButton = (c: Cite) => {
    const s = statusOf(c);
    return (
      <button
        type="button"
        aria-pressed={selected === c.id}
        onClick={() => select(c.id)}
        className={clsx(
          "rounded-[3px] text-left underline decoration-2 underline-offset-[5px] transition-colors",
          s.line,
          selected === c.id ? s.soft : "hover:bg-surface",
        )}
      >
        {CITATION_TEXT[c.id]!(fixed[c.id] === true)}
      </button>
    );
  };

  return (
    <section id="verify" aria-labelledby="verify-title" className={clsx("scroll-mt-20", SECTION_Y)}>
      <Shell>
        <SectionHead
          id="verify-title"
          label="Verify"
          title={
            <>
              One wrong word <Soft>can change the holding.</Soft>
            </>
          }
        >
          <p>Spector looks up each case you cite and compares every quotation and pin cite with the opinion. Pick a citation below and fix it.</p>
          <Link href={SITE_LINKS.startFree} className={siteButton("primary", "mt-5")}>
            {START_TRIAL}
          </Link>
          <Link href="/product/verify" className="ml-5 text-[15px] font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
            See all six checks
          </Link>
          <p className="mt-4 text-[15px]">
            Drafting in ChatGPT or Claude?{" "}
            <Link href={SITE_LINKS.connect} className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
              Add Spector to it
            </Link>
          </p>
        </SectionHead>

        <Bezel className="mt-10 md:mt-12" inner="grid grid-cols-1 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col">
            <Bar>
              <FileText className="size-4 text-muted" aria-hidden="true" />
              <span className="truncate">Reply brief, draft 3</span>
              <Tag className="max-sm:hidden">Ellis lease dispute</Tag>
              <span className={clsx("ml-auto shrink-0 text-[12.5px] font-medium", left ? "text-warn" : "text-ok")}>
                {left ? `${left} of 4 citations need you` : "All citations checked"}
              </span>
            </Bar>
            <div className="flex-1 bg-desk px-4 py-6 sm:px-6 md:py-8">
              <article className="mx-auto max-w-[600px] rounded-md bg-paper px-6 py-8 shadow-raise sm:px-9 sm:py-9">
                <p className="text-center font-serif text-[13px] tracking-[0.02em] text-muted">II. Argument</p>
                <div className="mt-5 flex flex-col gap-4 font-serif text-[15.5px] leading-[1.85] text-ink sm:text-[16px]">
                  <p className="indent-8">{CITES[0]!.render(fixed.alder === true, citeButton(CITES[0]!))}</p>
                  <p className="indent-8">
                    {CITES[1]!.render(fixed.harlow === true, citeButton(CITES[1]!))} {CITES[3]!.render(false, citeButton(CITES[3]!))}
                  </p>
                  <p className="indent-8">{CITES[2]!.render(fixed.calloway === true, citeButton(CITES[2]!))}</p>
                </div>
              </article>
            </div>
          </div>

          <div className="flex min-w-0 flex-col border-t border-line lg:border-t-0 lg:border-l">
            <Bar>
              Citations
              <span className="ml-auto flex gap-1.5">
                <Tag>Needs you {left}</Tag>
                <Tag>Checked {settled}</Tag>
              </span>
            </Bar>
            <ul aria-label="Citations" aria-live="polite">
              {CITES.map((c) => {
                const s = statusOf(c);
                const isOpen = selected === c.id;
                const isFixed = fixed[c.id] === true;
                return (
                  <li key={c.id} className={clsx("border-b border-line last:border-b-0", isOpen && "bg-[#f8faff]")}>
                    <button
                      type="button"
                      aria-pressed={isOpen}
                      onClick={() => select(c.id)}
                      className="flex w-full gap-3 px-[18px] pt-4 pb-1 text-left"
                    >
                      <s.Icon className={clsx("mt-[3px] size-4 shrink-0", s.mark)} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <i className="truncate font-serif text-[15.5px] text-ink">{c.caseName}</i>
                          <span className={clsx("shrink-0 text-[12.5px] font-medium", s.text)}>{s.label}</span>
                        </span>
                        <span className="mt-0.5 block text-[13.5px] leading-[1.45] text-ink-2">{c.note(isFixed)}</span>
                      </span>
                    </button>
                    <div className="flex flex-wrap gap-2 pr-[18px] pb-4 pl-[46px]">
                      {isOpen && c.fix ? (
                        isFixed ? (
                          <button
                            type="button"
                            onClick={() => setFixed((f) => ({ ...f, [c.id]: false }))}
                            className="mt-1.5 h-8 rounded-md bg-paper px-3.5 text-[13px] font-medium text-ink ring-1 ring-line-strong ring-inset hover:bg-surface"
                          >
                            Undo
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setFixed((f) => ({ ...f, [c.id]: true }))}
                            className="site-blue mt-1.5 h-8 rounded-md px-3.5 text-[13px] font-medium text-white"
                          >
                            {c.fix}
                          </button>
                        )
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-auto flex items-center gap-2.5 border-t border-line bg-[#fbfcfe] px-[18px] py-3.5 text-[13px] text-ink-2">
              <ShieldCheck className="size-4 shrink-0 text-cta" aria-hidden="true" />
              What Spector can&rsquo;t confirm stays marked. It&rsquo;s never shown as verified.
            </p>
          </div>
        </Bezel>
        <Difference />
        <SampleNote>A sample brief. The cases in it are fictional.</SampleNote>
      </Shell>
    </section>
  );
}
