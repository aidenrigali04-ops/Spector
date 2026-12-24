"use client";

import { BadgeCheck, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { Soft } from "../heading";
import { SITE_LINKS } from "../links";
import { LawyerPhoto } from "../profile-page";
import { TILES } from "./map";
import { pickState, usePickedState } from "./picked";

const PEOPLE = [
  { initials: "EP", name: "Elena Park", line: "Family law attorney at Park Family Law, Brooklyn", says: "Divorce and custody, explained plainly.", photo: true },
  { initials: "HL", name: "Hana Lee", line: "Partner at Lee & Moran LLP, Queens", says: "Adoption and guardianship." },
  { initials: "DC", name: "Daniel Cho", line: "Cho Family Law, Manhattan", says: "Prenuptial agreements and mediation." },
];

/** The last card: the directory's own search, already on the state picked at the top of the page. */
export function StartChecked() {
  const state = usePickedState();
  return (
    <ClosingCard
      titleId="start-title"
      title={
        <>
          Or start with <Soft>someone we&rsquo;ve checked.</Soft>
        </>
      }
      lead="Say what happened in your own words. Everyone you’ll see is in their state’s record."
      note="The people shown are samples."
      picture={<Listed />}
    >
      <form role="search" action={SITE_LINKS.directory} className="mt-7 flex w-full max-w-[500px] flex-col gap-2.5">
        <label className="flex h-13 items-center gap-3 rounded-md border border-line-strong bg-paper px-4 focus-within:shadow-focus">
          <Search aria-hidden="true" className="size-[18px] shrink-0 text-muted" />
          <span className="sr-only">What do you need help with?</span>
          <input type="search" name="q" maxLength={100} placeholder="My landlord won’t return my deposit" className="w-full min-w-0 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted" />
        </label>
        <div className="flex gap-2.5 max-sm:flex-col">
          <label className="relative flex h-12 min-w-0 flex-1 items-center rounded-md border border-line-strong bg-paper focus-within:shadow-focus max-sm:flex-none">
            <span className="sr-only">State</span>
            <select name="state" value={state} onChange={(e) => pickState(e.target.value)} className="h-full w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-10 pl-4 text-[16px] text-ink outline-none">
              {TILES.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 size-[18px] text-muted" />
          </label>
          <button type="submit" className={siteButton("primary", "h-12!")}>
            Find a lawyer
          </button>
        </div>
      </form>
      <p className="mt-6 text-[15px] text-ink-2">
        Are you the lawyer?{" "}
        <Link href={SITE_LINKS.claimSignUp} className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
          Create free profile
        </Link>
      </p>
    </ClosingCard>
  );
}

/** The directory's own rows. */
function Listed() {
  return (
    <ul>
      {PEOPLE.map((p) => (
        <li key={p.name} className="flex items-start gap-4 border-b border-line px-5 py-6 sm:px-7">
          {p.photo ? (
            <LawyerPhoto className="size-14" />
          ) : (
            <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-[#dbe5ff] text-[17px] font-semibold text-cta-ink">
              {p.initials}
            </span>
          )}
          <span className="min-w-0">
            <b className="block text-[19px] leading-6 font-semibold tracking-[-0.022em] text-ink">{p.name}</b>
            <span className="mt-0.5 block text-[14px] text-muted">{p.line}</span>
            <span className="mt-2 block text-[15.5px] leading-6 text-ink">{p.says}</span>
            <span className="mt-1.5 flex items-start gap-1.5 text-[14px] leading-5 text-ink-2">
              <BadgeCheck aria-hidden="true" className="mt-px size-[18px] shrink-0 text-cta" /> Bar admission verified in New York
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
