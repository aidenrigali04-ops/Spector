"use client";

import { exactTime, findMentions, monthHeading } from "@spector/core";
import { money } from "@spector/core/agreements";
import { clsx } from "clsx";
import { CalendarDays, CircleCheck, FileSignature, Mail, Merge, Milestone, NotebookPen, Phone, PhoneIncoming, PhoneOutgoing, Pin, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useId, useState } from "react";
import type { Mentioned, RecordObject, RecordRef, TimelineItem, TimelineKind } from "@/server/crm/timeline";
import { Badge } from "../ui";
import { ActivityMenu, itemKey, useActivityActions } from "./log-sheets";
import { movesText } from "./merge-rows";


/** A marked note stays on its matter (Slice 8). */
const MARK_WORD = { offer: "Offer", medical: "Medical", strategy: "Strategy" } as const;
/*
 * What happened with a client, a person or a matter, as HubSpot's activity timeline: one card per
 * note, call, meeting, email thread, finished task, move between stages, merge or signed agreement, under
 * the month it happened in (the firm's months), newest first. The pinned note sits above the months.
 */

/** Whose timeline the cards are on: a call on a person's own timeline needn't say it was with them. */
export const TimelineSubject = createContext<RecordRef | null>(null);

/** Bodies longer than this start folded to three lines, with Show more. */
const LONG = 240;

const OUTCOME: Record<string, string> = {
  connected: "Connected",
  left_voicemail: "Left a voicemail",
  no_answer: "No answer",
  busy: "Busy",
  wrong_number: "Wrong number",
};

const minutes = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;

interface Described {
  Icon: LucideIcon;
  /** "Email from Jordan Park": what it was, and who. */
  what: string;
  who: string | null;
  title: React.ReactNode;
  body: string;
  /** Facts in words: "Outbound, connected, 15 minutes". */
  detail: string | null;
}

/** "by Rachel Lee", or "with Jordan Park by Rachel Lee" when it names someone other than whose timeline it is. */
function byWhom(item: TimelineItem & { by: string | null }, subject: RecordRef | null): string | null {
  const other = item.personName && !(subject?.object === "person" && subject.id === item.personId) ? item.personName : null;
  if (!other) return item.by && `by ${item.by}`;
  return item.by ? `with ${other} by ${item.by}` : `with ${other}`;
}

function describe(item: TimelineItem, subject: RecordRef | null): Described {
  switch (item.kind) {
    case "note":
      return { Icon: NotebookPen, what: "Note", who: item.by && `by ${item.by}`, title: item.title, body: item.body, detail: null };
    case "call": {
      const facts = [item.direction === "inbound" ? "Inbound" : item.direction === "outbound" ? "Outbound" : null, item.outcome ? OUTCOME[item.outcome] : null, item.durationMinutes ? minutes(item.durationMinutes) : null].filter(Boolean);
      return {
        Icon: item.direction === "inbound" ? PhoneIncoming : item.direction === "outbound" ? PhoneOutgoing : Phone,
        what: "Call",
        who: byWhom(item, subject),
        title: item.title,
        body: item.body,
        detail: facts.length ? facts.map((f, i) => (i ? f!.toLowerCase() : f)).join(", ") : null,
      };
    }
    case "meeting":
      return { Icon: CalendarDays, what: "Meeting", who: byWhom(item, subject), title: item.title, body: item.body, detail: item.durationMinutes ? minutes(item.durationMinutes) : null };
    case "email":
      return {
        Icon: Mail,
        what: "Email",
        who: item.lastFrom ? `from ${item.lastFrom}` : null,
        title: item.subject,
        // A preview of the latest message, as one paragraph; the thread itself opens in Messages.
        body: item.lastBody.replace(/\s+/g, " ").trim(),
        detail: item.messages > 1 ? `${item.messages} messages in the thread` : null,
      };
    case "task":
      return { Icon: CircleCheck, what: "Task completed", who: item.by && `by ${item.by}`, title: item.title, body: "", detail: null };
    case "stage":
      return {
        Icon: Milestone,
        what: item.to ? `Moved to ${item.to}` : "Moved to a stage since removed",
        who: item.by && `by ${item.by}`,
        // On a client's timeline, which of its matters moved; on the matter's own, it goes without saying.
        title: subject?.object === "matter" ? null : item.matterName || null,
        body: "",
        detail: item.from ? `From ${item.from}` : null,
      };
    case "merge": {
      const other = (
        <Link href={item.other.object === "client" ? `/clients/${item.other.id}` : `/clients/people/${item.other.id}`} className="rounded-sm text-cta-ink hover:underline">
          {item.other.name}
        </Link>
      );
      const moved = item.role === "kept" ? movesText(item.other.object, item.moved) : null;
      return {
        Icon: Merge,
        what: "Merged",
        who: item.by && `by ${item.by}`,
        title: item.role === "kept" ? <>{other} was merged into this record</> : <>Merged into {other}</>,
        body: "",
        detail: moved ? `Moved here: ${moved}` : null,
      };
    }
    case "session":
      return {
        Icon: CalendarDays,
        what: "Meeting",
        who: item.by && `run by ${item.by}`,
        title: item.title,
        body: "",
        detail: item.completed ? null : "Not marked as held",
      };
    case "agreement": {
      const value = money(item.valueCents, item.currency);
      return {
        Icon: FileSignature,
        // "Agreement signed by Ada Moss and Dana Okafor", as a task reads "Task completed by …"; who sent it
        // goes with its value underneath.
        what: "Agreement signed",
        who: item.signers.length ? `by ${andList(item.signers)}` : null,
        title: item.title,
        body: "",
        detail: [value || null, item.by ? `Sent by ${item.by}` : null].filter(Boolean).join(" · ") || null,
      };
    }
  }
}

/** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
function andList(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A body with its @mentions in blue, as HubSpot shows them. */
function WithMentions({ text, mentions }: { text: string; mentions: Mentioned[] }) {
  if (!mentions.length) return text;
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const m of findMentions(text, mentions)) {
    if (m.start > from) parts.push(text.slice(from, m.start));
    parts.push(
      <span key={m.start} data-mention={m.id} className="font-medium text-cta-ink">
        {text.slice(m.start, m.end)}
      </span>,
    );
    from = m.end;
  }
  parts.push(text.slice(from));
  return parts;
}

export function TimelineCard({ item, timeZone }: { item: TimelineItem; timeZone: string }) {
  const id = useId();
  const [unfolded, setUnfolded] = useState(false);
  const subject = useContext(TimelineSubject);
  const d = describe(item, subject);
  // A matter's own timeline needn't name the matter on every card.
  const matterNumber = subject?.object === "matter" && subject.id === item.matterId ? null : item.matterNumber;
  const pinned = item.kind === "note" && item.pinned;
  const long = d.body.length > LONG;
  const mentions = item.kind === "note" || item.kind === "call" || item.kind === "meeting" ? item.mentions : [];

  return (
    <article aria-labelledby={d.title ? `${id}-what ${id}-title` : `${id}-what`} className="group/card rounded-md border border-line bg-paper px-4 py-3 shadow-xs">
      <header className="flex items-start gap-2.5">
        <span className="mt-px flex size-6 shrink-0 items-center justify-center rounded-sm bg-surface text-icon [&>svg]:size-3.5">
          <d.Icon aria-hidden />
        </span>
        <p id={`${id}-what`} className="min-w-0 flex-1 pt-0.5 text-sm text-ink-2">
          <span className="font-medium text-ink">{d.what}</span>
          {d.who ? ` ${d.who}` : null}
        </p>
        {pinned ? (
          <Badge tone="blue">
            <Pin aria-hidden />
            Pinned
          </Badge>
        ) : null}
        {matterNumber ? <Badge tone="outline">{matterNumber}</Badge> : null}
        {"marked" in item && item.marked ? <Badge tone="warn">{MARK_WORD[item.marked]}</Badge> : null}
        <time dateTime={item.at} className="shrink-0 pt-0.5 text-xs text-muted tabular-nums">
          {exactTime(new Date(item.at), timeZone)}
        </time>
        <ActivityMenu item={item} />
      </header>
      <div className="pl-8.5">
        {d.title ? (
          <p id={`${id}-title`} className="mt-1.5 text-sm font-medium text-ink">
            {d.title}
          </p>
        ) : null}
        {d.detail ? <p className="mt-0.5 text-xs text-muted">{d.detail}</p> : null}
        {d.body ? (
          <p className={clsx("mt-1 text-sm whitespace-pre-line text-ink-2", long && !unfolded && "line-clamp-3")}>
            <WithMentions text={d.body} mentions={mentions} />
          </p>
        ) : null}
        {item.kind === "note" && item.fromChat ? <FromChat source={item.fromChat} /> : null}
        {item.kind === "session" ? (
          <p className="mt-0.5 text-xs">
            <Link href={`/meetings/${item.id}`} className="rounded-sm py-1 font-medium text-cta-ink hover:underline">
              Open meeting notes
            </Link>
          </p>
        ) : null}
        {item.kind === "agreement" ? (
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
            <Link href={`/agreements/${item.id}`} className="rounded-sm py-1 font-medium text-cta-ink hover:underline">
              Open agreement
            </Link>
            <a href={`/agreements/${item.id}/certificate`} target="_blank" rel="noopener" className="rounded-sm py-1 font-medium text-cta-ink hover:underline">
              Signed copy
            </a>
          </p>
        ) : null}
        {long ? (
          <button type="button" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)} className="mt-1 rounded-sm text-xs font-medium text-cta-ink hover:underline">
            {unfolded ? "Show less" : "Show more"}
          </button>
        ) : null}
      </div>
    </article>
  );
}

/** "From chat: Lease review", linking back; a chat the reader can't open is not named. */
function FromChat({ source }: { source: { conversationId: string | null; title: string | null } }) {
  if (!source.conversationId) return <p className="mt-1 text-xs text-muted">From a chat</p>;
  return (
    <p className="mt-1 text-xs">
      <Link href={`/chats/${source.conversationId}`} className="rounded-sm text-cta-ink hover:underline">
        {`From chat: ${source.title ?? ""}`}
      </Link>
    </p>
  );
}

function Group({ heading, items, timeZone }: { heading: string; items: TimelineItem[]; timeZone: string }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium text-ink-2">{heading}</h3>
      <div className="flex flex-col gap-2">
        {items.map((item) => (
          <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />
        ))}
      </div>
    </div>
  );
}

/**
 * The timeline, by month. Items arrive newest first. The pinned note, when given, sits above the
 * months and isn't repeated in them.
 */
export function Timeline({
  items,
  pinned = null,
  timeZone,
  empty,
}: {
  items: TimelineItem[];
  pinned?: TimelineItem | null;
  timeZone: string;
  empty: React.ReactNode;
}) {
  const hidden = useActivityActions()?.hidden;
  const shown = (i: TimelineItem) => !hidden?.has(itemKey(i));
  const top = pinned && shown(pinned) ? pinned : null;
  const rest = items.filter((i) => shown(i) && !(pinned && i.kind === pinned.kind && i.id === pinned.id));
  const months: { heading: string; items: TimelineItem[] }[] = [];
  for (const item of rest) {
    const heading = monthHeading(new Date(item.at), timeZone);
    const last = months.at(-1);
    if (last?.heading === heading) last.items.push(item);
    else months.push({ heading, items: [item] });
  }

  return (
    // A deleted card's list keeps the keyboard (see ActivityProvider's remove), even once it's empty.
    <div data-timeline-root tabIndex={-1} className="flex flex-col gap-6 outline-none">
      {!top && rest.length === 0 ? <p className="rounded-md border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{empty}</p> : null}
      {top ? <Group heading="Pinned" items={[top]} timeZone={timeZone} /> : null}
      {months.map((m) => (
        <Group key={m.heading} heading={m.heading} items={m.items} timeZone={timeZone} />
      ))}
    </div>
  );
}

export type TimelineFilter = { value: "all" | TimelineKind; label: string; empty: string };

/** The Activities tab's filters on a record of this kind: a client's and a matter's include their matters' moves. */
export function timelineFilters(object: RecordObject): TimelineFilter[] {
  const all = {
    client: "Nothing has happened with this client yet.",
    person: "Nothing has happened with this person yet.",
    matter: "Nothing has happened on this matter yet.",
  }[object];
  const filters: TimelineFilter[] = [
    { value: "all", label: "All", empty: all },
    { value: "note", label: "Notes", empty: "No notes yet." },
    { value: "email", label: "Emails", empty: `No emails filed to this ${object === "matter" ? "matter" : "client"} in your mailbox.` },
    { value: "call", label: "Calls", empty: "No calls logged yet." },
    { value: "meeting", label: "Meetings", empty: "No meetings logged or held yet." },
    { value: "task", label: "Tasks", empty: "No finished tasks yet." },
  ];
  const agreements: TimelineFilter = { value: "agreement", label: "Agreements", empty: "No signed agreements yet." };
  if (object === "person") return [...filters, agreements];
  return [
    ...filters,
    { value: "stage", label: "Stages", empty: object === "matter" ? "This matter hasn't moved between stages yet." : "None of this client's matters has moved between stages yet." },
    agreements,
  ];
}
