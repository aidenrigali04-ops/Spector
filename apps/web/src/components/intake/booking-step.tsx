"use client";

import { longDay, shortDay, timeRange, zoneCity, zonedParts } from "@spector/core";
import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { bookTime, loadBooking } from "@/app/(paper)/(intake)/intake/[address]/actions";
import type { Booked, BookingOptions } from "@/server/intake";
import type { PortalFirm } from "@/server/portal/client";
import { BRAND_LINK, FirmAlert, FirmButton, MUTED } from "../portal/firm-page";
import { dialled } from "../portal/phone";
import { IntakeFrame, PICK, STEPS } from "./intake-frame";

/*
 * After the intake form is sent: a time to talk, then what happens next. Booking a consultation (Phase 3, Slice 2), the
 * inquirer sees only open times, on the attorney's clock, from their hours and free of what they're busy with: never
 * what the attorney is doing. A time is booked once; one taken a moment ago is refused and the times are read again.
 * The booking is the inquirer's alone: the key is a cookie for this form's address, good for seven days and for one
 * booking.
 */

const BOOK_ERROR = {
  taken: "Someone booked that time a moment ago. Pick another.",
  link: "This booking has run out. The firm will be in touch to find a time.",
  booked: "A consultation is already booked for this message.",
  unavailable: "The time couldn't be booked just now. Please try again.",
} as const;

/** "9:00 AM", "10:30 AM" on `timeZone`'s clock: minutes always shown, so a grid of times lines up. */
function clock(at: string, timeZone: string): string {
  const [h, m] = zonedParts(new Date(at), timeZone).time.split(":").map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const day = (at: string, timeZone: string): string => zonedParts(new Date(at), timeZone).date;

/** "Tue, Dec 22", in its three parts. */
function dayParts(date: string): { weekday: string; month: string; number: string } {
  const [weekday, rest] = shortDay(date).split(", ") as [string, string];
  const [month, number] = rest.split(" ") as [string, string];
  return { weekday, month, number };
}

export function AfterSending({
  address,
  firm,
  phone,
  thanks,
  of = STEPS,
  next = `${firm.firm} checks that it can take your case, then someone gets in touch using the details you gave.`,
}: {
  address: string;
  firm: PortalFirm;
  phone: string | null;
  thanks: string;
  /** How many steps the form had, this one with them. */
  of?: number;
  /** What the firm does now. */
  next?: string;
}) {
  // undefined while reading; null when there's nothing to book (no key, or it ran out).
  const [options, setOptions] = useState<BookingOptions | null | undefined>(undefined);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [skipped, setSkipped] = useState(false);

  const read = async () => {
    const got = await loadBooking(address).catch(() => null);
    setOptions(got);
    setPicked(null);
    setPickedDay((d) => (got?.days.some((x) => x.day === d) ? d : (got?.days[0]?.day ?? null)));
  };

  useEffect(() => {
    let live = true;
    void loadBooking(address)
      .catch(() => null)
      .then((got) => {
        if (!live) return;
        setOptions(got);
        setPickedDay(got?.days[0]?.day ?? null);
      });
    return () => {
      live = false;
    };
  }, [address]);

  const book = async () => {
    if (!picked || booking) return;
    setBooking(true);
    setError(null);
    const result = await bookTime(address, picked).catch(() => ({ ok: false as const, error: "unavailable" as const }));
    setBooking(false);
    if (result.ok) {
      setBooked(result.booked);
      return;
    }
    setError(BOOK_ERROR[result.error]);
    if (result.error === "taken" || result.error === "booked") await read();
    if (result.error === "link") setOptions(null);
  };

  if (options === undefined) {
    return (
      <IntakeFrame firm={firm} step={of} of={of} at="reading" arrived title={thanks} said={`${firm.firm} has your message.`}>
        <p aria-busy="true" className={clsx("flex items-center gap-2.5 text-[17px]", MUTED)}>
          <Loader2 aria-hidden className="size-5 animate-spin" />
          Finding open times…
        </p>
      </IntakeFrame>
    );
  }

  const done = booked ?? options?.booked ?? null;
  if (done) {
    const on = day(done.startsAt, done.timeZone);
    const { weekday, month, number } = dayParts(on);
    return (
      <IntakeFrame firm={firm} step={null} at="booked" arrived title="You're booked" said="The firm will contact you before then with how you'll meet.">
        <div data-booked className="flex flex-wrap items-center gap-x-9 gap-y-6">
          <div aria-hidden className="w-[132px] shrink-0 overflow-hidden rounded-lg bg-[var(--brand-soft)] text-center leading-tight">
            <p className="bg-[var(--brand)] py-2 text-[17px] font-semibold text-[var(--brand-on)]">{month}</p>
            <p className="pt-2.5 text-[60px] leading-[1.1] font-semibold text-[var(--brand-soft-text)]">{number}</p>
            <p className="pb-3 text-[17px]">{weekday}</p>
          </div>
          <div className="min-w-0 flex-[1_1_300px]">
            <h2 className="text-[clamp(24px,3vw,30px)] leading-[1.15] font-semibold tracking-[-0.015em] text-balance">
              {longDay(on)}, {timeRange(done.startsAt, done.endsAt, done.timeZone)}
            </h2>
            <p className={clsx("mt-2 text-lg", MUTED)}>{zoneCity(done.timeZone)} time</p>
          </div>
        </div>
        <Call phone={phone} className="mt-7 border-t border-[#dfe3ea] pt-6" />
      </IntakeFrame>
    );
  }

  if (!options || skipped || options.days.length === 0) {
    return (
      <IntakeFrame firm={firm} step={null} at="next" arrived title={thanks} said={`${firm.firm} has your message.`}>
        <div className="flex flex-col gap-4">
          {error ? <FirmAlert>{error}</FirmAlert> : null}
          <h2 className="text-2xl leading-tight font-semibold tracking-[-0.015em]">What happens next</h2>
          <p className="max-w-[56ch] text-lg text-pretty">
            {next}
            {options && !skipped ? " No times are open in the next two weeks, so they'll find one with you." : null} You can close this page.
          </p>
          {options && skipped ? (
            <button type="button" onClick={() => setSkipped(false)} className={clsx("min-h-11 w-fit text-[17px]", BRAND_LINK)}>
              Pick a time after all
            </button>
          ) : null}
          <Call phone={phone} />
        </div>
      </IntakeFrame>
    );
  }

  const slots = options.days.find((d) => d.day === pickedDay)?.slots ?? [];
  return (
    <IntakeFrame
      firm={firm}
      step={of}
      of={of}
      at="pick"
      arrived
      title={`${thanks}. Pick a time to talk`}
      said={`${firm.firm} has your message. This is a ${options.minutes}-minute consultation, and times are in ${zoneCity(options.timeZone)} time.`}
    >
      <div className="flex flex-col gap-6">
        {/* A row to swipe on a phone, where two weeks would push the times off the screen. */}
        <div role="group" aria-label="Day" className="flex gap-2.5 max-sm:-mx-5 max-sm:snap-x max-sm:scroll-px-5 max-sm:overflow-x-auto max-sm:px-5 max-sm:py-1 sm:grid sm:grid-cols-5">
          {options.days.map((d) => {
            const { weekday, month, number } = dayParts(d.day);
            return (
              <button
                key={d.day}
                type="button"
                aria-pressed={d.day === pickedDay}
                onClick={() => {
                  setPickedDay(d.day);
                  setPicked(null);
                }}
                className={clsx(PICK, "flex shrink-0 snap-start flex-col items-center px-1 pt-2.5 pb-3 leading-tight max-sm:w-[84px]")}
              >
                <span className={clsx("font-normal", MUTED)}>{weekday}</span>
                <span className="text-[30px] leading-[1.15]">{number}</span>
                <span className={clsx("font-normal", MUTED)}>{month}</span>
              </button>
            );
          })}
        </div>
        <div role="group" aria-label={pickedDay ? `Times on ${longDay(pickedDay)}` : "Times"} className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2.5">
          {slots.map((s) => (
            <button key={s} type="button" aria-pressed={s === picked} onClick={() => setPicked(s)} className={clsx(PICK, "min-h-[54px] px-2 text-[17px] tabular-nums")}>
              {clock(s, options.timeZone)}
            </button>
          ))}
        </div>
        {error ? <FirmAlert>{error}</FirmAlert> : null}
      </div>
      <div className="mt-8 flex flex-wrap-reverse items-center justify-between gap-x-4 gap-y-2">
        <button type="button" onClick={() => setSkipped(true)} className={clsx("min-h-[54px] px-1 text-[17px]", BRAND_LINK)}>
          Skip this for now
        </button>
        <FirmButton type="button" busy={booking} aria-disabled={!picked || booking} onClick={() => void book()} className="ml-auto max-sm:w-full">
          {picked ? `Book ${shortDay(day(picked, options.timeZone))} at ${clock(picked, options.timeZone)}` : "Pick a time"}
        </FirmButton>
      </div>
    </IntakeFrame>
  );
}

/** The firm's own number, when it has one anyone can find. */
export function Call({ phone, ask = "Need to add something?", className }: { phone: string | null; ask?: string; className?: string }) {
  if (!phone) return null;
  return (
    <p className={clsx("text-lg", className)}>
      {ask} Call{" "}
      <a href={`tel:${dialled(phone)}`} className={clsx("whitespace-nowrap", BRAND_LINK)}>
        {phone}
      </a>
    </p>
  );
}
