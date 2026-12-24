"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type CSSProperties, type ReactNode } from "react";
import { SITE_LINKS } from "../links";
import { inSentence } from "./format";
import { useLibrary } from "./library-state";
import { FirstPage } from "./paper";

/** Where each paper stands, the first in the middle and the rest out to either side. */
const PLACES = [0, 1, -1, 2, -2, 3, -3];

/**
 * The library's hero: one question, one box to answer it in, and the documents themselves standing in cloud. As
 * someone types, the ones that fit rise and the rest sink away.
 */
export function Finder({ title, lead, standing, tries, back, children }: { title: ReactNode; lead: string; /** What stands there before anything is typed, by slug. */ standing: string[]; tries: string[]; /** The library, from one of its shelves. */ back?: ReactNode; /** The clouds. */ children: ReactNode }) {
  const { entries, typed, type, found, pages, bring } = useLibrary();
  const router = useRouter();
  const asking = typed.trim() !== "";
  const shown = asking ? found.slice(0, PLACES.length) : standing.flatMap((s) => entries.find((e) => e.slug === s) ?? []);
  useEffect(() => {
    if (asking) bring([...new Set(found.slice(0, PLACES.length).map((e) => e.shelf))]);
  }, [asking, found, bring]);

  return (
    <section aria-labelledby="page-title" className="lib-hero">
      {children}
      <div className="lib-ask">
        {back}
        <h1 id="page-title" className="text-[44px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[60px] lg:text-[72px]">
          {title}
        </h1>
        <p className="mt-4 text-[17px] leading-[1.5] text-balance text-white/95 md:text-[19px]">{lead}</p>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (found[0]) router.push(`/legal-templates/${found[0].slug}`);
          }}
        >
          <input
            type="search"
            aria-label="What do you need in writing?"
            placeholder="A lease, an NDA, a puppy contract"
            value={typed}
            onChange={(e) => type(e.target.value)}
            onFocus={() => bring([...new Set(entries.map((e) => e.shelf))].slice(0, 3))}
            autoComplete="off"
            enterKeyHint="go"
          />
          <button type="submit" aria-label={found[0] ? `Open the ${inSentence(found[0].name)}` : "Find it"} className="site-blue">
            <ArrowRight aria-hidden="true" />
          </button>
        </form>
        <p role="status" className="lib-said">
          {!asking ? (
            <>
              Try{" "}
              {tries.map((t, i) => (
                <span key={t}>
                  {i > 0 ? (i === tries.length - 1 ? " or " : ", ") : null}
                  <button type="button" onClick={() => type(t)}>
                    {t}
                  </button>
                </span>
              ))}
            </>
          ) : found.length ? (
            found.length > PLACES.length ? (
              <>
                {found.length} fit. <a href="#book">See them all</a>
              </>
            ) : (
              `${found.length === 1 ? "This one fits." : `${found.length} fit.`} Press Enter to open the first.`
            )
          ) : (
            <>
              We don’t have that one yet. <Link href={`${SITE_LINKS.contact}?about=other`}>Tell us what you need</Link>
            </>
          )}
        </p>
      </div>
      <ul className="lib-fan" aria-label={asking ? "Templates that fit" : "A few of them"}>
        {shown.map((e, i) => {
          const page = pages[e.slug];
          return (
            <li key={e.slug} style={{ "--at": PLACES[i], "--far": Math.abs(PLACES[i]!) } as CSSProperties}>
              <Link href={`/legal-templates/${e.slug}`}>
                <span className="lib-name">{e.name}</span>
                {page ? <FirstPage {...page} /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
