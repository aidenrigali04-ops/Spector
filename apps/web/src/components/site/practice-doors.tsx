import Link from "next/link";
import { Shell } from "./heading";
import { PRODUCT_PAGES, type PracticeSlug } from "./product/pages";

/** From the brightest sky to the darkest: one day, left to right. */
const DOORS: PracticeSlug[] = ["estate-planning", "litigation", "real-estate", "business-law", "family-law"];

/**
 * Right under the hero, a door to each practice page. What shows in it is a piece of that page's own hero, cut out by
 * scripts/build-practice-doors.mjs. On a phone the row runs off the screen and scrolls.
 */
export function PracticeDoors() {
  return (
    <section aria-labelledby="doors-title" className="pt-1 pb-6 md:pt-3 md:pb-8">
      <Shell>
        <h2 id="doors-title" className="text-center text-[18px] tracking-[-0.015em] text-ink">
          One workspace, whatever you practice
        </h2>
      </Shell>
      <ul className="site-doors">
        {DOORS.map((s) => (
          <li key={s}>
            <Link href={PRODUCT_PAGES[s].path}>
              <span>
                {/* eslint-disable-next-line @next/next/no-img-element -- already sized; the optimizer 404s in production. */}
                <img src={`/site/practice/${s}.webp`} alt="" width={480} height={640} loading="lazy" decoding="async" />
              </span>
              {PRODUCT_PAGES[s].name}
            </Link>
          </li>
        ))}
      </ul>
      <Shell>
        <p className="mt-7 text-center text-[14.5px] text-balance text-muted">Also for employment, immigration, personal injury, criminal defense, intellectual property and bankruptcy.</p>
      </Shell>
    </section>
  );
}
