"use client";

import { clsx } from "clsx";
import { useState } from "react";

/* Each row is a finding in the sanctions order, ¶¶ 28-34 (pages 11 to 14). */
const VOLUMES = [
  { book: "925 F.3d", cited: "Varghese v. China Southern Airlines", at: "925 F.3d 1339 (11th Cir. 2019)", page: "1339", real: "J.D. v. Azar", realAt: "925 F.3d 1291 (D.C. Cir. 2019)", off: "Another case, from another circuit. The docket number on the made-up opinion belonged to a third." },
  { book: "174 F.3d", cited: "Miller v. United Airlines", at: "174 F.3d 366 (2d Cir. 1999)", page: "366", real: "Greenleaf v. Garlock, Inc.", realAt: "174 F.3d 352 (3d Cir. 1999)", off: "The right year and the wrong circuit. The invented opinion turned on a United bankruptcy that no public record shows." },
  { book: "905 F. Supp. 2d", cited: "Petersen v. Iran Air", at: "905 F. Supp. 2d 121 (D.D.C. 2012)", page: "121", real: "United States v. ISS Marine Services", realAt: "905 F. Supp. 2d 121 (D.D.C. 2012)", off: "The court, the year and even the first page match a real decision. Only the case is different." },
  { book: "516 F.3d", cited: "Zicherman v. Korean Air Lines", at: "516 F.3d 1237 (11th Cir. 2008)", page: "1237", real: "Miccosukee Tribe v. United States", realAt: "516 F.3d 1235 (11th Cir. 2008)", off: "There is a real Zicherman, at 516 U.S. 217. It’s a Supreme Court decision from 1996, and it says nothing about the point it was cited for." },
] as const;

const Blank = ({ h, w, className }: { h: number; w: number; className?: string }) => <span aria-hidden="true" className={clsx("spine", className)} style={{ height: h, width: w }} />;

/** Take a volume down and see what's really printed on the page the brief cited. */
export function Volumes() {
  const [i, open] = useState(0);
  const v = VOLUMES[i]!;
  return (
    <figure aria-labelledby="volumes-title" className="overflow-hidden rounded-xl bg-white shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_30px_60px_-40px_rgb(10_34_120/0.5)]">
      <div className="bg-[#1351d6] pt-7 sm:pt-9">
        <p id="volumes-title" className="px-5 text-center text-[19px] leading-snug font-medium tracking-[-0.02em] text-white sm:text-[22px]">
          Take down the volume. What&rsquo;s on the page?
        </p>
        <div role="group" aria-label="Volumes the brief cited" className="shelf mt-7 h-[186px] px-3">
          <Blank h={148} w={34} className="max-sm:hidden" />
          <Blank h={154} w={40} className="max-sm:hidden" />
          <Blank h={146} w={30} className="max-lg:hidden" />
          {VOLUMES.map((x, k) => (
            <button key={x.book} type="button" aria-pressed={k === i} onClick={() => open(k)} className="spine flex w-[74px] items-center justify-center px-1.5 text-center font-serif text-[15px] leading-[1.2] font-semibold text-[#14305f] sm:w-[88px] sm:text-[17px]" style={{ height: k === i ? 180 : 152 }}>
              {x.book}
            </button>
          ))}
          <Blank h={150} w={32} className="max-lg:hidden" />
          <Blank h={146} w={42} className="max-sm:hidden" />
          <Blank h={154} w={34} className="max-sm:hidden" />
        </div>
      </div>
      <div aria-live="polite" className="grid sm:grid-cols-2">
        <div className="px-6 py-7 sm:px-9 sm:py-9">
          <p className="text-[14.5px] text-ink-2">What the brief cited</p>
          <p className="mt-2 font-serif text-[21px] leading-[1.3] text-ink italic line-through decoration-[#d6455a] decoration-2 sm:text-[24px]">{v.cited}</p>
          <p className="mt-1.5 font-serif text-[16px] text-ink-2">{v.at}</p>
        </div>
        <div className="border-line-strong px-6 py-7 max-sm:border-t sm:border-l sm:px-9 sm:py-9">
          <p className="text-[14.5px] text-ink-2">The case at page {v.page}</p>
          <p className="mt-2 font-serif text-[21px] leading-[1.3] text-ink italic sm:text-[24px]">{v.real}</p>
          <p className="mt-1.5 font-serif text-[16px] text-ink-2">{v.realAt}</p>
        </div>
        <p className="border-t border-line-strong px-6 py-5 text-[16px] leading-[1.55] text-ink sm:col-span-2 sm:min-h-[90px] sm:px-9">{v.off}</p>
      </div>
      <figcaption className="px-6 pb-6 text-[14px] text-muted sm:px-9">From the court&rsquo;s own findings, pages 11 to 14 of the order.</figcaption>
    </figure>
  );
}
