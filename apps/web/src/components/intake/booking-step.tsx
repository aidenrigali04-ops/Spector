"use client";

import { longDay, shortDay, timeRange, zoneCity, zonedParts } from "@spector/core";
import { clsx } from "clsx";
import { CalendarCheck, CircleAlert, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { bookTime, loadBooking } from "@/app/(paper)/(intake)/intake/[address]/actions";
import type { Booked, BookingOptions } from "@/server/intake";

/*
 * Booking a consultation (Phase 3, Slice 2), after the intake form is sent. The inquirer sees only open times, on
 * the attorney's clock, from their hours and free of what they're busy with: never what the attorney is doing. A
 * time is booked once; one taken a moment ago is refused and the times are read again. The booking is the
 * inquirer's alone: the key is a cookie for this form's address, good for seven days and for one booking.
 */

const MUTED = "text-[#5d6575]";
const CARD = "mt-4 rounded-lg border border-[#e3e6ec] bg-white p-6 shadow-[0_1px_2px_rgb(14_20_34/0.06)]";
const PICK =
  "rounded-md border px-3 text-sm font-medium focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none aria-pressed:border-[var(--brand)] aria-pressed:bg-[var(--brand-soft)] aria-pressed:text-[#161a24]";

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

function day(at: string, timeZone: string): string {
  return zonedParts(new Date(at), timeZone).date;
}

export function BookingStep({ address }: { address: string }) {
  // undefined while reading; null when there's nothing to book (no key, or it ran out).
  const [options, setOptions] = useState<BookingOptions | null | undefined>(undefined);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);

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
      <section aria-busy="true" aria-label="Open times" className={CARD}>
        <p className={clsx("flex items-center gap-2 text-sm", MUTED)}>
          <Loader2 aria-hidden className="size-4 animate-spin" />
          Finding open times…
        </p>
      </section>
    );
  }

  const done = booked ?? options?.booked ?? null;
  if (done) {
    return (
      <section aria-labelledby="booked-title" aria-live="polite" className={CARD} data-booked>
        <CalendarCheck aria-hidden className="size-6 text-[var(--brand)]" />
        <h2 id="booked-title" className="mt-3 text-lg font-semibold">
          Your consultation is booked
        </h2>
        <p className="mt-1 text-base">
          {longDay(day(done.startsAt, done.timeZone))}, {timeRange(done.startsAt, done.endsAt, done.timeZone)}{" "}
          <span className={MUTED}>({zoneCity(done.timeZone)} time)</span>
        </p>
        <p className={clsx("mt-2 text-sm leading-6", MUTED)}>The firm will contact you before then with how you&apos;ll meet. Keep this page if you&apos;d like a note of the time.</p>
      </section>
    );
  }

  if (!options) {
    return error ? (
      <p role="alert" className="mt-4 flex items-start gap-2 rounded-md bg-[#fdf0f2] px-3 py-2.5 text-sm text-[#a3172f]">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        {error}
      </p>
    ) : null;
  }

  const zone = zoneCity(options.timeZone);
  const slots = options.days.find((d) => d.day === pickedDay)?.slots ?? [];
  return (
    <section aria-labelledby="book-title" className={CARD}>
      <h2 id="book-title" className="text-lg font-semibold">
        Book a consultation
      </h2>
      {options.days.length === 0 ? (
        <p className={clsx("mt-1.5 text-sm leading-6", MUTED)}>No times are open in the next two weeks. The firm will be in touch to find one.</p>
      ) : (
        <>
          <p className={clsx("mt-1.5 text-sm leading-6", MUTED)}>
            Pick a time for a {options.minutes}-minute consultation. Times are in {zone} time.
          </p>
          <div role="group" aria-label="Day" className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {options.days.map((d) => (
              <button
                key={d.day}
                type="button"
                aria-pressed={d.day === pickedDay}
                onClick={() => {
                  setPickedDay(d.day);
                  setPicked(null);
                }}
                className={clsx(PICK, "h-11 shrink-0 border-[#cfd4dc] bg-white")}
              >
                {shortDay(d.day)}
              </button>
            ))}
          </div>
          <div role="group" aria-label={pickedDay ? `Times on ${longDay(pickedDay)}` : "Times"} className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {slots.map((s) => (
              <button key={s} type="button" aria-pressed={s === picked} onClick={() => setPicked(s)} className={clsx(PICK, "h-11 border-[#cfd4dc] bg-white tabular-nums")}>
                {clock(s, options.timeZone)}
              </button>
            ))}
          </div>
          {error ? (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-md bg-[#fdf0f2] px-3 py-2.5 text-sm text-[#a3172f]">
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
          <button
            type="button"
            aria-disabled={!picked || booking}
            onClick={() => void book()}
            className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--brand)] px-4 text-base font-medium text-[var(--brand-on)] hover:bg-[var(--brand-hover)] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none aria-disabled:opacity-60 sm:w-auto"
          >
            {booking ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
            {picked ? `Book ${shortDay(day(picked, options.timeZone))} at ${clock(picked, options.timeZone)}` : "Pick a time"}
          </button>
        </>
      )}
    </section>
  );
}
