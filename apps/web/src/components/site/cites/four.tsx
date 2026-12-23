import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL } from "../links";
import { Pen, type Stroke } from "./pen";

/*
 * What this page checks and what Spector adds, on one citation. Quill is real and on its page, so the free check passes
 * it; its words are a little different, and in 2018 the Court overruled it (South Dakota v. Wayfair, Inc., No. 17-494).
 * Both opinions are quoted from the Court's own text. Spector's list of overruled decisions has this one
 * (packages/sources/data/loc-overruled.json), which is why it's the example and Chevron isn't.
 */

/** The beam from the square on one picture to the whole of the next: `from` and `to` are the square's edges, in percent of the next one's height. */
const Beam = ({ from, to }: { from: number; to: number }) => (
  <svg className="zoom-beam" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <path d={`M0 ${from}L100 0V100L0 ${to}Z`} fill="currentColor" fillOpacity=".13" />
    <path d={`M0 ${from}L100 0M0 ${to}L100 100`} stroke="currentColor" strokeOpacity=".55" vectorEffect="non-scaling-stroke" />
  </svg>
);

const Shelf = () => (
  <div className="zoom-view zoom-shelf">
    {[500, 501, 502, 503, 504, 505, 506, 507, 508].map((volume) => (
      <span key={volume} className="zoom-spine" data-out={volume === 504 || undefined}>
        <b>U.S.</b>
        <b>{volume}</b>
        <i>1992</i>
      </span>
    ))}
  </div>
);

/** Page 298, where the case starts, and a slice of page 311, where the words are. */
const Leaves = () => (
  <div className="zoom-view zoom-leaves">
    <div className="zoom-first">
      <p>
        <span className="cites-no">
          298
          <Pen stroke="ring" className="cites-circled" />
        </span>
        <span>OCTOBER TERM, 1991</span>
      </p>
      <h4>QUILL CORP. v. NORTH DAKOTA</h4>
      <span className="zoom-print" />
    </div>
    <div className="zoom-later">
      <p>311</p>
      <span className="zoom-print" />
    </div>
  </div>
);

const Words = () => (
  <div className="zoom-view zoom-words">
    <p>
      <span>the taxing State are by mail</span>
      <span>or common carrier lacks</span>
      <span>
        the &ldquo;
        <b>
          substantial
          <Pen stroke="loop" className="zoom-ring" />
        </b>{" "}
        nexus&rdquo;
      </span>
      <span>required by the Commerce</span>
      <span>Clause.</span>
      <em>not &ldquo;sufficient&rdquo;</em>
    </p>
  </div>
);

const Later = () => (
  <div className="zoom-view zoom-after">
    <p>SOUTH DAKOTA v. WAYFAIR, INC.</p>
    <blockquote>
      The Court&rsquo;s decisions in <i>Quill Corp.</i> v. <i>North Dakota</i>, 504 U. S. 298 (1992), and <i>National Bellas Hess, Inc.</i> v. <i>Department of Revenue of Ill.</i>, 386 U. S. 753 (1967), should be, and{" "}
      <b>
        now are, overruled.
        <Pen stroke="under" className="zoom-under" />
      </b>
    </blockquote>
  </div>
);

function Step({ picture, beam, stroke, question, children }: { picture: ReactNode; beam?: ReactNode; stroke: Stroke; question: string; children: ReactNode }) {
  return (
    <li className="zoom-step">
      <div aria-hidden="true" className="zoom-frame">
        {beam}
        {picture}
      </div>
      <div className="zoom-says">
        <Pen stroke={stroke} className="zoom-mark" />
        <h4 className="text-[17px] leading-6 font-semibold tracking-[-0.01em] text-ink">{question}</h4>
        <p className="mt-1 text-[16px] leading-6 text-ink-2">{children}</p>
      </div>
    </li>
  );
}

const Case = ({ children }: { children: ReactNode }) => <em className="font-serif text-[1.04em]">{children}</em>;

export function FourQuestions() {
  return (
    <section aria-labelledby="four-title" className={clsx("overflow-x-clip", SECTION_Y)}>
      <Shell>
        <h2 id="four-title" className={H2}>
          The case is real. <Soft>The brief is still wrong.</Soft>
        </h2>
        <p className="zoom-line">
          A mail-order seller lacks &ldquo;<span>sufficient</span> nexus&rdquo; under the Commerce Clause. <i>Quill Corp. v. North Dakota</i>, 504 U.S. 298, 311 (1992).
        </p>
        <div className="zoom">
          <div className="zoom-strip">
            <div className="zoom-part">
              <h3>Here, free</h3>
              <ol>
                <Step stroke="tick" question="Is there such a page?" picture={<Shelf />}>
                  Yes. Volume 504 of the U.S. Reports, page 298.
                </Step>
                <Step stroke="tick" question="Is that case on it?" picture={<Leaves />} beam={<Beam from={35.7} to={48.6} />}>
                  Yes. <Case>Quill v. North Dakota</Case> starts there.
                </Step>
              </ol>
            </div>
            <div className="zoom-part zoom-inside">
              <h3>In Spector</h3>
              <ol start={3}>
                <Step stroke="nearly" question="Are those its words?" picture={<Words />} beam={<Beam from={48.5} to={57.7} />}>
                  Not quite. The opinion says &ldquo;substantial nexus&rdquo;.
                </Step>
                <Step stroke="cross" question="Is it still good law?" picture={<Later />}>
                  No. <Case>South Dakota v. Wayfair</Case> overruled it in 2018.
                </Step>
              </ol>
            </div>
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between lg:gap-16">
          <p className={clsx(LEDE, "max-w-[62ch]")}>
            Spector asks all four of the citations in your draft, opens the passage, and tells you when it can&rsquo;t be sure. It looks for signs that a case was overruled, and it can miss some, so keep your citator.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/product/verify" className={siteButton("secondary")}>
              See how it checks
            </Link>
          </div>
        </div>
      </Shell>
    </section>
  );
}
