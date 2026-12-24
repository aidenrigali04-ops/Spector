import Link from "next/link";
import type { ReactNode } from "react";
import { SITE_LINKS } from "../links";

const LINK = "font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta";
const LEGAL_AID = "https://www.lsc.gov/about-lsc/what-legal-aid/i-need-legal-help";

/** When there's nobody to show, for one kind of lawyer (`who`) or at all: three ways on that don't depend on us. */
export function NobodyYet({ who }: { who?: string }) {
  const ways: { title: string; body: string; link?: ReactNode }[] = [
    { title: "Ask the state bar", body: "Most state bars will refer you to a lawyer for your kind of problem. Look for “lawyer referral” on their site." },
    {
      title: "If money is short",
      body: "Legal aid is free if you qualify, and there’s an office for every part of the country.",
      link: (
        <a href={LEGAL_AID} className={LINK}>
          Find legal aid near you
        </a>
      ),
    },
    {
      title: "Have a name already?",
      body: "See if they’re licensed, in the state’s own record.",
      link: (
        <Link href={SITE_LINKS.checkLawyer} className={LINK}>
          Check a lawyer
        </Link>
      ),
    },
  ];
  return (
    <div className="site-card overflow-hidden rounded-[20px]">
      <p className="max-w-[34em] px-6 py-7 text-[20px] leading-[1.4] font-medium tracking-[-0.02em] text-pretty text-ink sm:px-8 sm:py-8 sm:text-[22px]">
        Nobody&rsquo;s listed{who ? ` for ${who}` : ""} yet. The directory is new, and lawyers join as we check them. Until then:
      </p>
      <ul className="grid border-t border-line md:grid-cols-3">
        {ways.map((w) => (
          <li key={w.title} className="border-line px-6 py-6 not-first:border-t sm:px-8 md:not-first:border-t-0 md:not-first:border-l">
            <h3 className="text-[16.5px] leading-6 font-medium tracking-[-0.012em] text-ink">{w.title}</h3>
            <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-2">{w.body}</p>
            {w.link ? <p className="mt-2.5 text-[15px]">{w.link}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
