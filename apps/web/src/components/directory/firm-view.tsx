import { adStates, firmClosingLines, placeLine, PRACTICE_AREAS } from "@spector/core";
import { ArrowUpRight } from "lucide-react";
import type { CSSProperties } from "react";
import { Shell } from "@/components/site/heading";
import { mapHref, telHref } from "@/lib/reach";
import type { PublishedFirm } from "@/server/firm-page";
import { FirmLawyers } from "./firm-lawyers";

/** What the firm's listed lawyers do between them, in the usual order. */
export const areasOf = (f: PublishedFirm): string[] => PRACTICE_AREAS.map((p) => p.id).filter((id) => f.lawyers.some((l) => l.content.practiceAreas?.includes(id)));

const NAVY = "#14284a";
const LINK = "underline decoration-white/50 underline-offset-[5px] hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white";

/**
 * A firm's public page (S11): its name on its own color, how to reach it, then who does what. The color comes from its
 * published brand kit, which only takes colors that read against white.
 */
export function FirmView({ firm }: { firm: PublishedFirm }) {
  const place = placeLine(firm.city, firm.state);
  const reach = firm.phone || firm.website || place || firm.street;
  const lines = firmClosingLines(firm, adStates(firm.lawyers.flatMap((l) => l.admissions), firm.state));
  return (
    <div style={{ "--firm": firm.color ?? NAVY } as CSSProperties}>
      <Shell className="pt-5">
        <header className="flex min-h-[400px] flex-col rounded-[14px] bg-(--firm) px-6 py-8 text-white sm:px-12 sm:py-12 lg:min-h-[500px] lg:px-16 lg:py-14">
          {firm.logo ? (
            <span className="mb-10 w-fit rounded-md bg-white px-4 py-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- the firm's own logo behind our own route */}
              <img src={`/api/directory/logos/${firm.slug}?v=${firm.logo}`} alt="" className="h-9 w-auto max-w-[220px] object-contain" />
            </span>
          ) : null}
          <div className="mt-auto">
            <h1 className="max-w-[15ch] text-[46px] leading-[0.98] font-medium tracking-[-0.055em] text-balance break-words sm:text-[72px] lg:text-[100px]">{firm.name}</h1>
            {firm.headline ? <p className="mt-6 max-w-[34ch] text-[20px] leading-[1.35] tracking-[-0.02em] text-pretty sm:text-[26px]">{firm.headline}</p> : null}
          </div>
          {reach ? (
            <address className="mt-10 flex flex-col gap-x-14 gap-y-3 border-t border-white/30 pt-6 text-[17px] leading-7 not-italic sm:flex-row sm:flex-wrap lg:mt-14">
              {firm.phone ? (
                <a href={telHref(firm.phone)} className={LINK}>
                  {firm.phone}
                </a>
              ) : null}
              {firm.website ? (
                <a href={firm.website} target="_blank" rel="noreferrer nofollow" className={LINK}>
                  {new URL(firm.website).hostname.replace(/^www\./, "")}
                  <ArrowUpRight aria-hidden="true" className="ml-1 inline size-4" />
                  <span className="sr-only"> (in a new tab)</span>
                </a>
              ) : null}
              {firm.street ? (
                <a href={mapHref(firm)} target="_blank" rel="noreferrer" className={LINK}>
                  {[firm.street, place].filter(Boolean).join(", ")}
                  <span className="sr-only"> (map, in a new tab)</span>
                </a>
              ) : place ? (
                <span>{place}</span>
              ) : null}
            </address>
          ) : null}
        </header>
      </Shell>
      <Shell className="py-16 md:py-24">
        <FirmLawyers lawyers={firm.lawyers} areas={areasOf(firm)} />
        {firm.about ? (
          <section aria-labelledby="about-title" className="mt-16 grid gap-x-16 gap-y-5 md:mt-24 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
            <h2 id="about-title" className="text-[30px] leading-[1.08] font-medium tracking-[-0.04em] text-ink md:text-[40px]">
              About the firm
              {firm.founded ? <span className="mt-2 block text-[17px] leading-6 font-normal tracking-[-0.01em] text-ink-2">Founded in {firm.founded}</span> : null}
            </h2>
            <p className="max-w-[60ch] text-[18px] leading-[1.7] whitespace-pre-line text-ink md:text-[20px] md:leading-[1.65]">{firm.about}</p>
          </section>
        ) : null}
        <div className="mt-16 flex max-w-[70ch] flex-col gap-3 text-[14.5px] leading-6 text-muted">
          <p>
            {firm.name} wrote this page and is responsible for what it says. Spector checked each lawyer&rsquo;s bar admission against the state&rsquo;s own records. Asking for a consultation doesn&rsquo;t make anyone your
            lawyer until you both agree to it.
          </p>
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </Shell>
    </div>
  );
}
