import { ChevronDown } from "lucide-react";
import { US_STATES } from "@spector/core";
import { siteButton } from "../buttons";
import { Shell } from "../heading";
import { Clouds } from "../sky";
import { aLawyer, type FindArea } from "./areas";
import { Folder } from "./folder";
import "./find.css";

/** What the page is for, one line to act on, and the folder. With a state, that's already chosen. */
export function FindHero({ area, state }: { area: FindArea; state?: { code: string; name: string } }) {
  const article = aLawyer(area).split(" ")[0];
  return (
    <section aria-labelledby="page-title" className="find-hero">
      <Clouds name="pricing" className="find-sky" />
      <Shell className="find-grid">
        <div className="text-white">
          <h1 id="page-title" className="text-[44px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[56px] lg:text-[60px] xl:text-[68px]">
            Find {article} <em className="font-serif font-normal tracking-[-0.03em]">{area.word}</em> lawyer{state ? ` in ${state.name}` : ""}
          </h1>
          <p className="mt-5 max-w-[30rem] text-[17px] leading-[1.55] text-balance text-white/95 md:text-[19px]">{area.lead}</p>
          <form action="/lawyers" role="search" aria-label={`Find ${aLawyer(area)}`} className="find-bar">
            <input type="hidden" name="area" value={area.id} />
            <label className="find-where">
              <span className="sr-only">Where your case is</span>
              <select name="state" defaultValue={state?.code ?? ""}>
                <option value="">Any state</option>
                {US_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
            <button type="submit" className={siteButton("primary", "h-12!")}>
              See {area.word} lawyers
            </button>
          </form>
        </div>
        <Folder area={area} />
      </Shell>
      <Clouds name="pricing-front" className="find-bank" />
    </section>
  );
}
