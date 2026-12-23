"use client";

import { clsx } from "clsx";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { clock, FORGOTTEN, levers, whole, type Lever } from "./hours";
import { useHoursPlan } from "./plan";

/** The same plan with one thing changed, and how much sooner each change ends the day. */
export function Sooner() {
  const [p] = useHoursPlan();
  const rows = levers(p);
  const most = Math.max(...rows.map((r) => r.saves));
  const say: Record<Lever["id"], { does: string; costs: string }> = {
    share: { does: `Bill ${p.share + 5}% of your day, up from ${p.share}%`, costs: "Fewer meetings, and somebody else for the admin." },
    target: { does: `Agree on ${whole(p.target - 100)} hours, down from ${whole(p.target)}`, costs: "One conversation, and sometimes part of a bonus." },
    notes: { does: `Write down ${FORGOTTEN} minutes a day you now forget`, costs: "Starting a timer before you pick up the phone." },
    saturday: { does: "Work one Saturday a month", costs: "Twelve Saturdays." },
    week: { does: `Take ${p.off - 1} ${p.off === 2 ? "week" : "weeks"} off, down from ${p.off}`, costs: "A week you’ll want in August." },
  };
  return (
    <section aria-labelledby="sooner-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="sooner-title" className={clsx(H2, "max-w-[17ch]")}>
            What gets you home sooner, <Soft>and what it costs.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Worked out from your numbers above, one change at a time. The longest bar is the one to try first.</p>
        </div>
        <ol className="mt-10 border-t border-line-strong md:mt-12">
          {rows.map(({ id, saves, leave }) => (
            <li key={id} className="grid gap-x-12 gap-y-3 border-b border-line-strong py-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center">
              <div>
                <h3 className="text-[21px] leading-[1.3] font-medium tracking-[-0.028em] text-ink">{say[id].does}</h3>
                <p className="mt-1 text-[16px] leading-[1.55] text-ink-2">{say[id].costs}</p>
              </div>
              <div className="flex items-center gap-4">
                <span aria-hidden="true" className="h-9 min-w-1 rounded-[3px] bg-cta transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${(saves / most) * 58}%` }} />
                <p className="shrink-0 text-[16px] leading-[1.35] text-ink">
                  <b className="block text-[19px] font-medium tracking-[-0.025em]">{Math.max(1, Math.round(saves))} minutes</b>
                  <span className="text-ink-2">home at {clock(leave)}</span>
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}
