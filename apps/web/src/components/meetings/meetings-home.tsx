"use client";

import { dayIn, groupByDay, lengthLabel, QUICK_NOTES, type MeetingsFolder, type QuickNoteKind } from "@spector/core/meetings";
import { longDay, shortDay, timeRange } from "@spector/core";
import { ArrowUp, CalendarDays, ChevronDown, FileText, Lock, Phone, Plus, Users, Video } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { openMeetingForEvent, startQuickNote } from "@/app/(paper)/(app)/meetings/actions";
import { ProductLogo } from "@/components/brand/logos";
import { useShell } from "@/components/shell/shell-context";
import { Badge, Button, buttonClass, EmptyState, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ComingUp, HomeMeeting, MeetingsHomeData } from "@/server/meetings/home";
import { MeetingsSidebar, PhoneFolders } from "./meetings-sidebar";

/*
 * The Meetings home (redesign R1), Spector's take on Granola's, for lawyers: Coming up from the person's calendar,
 * each with Take notes, then the meetings that have happened by day (how each happened, its people and matter, a
 * lock when its notes are private, and Needs review once its time has passed), and an Ask bar that opens Chat. A
 * folder or a search lists its meetings the same way. No transcription, live AI or Zoom yet, so nothing here
 * offers them.
 */
export function MeetingsHome({ data, folder, q }: { data: MeetingsHomeData; folder: MeetingsFolder; q: string }) {
  const { timeZone } = data;
  const home = folder.kind === "home" && q === "";
  const title = q ? `Results for “${q}”` : home ? "Coming up" : folderTitle(folder, data.matter?.name);
  const groups = groupByDay(data.meetings, timeZone);
  return (
    <div className="flex min-h-0 flex-1">
      <MeetingsSidebar folder={folder} q={q} matters={data.folders.matters} unfiled={data.folders.unfiled} />
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[780px] px-4 pt-5 pb-32 md:px-10 md:pt-7">
            <PhoneFolders folder={folder} q={q} unfiled={data.folders.unfiled} />
            <header className="flex items-center gap-3">
              <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight text-ink">{title}</h1>
              <QuickNote />
            </header>
            {home ? <ComingUpCard items={data.comingUp} timeZone={timeZone} /> : null}
            {groups.length === 0 ? (
              home ? null : (
                <div className="mt-6 rounded-lg border border-dashed border-line">
                  <EmptyState art={<ProductLogo product="meetings" size={40} />} title={q ? "No meetings match." : "Nothing here yet."}>
                    {q ? "Search looks through meeting titles and the notes you can read." : folderEmpty(folder)}
                  </EmptyState>
                </div>
              )
            ) : (
              <div className={home ? "mt-8" : "mt-4"}>
                {groups.map((g) => (
                  <section key={g.date} aria-labelledby={`day-${g.date}`} className="mt-5 first:mt-0">
                    <h2 id={`day-${g.date}`} className="text-[13px] font-semibold text-muted">
                      {dayHeading(g.date, timeZone)}
                    </h2>
                    <ul className="mt-1">
                      {g.meetings.map((m) => (
                        <li key={m.id}>
                          <MeetingLine meeting={m} timeZone={timeZone} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
                {data.more ? <p className="mt-6 text-sm text-muted">Showing the latest 100. Search to find older meetings.</p> : null}
              </div>
            )}
          </div>
        </div>
        <AskBar />
      </div>
    </div>
  );
}

function folderTitle(folder: MeetingsFolder, matterName: string | undefined): string {
  if (folder.kind === "shared") return "Shared with me";
  if (folder.kind === "mine") return "My notes";
  if (folder.kind === "unfiled") return "Not filed";
  if (folder.kind === "matter") return matterName ?? "Matter";
  return "Meetings";
}

function folderEmpty(folder: MeetingsFolder): string {
  if (folder.kind === "shared") return "Meetings your colleagues run, on matters you can open, show here.";
  if (folder.kind === "mine") return "Meetings you run or take notes in show here.";
  if (folder.kind === "unfiled") return "Every meeting is filed to a matter.";
  if (folder.kind === "matter") return "No meetings are filed to this matter, or you can't open it.";
  return "";
}

/** "Today", "Yesterday", a coming day in full, else "Fri, Dec 18". */
function dayHeading(date: string, timeZone: string): string {
  const today = dayIn(new Date(), timeZone);
  if (date === today) return "Today";
  if (date === dayIn(new Date(Date.now() - 86_400_000), timeZone)) return "Yesterday";
  return date > today ? longDay(date) : shortDay(date);
}

// ───────────────────────────── Coming up ─────────────────────────────

function ComingUpCard({ items, timeZone }: { items: ComingUp[]; timeZone: string }) {
  const days = groupByDay(items, timeZone);
  const next = items[0]?.key;
  return (
    <section aria-label="Coming up" className="mt-4 rounded-xl border border-line px-5 py-1.5">
      {days.length === 0 ? (
        <p className="py-4 text-sm text-muted">
          Nothing on your calendar in the next four weeks.{" "}
          <Link href="/calendar" className="text-cta-ink underline-offset-2 hover:underline">
            Open Calendar
          </Link>
        </p>
      ) : (
        days.map((d) => (
          <div key={d.date} className="flex gap-5 border-b border-line py-3.5 last:border-b-0">
            <DayStamp date={d.date} />
            <ul className="flex min-w-0 flex-1 flex-col gap-3.5">
              {d.meetings.map((item) => (
                <li key={item.key}>
                  <ComingUpLine item={item} timeZone={timeZone} next={item.key === next} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The big date beside a day's meetings: "22 Dec Tue". */
function DayStamp({ date }: { date: string }) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return (
    <p className="flex w-16 shrink-0 items-baseline gap-1.5">
      <span className="sr-only">{longDay(date)}</span>
      <span aria-hidden className="text-[26px] leading-none font-medium text-ink tabular-nums">
        {d}
      </span>
      <span aria-hidden className="text-xs leading-[15px] text-muted">
        {MONTHS[m - 1]}
        <br />
        {WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}
      </span>
    </p>
  );
}

/** One thing coming up. The soonest gets the blue button; the rest a quieter one, so the next step stands out. */
function ComingUpLine({ item, timeZone, next }: { item: ComingUp; timeZone: string; next: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const detail = [timeRange(item.startsAt, item.endsAt, timeZone), item.how, item.kind].filter(Boolean).join(" · ");
  const takeNotes = () =>
    start(async () => {
      const r = await openMeetingForEvent(item.event!.id, item.event!.occurrence);
      if (r.ok) router.push(`/meetings/${r.id}`);
      else notify(r.message);
    });
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className={cn("w-[3px] self-stretch rounded-full", item.event ? "bg-cta" : "bg-line")} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-ink">{item.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted">
          <span>{detail}</span>
          {item.matter ? <Badge tone="blue">{item.matter.name}</Badge> : item.client ? <Badge tone="neutral">{item.client.name}</Badge> : null}
        </p>
      </div>
      {item.meetingId ? (
        <Link href={`/meetings/${item.meetingId}`} className={buttonClass("secondary", "sm")} aria-label={`Open notes: ${item.title}`}>
          Open notes
        </Link>
      ) : (
        <Button size="sm" variant={next ? "primary" : "secondary"} onClick={takeNotes} disabled={pending} aria-label={`Take notes: ${item.title}`}>
          Take notes
        </Button>
      )}
    </div>
  );
}

// ───────────────────────────── the list ─────────────────────────────

function MeetingLine({ meeting: m, timeZone }: { meeting: HomeMeeting; timeZone: string }) {
  const extra = m.peopleCount - m.people.length;
  const people = m.people.length ? m.people.join(", ") + (extra > 0 ? ` +${extra}` : "") : null;
  const detail = [m.how, lengthLabel(m.startsAt, m.endsAt), people, m.matter?.name ?? m.client?.name ?? "Not filed"].filter(Boolean).join(" · ");
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(m.startsAt));
  return (
    <Link
      href={`/meetings/${m.id}`}
      className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta"
    >
      <MediumIcon how={m.how} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">{m.title}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">{detail}</span>
      </span>
      {m.state === "canceled" ? <Badge tone="neutral">Canceled</Badge> : null}
      {m.needsReview ? <span className="shrink-0 text-xs text-warn">Needs review</span> : null}
      {m.privateOnly ? <Lock role="img" aria-label="Private notes only" className="size-3.5 shrink-0 text-muted" /> : null}
      <span className="hidden w-[72px] shrink-0 text-right text-[13px] text-muted tabular-nums sm:block">{time}</span>
    </Link>
  );
}

function MediumIcon({ how }: { how: string | null }) {
  const [Icon, blue] = how === "Phone" ? [Phone, false] : how === "In person" ? [Users, false] : how ? [Video, true] : [FileText, false];
  return (
    <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-lg", blue ? "bg-cta-soft text-cta-ink" : "bg-surface text-muted")}>
      <Icon className="size-4" />
    </span>
  );
}

// ───────────────────────────── Quick note and Ask ─────────────────────────────

/** Quick note starts a meeting now and opens it; its menu starts a phone call or an in-person meeting, or plans one. */
function QuickNote() {
  const router = useRouter();
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const go = (kind: QuickNoteKind) =>
    start(async () => {
      const r = await startQuickNote(kind);
      if (r.ok) router.push(`/meetings/${r.id}`);
      else notify(r.message);
    });
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-line">
      <button
        type="button"
        onClick={() => go("note")}
        disabled={pending}
        className="inline-flex h-9 items-center gap-1.5 px-3 text-sm font-medium text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-inset disabled:opacity-60"
      >
        <Plus aria-hidden className="size-4" />
        {QUICK_NOTES.note.label}
      </button>
      <Menu>
        <MenuTrigger
          aria-label="More ways to start"
          disabled={pending}
          className="grid w-9 place-items-center border-l border-line text-muted outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-inset"
        >
          <ChevronDown aria-hidden className="size-4" />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => go("phone")}>
            <Phone aria-hidden />
            {QUICK_NOTES.phone.label}
          </MenuItem>
          <MenuItem onSelect={() => go("in_person")}>
            <Users aria-hidden />
            {QUICK_NOTES.in_person.label}
          </MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => router.push("/meetings/new")}>
            <CalendarDays aria-hidden />
            Plan one for later
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

/** The Ask bar: what's typed opens in Chat, ready to send. */
function AskBar() {
  const { startChat } = useShell();
  const [text, setText] = useState("");
  return (
    <form
      className="absolute inset-x-4 bottom-4 mx-auto flex max-w-[700px] items-center gap-2 rounded-full border border-line bg-paper py-1.5 pr-1.5 pl-5 shadow-float md:inset-x-10 md:bottom-5"
      onSubmit={(e) => {
        e.preventDefault();
        startChat(text.trim());
        setText("");
      }}
    >
      <input
        aria-label="Ask Spector"
        placeholder="Ask Spector anything"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={4000}
        className="h-10 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
      />
      <button
        type="submit"
        aria-label="Open in Chat"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-cta text-cta-fg outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2"
      >
        <ArrowUp aria-hidden className="size-4" />
      </button>
    </form>
  );
}
