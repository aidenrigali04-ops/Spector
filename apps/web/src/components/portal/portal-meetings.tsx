"use client";

import { addDays, calendarDate, clockLabel, timeRange, yearDate, zoneLabel, zonedParts, zonedTime } from "@spector/core";
import { lengthLabel } from "@spector/core/meetings";
import { lastOpen } from "@spector/core/portal";
import { clsx } from "clsx";
import type { PortalAsk, PortalFirm } from "@/server/portal/client";
import type { PortalMeeting } from "@/server/portal/meetings";
import { BRAND_LINK, firmButtonClass, MUTED, outlineButtonClass, quietButtonClass } from "./firm-page";
import { PortalFrame } from "./portal-frame";
import { BackToPortal, Earlier, NewChip, SectionTitle, Update } from "./portal-parts";
import { useSeen } from "./seen";

/*
 * The meetings a firm shows its client (Meetings redesign R4): on the portal's first page, the ones to come with a way
 * to join and to keep the date, then the ones that were, each with its recap on a page of its own. Times are on the
 * firm's clock, named, since nothing says where a client is.
 */

const placeOf = (address: string, m: PortalMeeting) => `/portal/${address}/meetings/${m.id}`;
const hasRecap = (m: PortalMeeting) => m.recaps.some((r) => r.after);
/** Still to come, or on: until its time is up, since a call is joined late as well as early. */
const isToCome = (m: PortalMeeting, now: string) => m.state === "scheduled" && Date.parse(m.ends_at) > Date.parse(now);
/** Its date can go in their calendar until it begins. */
const isAhead = (m: PortalMeeting, now: string) => Date.parse(m.starts_at) > Date.parse(now);
/** Who the latest thing they were told is from, and which it is. */
const toldBy = (m: PortalMeeting, firm: PortalFirm) => `${hasRecap(m) ? "Recap from" : "From"} ${m.recaps[0]!.by ?? firm.firm}`;

/** The day it's on, or begins: "Dec 28", with the year when it isn't this one. */
const dayOf = (m: PortalMeeting, now: string, timeZone: string) => yearDate(m.days ? noon(m.days.from, timeZone) : new Date(m.starts_at), new Date(now), timeZone);
/** A moment in a day, to name the day by. */
const noon = (date: string, timeZone: string) => new Date(zonedTime(date, "12:00", timeZone));

/** "Mon, Dec 28 · 10 – 10:30 AM EST", the days alone when it's all day, and both days when it ends on another. */
function when(m: PortalMeeting, now: string, timeZone: string): string {
  const day = (at: Date) => `${at.toLocaleDateString("en-US", { weekday: "short", timeZone })}, ${yearDate(at, new Date(now), timeZone)}`;
  if (m.days) {
    const last = addDays(m.days.to, -1);
    const first = day(noon(m.days.from, timeZone));
    return last > m.days.from ? `${first} – ${day(noon(last, timeZone))}` : first;
  }
  const [from, to] = [new Date(m.starts_at), new Date(m.ends_at)];
  const zone = zoneLabel(zonedParts(from, timeZone).date, timeZone);
  if (sameDay(m, timeZone)) return `${day(from)} · ${timeRange(m.starts_at, m.ends_at, timeZone)} ${zone}`;
  const clock = (at: Date) => {
    const [h, min] = zonedParts(at, timeZone).time.split(":").map(Number) as [number, number];
    return clockLabel(h * 60 + min);
  };
  return `${day(from)}, ${clock(from)} – ${day(to)}, ${clock(to)} ${zone}`;
}
/** Ending at midnight, it ends on its own day. */
const sameDay = (m: PortalMeeting, timeZone: string) => zonedParts(new Date(m.starts_at), timeZone).date === zonedParts(new Date(Date.parse(m.ends_at) - 1), timeZone).date;
/** How long it is, when that's a matter of hours. */
const length = (m: PortalMeeting, timeZone: string) => (m.days ? "All day" : sameDay(m, timeZone) ? lengthLabel(m.starts_at, m.ends_at) : null);

const isNew = (m: PortalMeeting) => m.recaps.some((r) => !r.seen);
/** What it says on the way in to a call. */
const joinSaid = (m: PortalMeeting) => (m.service && m.service !== "Video call" ? `Join on ${m.service}` : "Join the call");
const said = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(" · ");

/** The ones that were, shown before the rest are folded away: who acts for them stands under these. */
const SHOWN = 2;
const ROW = "border-b border-[#dfe3ea] py-4.5";

/**
 * The first page's part. Nothing when the firm shows none. It stands in a narrow column beside the updates, or has the
 * width to itself when there are none, so it goes by its own width and not the screen's. `clientName`: whose it is, for
 * someone with several.
 */
export function PortalMeetings({
  address,
  firm,
  meetings,
  now,
  clientName,
}: {
  address: string;
  firm: PortalFirm;
  meetings: PortalMeeting[];
  now: string;
  clientName: ((id: string) => string | null) | null;
}) {
  if (!meetings.length) return null;
  // The next one first; then the latest first, as they come.
  const next = meetings.filter((m) => isToCome(m, now)).reverse();
  const were = meetings.filter((m) => !isToCome(m, now));
  // One with something new to read is never folded away.
  const shown = were.filter((m, i) => i < SHOWN || isNew(m));
  const folded = were.filter((m) => !shown.includes(m));
  const past = (m: PortalMeeting) => (
    <li key={m.id} className={ROW}>
      <div className="flex items-start justify-between gap-4">
        <h3 className="min-w-0 text-[17px] leading-snug font-semibold break-words">{m.title}</h3>
        {m.recaps.length ? (
          <a href={placeOf(address, m)} aria-label={`Read about ${m.title}`} className={clsx("-my-2.5 inline-flex min-h-11 shrink-0 items-center", BRAND_LINK)}>
            Read
          </a>
        ) : null}
      </div>
      <p className={clsx("mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1", MUTED)}>
        <span className="min-w-0 break-words">
          {said(clientName?.(m.client_id), dayOf(m, now, firm.time_zone), m.state === "canceled" ? "Canceled" : hasRecap(m) ? toldBy(m, firm) : `With ${m.with}`)}
        </span>
        {isNew(m) ? <NewChip /> : null}
      </p>
    </li>
  );
  return (
    <section id="meetings" aria-labelledby="meetings-title" className="@container min-w-0 scroll-mt-8">
      <h2 id="meetings-title" className="text-lg leading-snug font-semibold lg:pt-1.5 @lg:text-[clamp(24px,2.4vw,28px)] @lg:leading-tight @lg:tracking-[-0.015em]">
        Meetings
      </h2>
      {/* The line is level with the one under the updates' first heading. */}
      <div className="mt-4 border-t-2 border-[var(--brand)] lg:mt-6 @lg:mt-5">
        {next.length ? (
          <ul>
            {next.map((m) => (
              <li key={m.id} className={ROW}>
                <h3 className="text-lg leading-snug font-semibold break-words">{m.title}</h3>
                <p className="mt-1">{when(m, now, firm.time_zone)}</p>
                <p className={clsx("mt-0.5 break-words", MUTED)}>{said(clientName?.(m.client_id), m.how, m.location, `With ${m.with}`)}</p>
                <div className="mt-3 flex flex-col gap-x-5 gap-y-1 @lg:flex-row @lg:flex-wrap @lg:items-center">
                  {m.video_url ? (
                    <a href={m.video_url} target="_blank" rel="noopener noreferrer" aria-label={`${joinSaid(m)}: ${m.title}`} className={outlineButtonClass()}>
                      {joinSaid(m)}
                    </a>
                  ) : null}
                  {m.recaps.length ? (
                    <span className="flex items-center gap-2">
                      <a href={placeOf(address, m)} aria-label={`${toldBy(m, firm)}: ${m.title}`} className={clsx("inline-flex min-h-11 w-fit items-center", BRAND_LINK)}>
                        {toldBy(m, firm)}
                      </a>
                      {isNew(m) ? <NewChip /> : null}
                    </span>
                  ) : null}
                  {isAhead(m, now) ? (
                    <a href={`${placeOf(address, m)}/calendar`} aria-label={`Add to my calendar: ${m.title}`} className={clsx("inline-flex min-h-11 w-fit items-center", BRAND_LINK)}>
                      Add to my calendar
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {shown.length ? <ul>{shown.map(past)}</ul> : null}
        {folded.length ? (
          <Earlier said={folded.length === 1 ? "1 earlier meeting" : `${folded.length} earlier meetings`}>
            <ul className="border-t border-[#dfe3ea]">{folded.map(past)}</ul>
          </Earlier>
        ) : null}
      </div>
    </section>
  );
}

/** One meeting: when it is or was, what the firm said about it, and what it still needs. */
export function PortalMeetingView({
  address,
  firm,
  meeting: m,
  asked,
  now,
}: {
  address: string;
  firm: PortalFirm;
  meeting: PortalMeeting;
  /** What they're asked for on its matter. */
  asked: PortalAsk[];
  now: string;
}) {
  const page = useSeen(address, m.recaps);
  const toCome = isToCome(m, now);
  return (
    <PortalFrame ref={page} firm={firm} right={<BackToPortal address={address} />}>
      <div className="flex flex-col gap-x-18 gap-y-10 lg:flex-row lg:items-start">
        <div className="min-w-0 lg:w-[340px] lg:shrink-0">
          <p className="mb-3 font-semibold text-[var(--brand-soft-text)]">{said(m.state === "canceled" && "Canceled", when(m, now, firm.time_zone))}</p>
          <h1 className="text-[clamp(30px,3.6vw,42px)] leading-[1.1] font-semibold tracking-[-0.02em] text-balance break-words">{m.title}</h1>
          {m.matter ? <p className="mt-3 text-lg leading-snug break-words text-[#3d4556]">{m.matter.name}</p> : null}
          <p className="mt-3 text-[17px] leading-relaxed break-words text-[#3d4556]">{said(m.how, length(m, firm.time_zone), `With ${m.with}`)}</p>
          {m.location && toCome ? <p className="text-[17px] leading-relaxed break-words text-[#3d4556]">{m.location}</p> : null}
          {toCome && (m.video_url || isAhead(m, now)) ? (
            <div className="mt-7 flex gap-3 max-sm:flex-col sm:flex-wrap">
              {m.video_url ? (
                <a href={m.video_url} target="_blank" rel="noopener noreferrer" className={firmButtonClass("lg:w-full")}>
                  {joinSaid(m)}
                </a>
              ) : null}
              {isAhead(m, now) ? (
                <a href={`${placeOf(address, m)}/calendar`} className={quietButtonClass("lg:w-full")}>
                  Add to my calendar
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-12">
          <p className="rounded-lg bg-[var(--brand-soft)] px-5 py-4 leading-relaxed text-pretty sm:px-7">Privileged and confidential: this is between you and your lawyers. Please don&apos;t forward it.</p>

          {m.recaps.length ? (
            <section aria-labelledby="recap">
              <SectionTitle id="recap">{hasRecap(m) ? "Recap" : "Before the meeting"}</SectionTitle>
              <ul className="mt-5 border-t-2 border-[var(--brand)]">
                {m.recaps.map((r, i) => (
                  <li key={r.id} className="border-b border-[#dfe3ea]">
                    <Update update={r} by={r.by} date={yearDate(new Date(r.sent_at), new Date(now), firm.time_zone)} latest={!i} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {asked.length ? (
            <section aria-labelledby="needs-you">
              <SectionTitle id="needs-you">What we need from you</SectionTitle>
              <ul className="mt-5 border-t-2 border-[var(--brand)]">
                {asked.map((r) => (
                  <li key={r.id} className={clsx(ROW, "flex gap-x-6 gap-y-3.5 max-sm:flex-col sm:items-center")}>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg leading-snug font-semibold break-words">{r.what}</h3>
                      <p className={clsx("mt-0.5", MUTED)}>{`Open until ${calendarDate(lastOpen(r.open_until), firm.time_zone)}`}</p>
                    </div>
                    <a href={`/portal/${address}/requests/${r.id}`} aria-label={`${r.wants === "file" ? "Add it" : "Answer"}: ${r.what}`} className={outlineButtonClass("shrink-0")}>
                      {r.wants === "file" ? "Add it" : "Answer"}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className={clsx("text-[15px] leading-6", MUTED)}>You see what your lawyers share with you here. Their own notes stay with the firm.</p>
        </div>
      </div>
    </PortalFrame>
  );
}
