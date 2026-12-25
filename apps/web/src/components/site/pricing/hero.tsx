import Link from "next/link";
import { siteButton } from "../buttons";
import { Shell } from "../heading";
import { PRICE, SITE_LINKS, START_TRIAL } from "../links";
import { TalkToUs } from "../talk-to-us";
import "./pricing.css";

const SIZES = "(max-width: 640px) 220vw, (max-width: 1100px) 130vw, 100vw";
const set = (name: string) => [960, 1600, 2400].map((w) => `/site/scenes/${name}-${w}.avif ${w}w`).join(", ");

/** The price as the picture: a figure standing in cloud, then what it buys and when it starts. */
export function PriceHero() {
  return (
    <section aria-labelledby="page-title" className="price-hero relative bg-white">
      <h1 id="page-title">
        <span className="price-window block">
          <span aria-hidden="true" className="price-scene">
            <picture>
              <source type="image/avif" srcSet={set("pricing")} sizes={SIZES} />
              <img src="/site/scenes/pricing-1600.webp" alt="" width={1600} height={900} fetchPriority="high" decoding="sync" />
            </picture>
          </span>
          <span className="absolute inset-x-0 top-[116px] z-[2] block text-center text-[20px] font-medium tracking-[-0.02em] text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)] sm:text-[24px] md:top-[100px]">
            Everything in Spector is{" "}
          </span>
          <span className="price-sink absolute inset-0">
            <span className="price-rise absolute inset-0">
              <span className="price-figure block font-semibold">${PRICE}</span>
            </span>
          </span>
          <span aria-hidden="true" className="price-scene">
            <picture className="price-front">
              <source type="image/avif" srcSet={set("pricing-front")} sizes={SIZES} />
              <img src="/site/scenes/pricing-front-1600.webp" alt="" width={1600} height={387} fetchPriority="high" decoding="sync" />
            </picture>
          </span>
        </span>
        <span className="relative z-[1] mx-auto -mt-10 block max-w-[20ch] px-5 text-center text-[34px] leading-[1.06] font-medium tracking-[-0.04em] text-balance text-ink sm:max-w-none sm:text-[48px] md:-mt-14">
          {" "}
          a month. The first week is <em className="font-serif font-normal tracking-[-0.02em]">free</em>.
        </span>
      </h1>
      <Shell className="pb-6 text-center">
        <div className="mx-auto mt-8 flex max-w-[420px] flex-col gap-3 sm:flex-row sm:justify-center">
          <Link href={SITE_LINKS.startFree} className={siteButton("primary", "h-12! sm:flex-1")}>
            {START_TRIAL}
          </Link>
          <div className="sm:flex-1">
            <TalkToUs plan="Firm" featured={false} className="h-12!" />
          </div>
        </div>
        <p className="mt-4 text-[14.5px] text-muted">No card to start. For more than one lawyer, talk to us.</p>
      </Shell>
    </section>
  );
}
