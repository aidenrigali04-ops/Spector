"use client";

import { useState } from "react";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { PRICE } from "../links";

/** A working month: 20 days of 8 hours, each a square. The price fills as much of it as it takes to earn. */
const DAYS = 20;
const HOURS = 8;

const clock = (minutes: number) => {
  const at = 9 * 60 + minutes;
  const h = Math.floor(at / 60);
  return `${h > 12 ? h - 12 : h}:${String(at % 60).padStart(2, "0")}`;
};

const inWords = (minutes: number) => {
  if (minutes < 60) return `${minutes} minutes`;
  const over = minutes - 60;
  return over === 0 ? "an hour" : `an hour and ${over} ${over === 1 ? "minute" : "minutes"}`;
};

export function PaidFor() {
  const [rate, setRate] = useState(350);
  const minutes = Math.ceil((PRICE / rate) * 60);
  const long = inWords(minutes);
  return (
    <section aria-labelledby="paid-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-14">
          <div>
            <h2 id="paid-title" className={H2}>
              Paid for by <span className="tabular-nums">{clock(minutes)}</span> <br className="max-sm:hidden" />
              <Soft>on the first morning.</Soft>
            </h2>
            <p className={`${LEDE} mt-4 max-w-[46ch]`}>
              At ${rate} an hour, ${PRICE} is {long} of your billed time. Each square is an hour of the month, and you keep the rest.
            </p>
          </div>
          <div className="w-full lg:w-[360px] lg:shrink-0 lg:pb-1">
            <div className="flex items-baseline justify-between">
              <label htmlFor="rate" className="text-[15px] text-ink-2">
                Your hourly rate
              </label>
              <span aria-hidden="true" className="text-[28px] leading-none font-medium tracking-[-0.045em] text-ink tabular-nums">
                ${rate}
              </span>
            </div>
            <input
              id="rate"
              type="range"
              min={100}
              max={1000}
              step={25}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
              aria-valuetext={`$${rate} an hour: paid for in ${long}`}
              className="scrub mt-2"
            />
          </div>
        </div>
        <div aria-hidden="true" className="mt-10 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 md:mt-12 md:gap-x-4">
          <div className="flex flex-col justify-between py-0.5 text-right text-[12px] leading-none text-muted md:text-[13px]">
            <span>9 AM</span>
            <span>5 PM</span>
          </div>
          <div className="month h-[196px] sm:h-[280px] md:h-[336px]">
            {Array.from({ length: DAYS * HOURS }, (_, i) => {
              const filled = Math.min(1, Math.max(0, minutes / 60 - i));
              return (
                <span key={i} className="relative overflow-hidden rounded-[3px] bg-[#e2e9f5] md:rounded-[5px]">
                  {filled > 0 ? <span className="absolute inset-x-0 top-0 bg-cta transition-[height] duration-200 motion-reduce:transition-none" style={{ height: `${filled * 100}%` }} /> : null}
                </span>
              );
            })}
          </div>
          <span />
          <p className="mt-3 flex justify-between text-[12px] text-muted md:text-[13px]">
            <span>Day 1</span>
            <span>Day {DAYS}</span>
          </p>
        </div>
      </Shell>
    </section>
  );
}
