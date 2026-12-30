"use client";

import { US_STATES, clockLabel, exactTime, formatMoney, fullDate, relativeTime, shortDay, zonedParts } from "@spector/core";
import { clsx } from "clsx";
import { BadgeCheck, Bell, Circle, CircleCheck, Flag, Gauge, Hourglass, Landmark, LockKeyhole, LockKeyholeOpen, Settings, Unplug } from "lucide-react";
import Link from "next/link";
import { Popover as RadixPopover } from "radix-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { markAllRead, markRead, markUnread } from "@/app/(paper)/(app)/notification-actions";
import { UNASKED_BECAUSE } from "@/lib/agreement-retainers";
import { CHECK_NAMES } from "@/lib/closing-names";
import { openHere } from "@/lib/integrations/return";
import type { Notice, NoticeKey } from "@/server/notifications";
import { Avatar, Button, EmptyState, IconButton, Segmented, Skeleton, Tip, floating } from "../ui";
import { useViewerOrNull } from "../viewer";
import { RAIL_ROW } from "./rail-row";
import { useShell } from "./shell-context";

/*
 * Notifications in the rail (Slice 7, Task 42), as Slack's Activity and HubSpot's bell: a row under Search
 * with how many are unread, and a panel of mentions, assignments and changes to followed records. Each notice
 * is a link that reads itself as it opens. The count is fetched as the rail mounts, on each page, when the
 * window comes back, and every minute; the database decides what a person may see (walls included).
 * A notice is named by its group's key, however many records one change touched. A deadline's reminder (M2,
 * Slice 3) comes from no one: it reads as the deadline and how far off it is, with its matter under it. An
 * invitation and a guest's answer (Slice 4a) name the event, and an answer quotes its note. How an agreement ended
 * names who signed last or who declined, quoting why; one that expired, which no one did, reads as a deadline does. What
 * a client sent for something they were asked for (client portal, Slice 4) is from them, with its matter under it. An
 * intake form is from whoever sent it, with what they wrote, and opens the lead it made. Someone asking for access to a
 * matter says why; the answer, declined, names neither the matter nor who said no. A share and a cover say until when.
 * A dispute is from no one: the client's bank opens it and decides, and it opens the invoice. Nor is a fee budget, which
 * opens the matter, or a connected tool that has stopped, which opens the tool's page where they are if it can.
 */

type Tab = "unread" | "all";

interface Page {
  notices: Notice[];
  /** The cursor for the page after this one, or null when there's no more. */
  next: string | null;
  unread: number;
}

const MINUTE = 60_000;
const FRESH: RequestInit = { cache: "no-store", headers: { accept: "application/json" } };
const DEFAULT_ZONE = "America/New_York";

const countText = (n: number) => (n > 99 ? "99+" : String(n));
const idOf = (k: NoticeKey) => `${k.kind}|${k.object ?? ""}|${k.actor ?? ""}|${k.at}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const RECORDS = { client: ["client", "clients"], person: ["person", "people"], matter: ["matter", "matters"] } as const;
const isRecord = (object: Notice["object"]): object is keyof typeof RECORDS => object !== null && object in RECORDS;

/** The last day of what somebody was given: nothing when it lasts until it's ended, or when an older server didn't say. */
const lasting = (day: string | null | undefined) => (day ? ` until ${fullDate(day)}` : "");

/** What a notice is about: its record by name, or how many when one change touched several. */
function about(n: Notice): string {
  if (n.count > 1 && isRecord(n.object)) {
    const [one, many] = RECORDS[n.object];
    return plural(n.count, one, many);
  }
  return n.recordName ?? (isRecord(n.object) ? `a ${RECORDS[n.object][0]}` : "a record");
}

const LOGGED = { note: "added a note on", call: "logged a call on", meeting: "logged a meeting on" } as const;
const ANSWERED = { yes: "accepted", no: "declined", maybe: "said maybe" } as const;

/** Who a notice is from: whoever did it, whoever signed just before or ended the agreement (a client, often), or the client who answered. */
export function noticeBy(n: Notice): string {
  return (n.kind === "sign" ? n.agreement?.after : (n.ending?.by ?? n.request?.from ?? n.reply?.from ?? n.inquiry?.from ?? n.invitee)) ?? n.actorName;
}

/** A notice no one sent, or that doesn't say who did: a deadline's reminder, an agreement that expired, a request that was declined. It reads on its own, with its record under it. */
const fromNoOne = (n: Notice) => n.kind === "deadline" || n.kind === "agreement_expired" || n.kind === "bar_check" || n.kind === "dispute" || n.kind === "budget" || n.kind === "retainer_unasked" || n.kind === "tool_stopped" || (n.kind === "access_answer" && !n.key.actor) || words(n) === null;

/** The notice in words, after the name noticeBy gives; one that no one sent, in words of its own. */
export const noticeText = (n: Notice): string => words(n) ?? "There's something new here. Reload the page to see what it is.";

/** Null for a kind this page doesn't know: the database can be ahead of a page that's still open. */
function words(n: Notice): string | null {
  switch (n.kind) {
    case "deadline": {
      const left = n.deadline?.daysLeft ?? 0;
      const when = left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`;
      // A critical deadline waiting for its second check is reminded about as such (Slice 7a).
      return `Deadline ${when}: ${n.deadline?.title ?? "a deadline"}${n.deadline?.unconfirmed ? ", not yet confirmed" : ""}`;
    }
    case "deadline_review":
      return `counted a different date for ${n.deadline?.title ?? "a deadline"}: it stays pending until the dates agree`;
    case "mention":
      return `mentioned you in a ${n.activity?.kind ?? "note"} on ${about(n)}`;
    case "comment":
      return `mentioned you in a comment on ${n.comment?.document ?? "a document"}`;
    case "activity":
      return `${LOGGED[n.activity?.kind ?? "note"]} ${about(n)}`;
    case "assigned":
      return n.object === "matter" ? `made you the lead on ${about(n)}` : `made you responsible for ${about(n)}`;
    case "team":
      return `added you to the team on ${about(n)}`;
    case "task":
      return n.count > 1 ? `assigned you ${n.count} tasks` : `assigned you a task: ${n.task?.title ?? "a task"}`;
    case "stage":
      return `moved ${about(n)} to ${n.stage ?? "a new stage"}`;
    // Asked privately: the notice names the matter and nothing of the party.
    case "conflicts":
      return `added a party to ${about(n)} after its conflicts were cleared: you're asked whether to reopen the check`;
    case "invite":
      return `invited you: ${n.event?.title ?? "an event"}`;
    case "rsvp":
      // An answer to one occurrence of a repeating event names its date.
      return `${ANSWERED[n.event?.answer ?? "yes"]}: ${n.event?.title ?? "an event"}${n.event?.day ? ` (${shortDay(n.event.day)})` : ""}`;
    case "sign": {
      if (n.count > 1) return `asked you to sign ${n.count} agreements`;
      const verb = n.agreement?.role === "approver" ? "approve" : "sign";
      const title = n.agreement?.title ?? "an agreement";
      if (!n.agreement?.after) return `asked you to ${verb} ${title}`;
      return `${n.agreement.afterApproved ? "approved" : "signed"} ${title}. It's your turn to ${verb}`;
    }
    case "approval": {
      if (n.count > 1) return `asked you to approve ${n.count} agreements`;
      const title = n.approval?.title ?? "an agreement";
      if (n.approval?.outcome === "approved") return `approved ${title}: it can be sent`;
      if (n.approval?.outcome === "changes") return `asked for changes to ${title}`;
      return `asked you to approve ${title} before it's sent`;
    }
    case "agreement_signed":
      return `${n.ending?.approver ? "approved" : "signed"} ${n.ending?.title ?? "an agreement"}: it's complete`;
    case "agreement_declined":
      return `declined to ${n.ending?.approver ? "approve" : "sign"} ${n.ending?.title ?? "an agreement"}`;
    case "request":
      return n.request?.kind === "interview" ? "invited you to interview" : "asked you for a consultation";
    case "request_answer":
      return n.request?.status === "accepted" ? "picked a time for your interview" : "declined your interview";
    case "bar_check": {
      const state = US_STATES.find((s) => s.code === n.bar?.state)?.name ?? n.bar?.state ?? "";
      return n.bar?.verified ? `Your ${state} bar admission is verified` : `We couldn't verify your ${state} bar admission`;
    }
    case "client_reply": {
      const what = n.reply?.what ?? "something they were asked for";
      switch (n.reply?.kind) {
        case "answer":
          return `answered: ${what}`;
        case "none":
          return `${n.reply.wants === "answer" ? "doesn't know" : "doesn't have it"}: ${what}`;
        case "help":
          return `needs help with: ${what}`;
        default:
          return `sent files: ${what}`;
      }
    }
    case "inquiry": {
      const booked = n.inquiry?.booked;
      const did = `${n.inquiry?.sent ? "answered" : "sent"} your intake form`;
      if (!booked) return did;
      const { date, time } = zonedParts(new Date(booked.at), booked.timeZone);
      const [h, m] = time.split(":").map(Number) as [number, number];
      return `${did} and booked a consultation for ${shortDay(date)} at ${clockLabel(h * 60 + m)}`;
    }
    case "access_request":
      return n.access?.toWork ? `asked to work on ${about(n)}` : `asked for access to ${about(n)}`;
    case "access_answer":
      if (n.access?.answer === "declined") return n.access.toWork && n.key.actor ? `declined your request to work on ${about(n)}` : "Your request for access was declined";
      if (n.access?.toWork) return n.key.actor ? `let you work on ${about(n)}${lasting(n.access.until)}` : "You can work on the matter you asked about now";
      return n.key.actor ? `gave you access to ${n.access?.toView ? "view " : ""}${about(n)}${lasting(n.access?.until)}` : "You can open the matter you asked for now";
    case "release": {
      const title = n.release?.title ?? "a package";
      if (n.release?.outcome === "approved") return `approved ${title}: it can go out`;
      if (n.release?.outcome === "changes") return `asked for changes to ${title}`;
      return `asked you to approve ${title} before it goes out`;
    }
    case "closing_check":
      return `asked you to see to ${(n.closing && CHECK_NAMES[n.closing.check]) ?? "a check"} so ${about(n)} can close`;
    case "share": {
      const what = n.object === "client" ? `the matters of ${about(n)}` : about(n);
      if (n.share?.changed) return n.share.toView ? `changed your share of ${what} to view only` : `let you work on ${what}${lasting(n.share.until)}`;
      return `shared ${what} with you${n.share?.toView ? " to view" : ""}${lasting(n.share?.until)}`;
    }
    case "cover": {
      const { covering = true, colleague = null, from = null, until = null } = n.cover ?? {};
      const when = `${from ? ` from ${fullDate(from)}` : ""}${lasting(until)}`;
      if (covering) return `asked you to cover for ${colleague ?? "them"}${when}`;
      if (colleague) return `arranged for ${colleague} to cover for you${when}`;
      return `arranged to cover for you${when}`;
    }
    case "dispute": {
      const on = n.dispute?.invoice ? ` on ${n.dispute.invoice}` : "";
      const money = n.dispute?.cents ? formatMoney(n.dispute.cents) : "the payment";
      if (n.dispute?.state === "won") return `You won the dispute${on}: the firm keeps ${money}`;
      if (n.dispute?.state === "lost") return `You lost the dispute${on}: the client's bank took back ${money}`;
      return `A client's bank disputes ${n.dispute?.cents ? money : "a payment"}${on}${n.dispute?.respondBy ? `. Answer by ${shortDay(n.dispute.respondBy)}` : ""}`;
    }
    case "budget": {
      const all = n.budget?.mark === 100;
      if (n.count > 1) return `${about(n)} have used ${all ? "all" : "80%"} of their fee budgets`;
      return all ? "The fee budget is all used" : "80% of the fee budget is used";
    }
    case "retainer_unasked":
      return n.count > 1
        ? `${n.count} signed agreements didn't ask for their retainers. Ask for them yourself`
        : `The retainer in a signed agreement wasn't asked for: ${UNASKED_BECAUSE[n.unasked ?? "other"]}`;
    case "tool_stopped":
      return `Changes from ${n.tool?.name ?? "a connected tool"} have stopped coming in. Connect it again to carry on`;
    case "invite_joined":
      return "joined the firm";
    case "invite_declined":
      return "declined your invitation to the firm";
    case "agreement_expired":
      return n.count > 1 ? `${n.count} agreements expired before they were finished` : `Expired before it was finished: ${n.ending?.title ?? "an agreement"}`;
    default:
      return null;
  }
}

async function read<T>(url: string): Promise<T> {
  const res = await fetch(url, FRESH);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

/** The unread count as the server has it now. Nothing while the tab is hidden, or when it can't be read: the count
 *  stays as it was, and focus or the next minute tries again. */
function unreadNow(): Promise<number | null> {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return Promise.resolve(null);
  return read<{ unread: number }>("/api/notifications").then(
    (got) => got.unread,
    () => null,
  );
}

export function NotificationsRow({ narrow }: { narrow: boolean }) {
  const viewer = useViewerOrNull();
  const { notify } = useShell();
  const timeZone = viewer?.firm.timezone ?? DEFAULT_ZONE;

  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("unread");
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [older, setOlder] = useState(false);
  // Only the latest list asked for is shown: a slow answer for the other tab can't land on this one.
  const asked = useRef(0);
  // Every change to the count takes the next number, and a count from the server lands only while its number is
  // the latest: one asked for before a notice was read, or on the page before, can't put back what was.
  const countSeq = useRef(0);
  const changeCount = useCallback((to: (u: number) => number) => {
    countSeq.current += 1;
    setUnread(to);
  }, []);
  const fetchCount = useCallback(() => {
    const mine = ++countSeq.current;
    void unreadNow().then((n) => {
      if (n !== null && mine === countSeq.current) setUnread(n);
    });
  }, []);

  // As the rail mounts, when the window comes back, and every minute: for a member only. A visitor
  // has no notices, and the route would only refuse them.
  const member = viewer !== null;
  useEffect(() => {
    if (member) fetchCount();
  }, [member, fetchCount]);
  useEffect(() => {
    if (!member) return;
    window.addEventListener("focus", fetchCount);
    const timer = window.setInterval(fetchCount, MINUTE);
    return () => {
      window.removeEventListener("focus", fetchCount);
      window.clearInterval(timer);
    };
  }, [member, fetchCount]);

  const load = useCallback(async (which: Tab) => {
    const mine = ++asked.current;
    const count = ++countSeq.current;
    setFailed(false);
    setPage(null);
    try {
      const got = await read<Page>(`/api/notifications?tab=${which}`);
      if (mine !== asked.current) return;
      setPage(got);
      if (count === countSeq.current) setUnread(got.unread);
    } catch {
      if (mine === asked.current) setFailed(true);
    }
  }, []);

  const showOlder = async () => {
    const cursor = page?.next;
    if (!cursor || older) return;
    const mine = asked.current;
    setOlder(true);
    try {
      const got = await read<Page>(`/api/notifications?tab=${tab}&cursor=${encodeURIComponent(cursor)}`);
      if (mine === asked.current) setPage((p) => (p ? { notices: [...p.notices, ...got.notices], next: got.next, unread: got.unread } : p));
    } catch {
      notify("Couldn't load older notifications. Try again.");
    } finally {
      setOlder(false);
    }
  };

  const openPanel = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    // Unread first while there's something new; otherwise everything, so the panel is never blank for nothing.
    const which: Tab = unread > 0 ? "unread" : "all";
    setTab(which);
    void load(which);
  };

  /** Marks one notice read or unread at once, and puts it back, saying so, if the database didn't take it. */
  const setRead = async (n: Notice, readNow: boolean) => {
    if (n.read === readNow) return;
    const id = idOf(n.key);
    const flip = (to: boolean) => {
      setPage((p) => (p ? { ...p, notices: p.notices.map((x) => (idOf(x.key) === id ? { ...x, read: to } : x)) } : p));
      changeCount((u) => Math.max(0, u + (to ? -1 : 1)));
    };
    flip(readNow);
    const done = await (readNow ? markRead(n.key) : markUnread(n.key)).catch(() => ({ ok: false }));
    if (!done.ok) {
      flip(!readNow);
      notify(readNow ? "Couldn't mark it read. Try again." : "Couldn't mark it unread. Try again.");
    }
  };

  const readAll = async () => {
    if (!page) return;
    const before = page;
    const shown = page.notices.filter((n) => !n.read);
    // The notices shown and the pages after them: one that arrives meanwhile stays unread.
    setPage((p) => (p ? { ...p, notices: tab === "unread" ? [] : p.notices.map((n) => ({ ...n, read: true })), next: tab === "unread" ? null : p.next } : p));
    changeCount((u) => Math.max(0, u - shown.length));
    const done = await markAllRead({ shown: shown.map((n) => n.key), after: before.next }).catch(() => ({ ok: false }));
    if (!done.ok) {
      setPage(before);
      changeCount((u) => u + shown.length);
      notify("Couldn't mark them read. Try again.");
    } else if (before.next) {
      // The pages not loaded had unread ones too: the server knows how many are left.
      fetchCount();
    }
  };

  // Up and down move through the notices; Home and End go to the first and last.
  const list = useRef<HTMLUListElement>(null);
  const move = (e: React.KeyboardEvent) => {
    const links = [...(list.current?.querySelectorAll<HTMLAnchorElement>("a[data-notice]") ?? [])];
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: links.length - 1 }[e.key];
    if (to === undefined || at < 0) return;
    e.preventDefault();
    links[Math.max(0, Math.min(links.length - 1, to))]?.focus();
  };

  if (!viewer) return null;

  const label = unread ? `Notifications, ${countText(unread)} unread` : "Notifications";
  const button = (
    <button type="button" aria-label={label} className={clsx(RAIL_ROW, narrow && "w-8 justify-center px-0", open && "bg-nav-hover text-ink")}>
      <Bell aria-hidden />
      {narrow ? (
        unread ? (
          <span aria-hidden className="absolute top-0.5 right-0.5 min-w-3.5 rounded-full bg-cta px-1 text-center text-[9px] leading-3.5 font-semibold text-cta-fg">
            {countText(unread)}
          </span>
        ) : null
      ) : (
        <>
          <span className="flex-1">Notifications</span>{" "}
          {unread ? (
            <span aria-hidden className="min-w-5 rounded-full bg-cta px-1.5 text-center text-[11px] leading-5 font-semibold text-cta-fg tabular-nums">
              {countText(unread)}
            </span>
          ) : null}
        </>
      )}
    </button>
  );
  const trigger = <RadixPopover.Trigger asChild>{button}</RadixPopover.Trigger>;
  const notices = page?.notices ?? [];
  const now = new Date();

  return (
    <RadixPopover.Root open={open} onOpenChange={openPanel}>
      {narrow ? (
        <Tip label={label} side="right">
          {trigger}
        </Tip>
      ) : (
        trigger
      )}
      <RadixPopover.Portal>
        <RadixPopover.Content
          aria-label="Notifications"
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className={clsx(floating, "flex max-h-[min(36rem,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-16px))] flex-col p-0")}
        >
          <header className="flex items-center gap-2 px-3 pt-3 pb-2">
            <h2 className="flex-1 text-sm font-semibold text-ink">Notifications</h2>
            <Button variant="ghost" size="xs" onClick={readAll} disabled={!page || !unread}>
              Mark all as read
            </Button>
            <Tip label="Notification settings">
              <Link
                href="/settings/notifications"
                aria-label="Notification settings"
                onClick={() => setOpen(false)}
                className="grid size-7 place-items-center rounded-md text-icon hover:bg-surface hover:text-ink"
              >
                <Settings aria-hidden className="size-3.5" />
              </Link>
            </Tip>
          </header>
          <div className="px-3 pb-2">
            <Segmented
              aria-label="Show"
              size="sm"
              fill
              value={tab}
              onValueChange={(next) => {
                setTab(next);
                void load(next);
              }}
              options={[
                { value: "unread", label: "Unread" },
                { value: "all", label: "All" },
              ]}
            />
          </div>

          <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto border-t border-line" aria-busy={!page && !failed}>
            {failed ? (
              <EmptyState title="Couldn't load your notifications." className="py-10" action={<Button size="sm" onClick={() => void load(tab)}>Try again</Button>} />
            ) : !page ? (
              <div className="flex flex-col gap-3 p-3" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex gap-2.5">
                    <Skeleton className="size-7 rounded-full" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-3.5 w-4/5" />
                      <Skeleton className="h-3 w-2/5" />
                    </div>
                  </div>
                ))}
              </div>
            ) : notices.length ? (
              <ul ref={list} onKeyDown={move} className="flex flex-col py-1">
                {notices.map((n) => (
                  <li key={idOf(n.key)} className="group/notice relative">
                    <Link
                      href={n.href}
                      data-notice
                      onClick={(e) => {
                        setOpen(false);
                        void setRead(n, true);
                        const newTab = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
                        if (n.tool && !newTab && openHere(n.tool.id)) e.preventDefault();
                      }}
                      className="flex gap-2.5 py-2.5 pr-9 pl-3 outline-none hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-cta"
                    >
                      {n.kind === "deadline" ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
                          <Flag className="size-3.5" />
                        </span>
                      ) : n.kind === "agreement_expired" ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-icon">
                          <Hourglass className="size-3.5" />
                        </span>
                      ) : n.kind === "dispute" ? (
                        <span
                          aria-hidden
                          className={clsx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full", n.dispute?.state === "opened" ? "bg-danger-soft text-danger" : "bg-surface text-icon")}
                        >
                          <Landmark className="size-3.5" />
                        </span>
                      ) : n.kind === "retainer_unasked" ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
                          <Landmark className="size-3.5" />
                        </span>
                      ) : n.kind === "tool_stopped" ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
                          <Unplug className="size-3.5" />
                        </span>
                      ) : n.kind === "budget" ? (
                        <span aria-hidden className={clsx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full", n.budget?.mark === 100 ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn")}>
                          <Gauge className="size-3.5" />
                        </span>
                      ) : n.kind === "access_answer" && fromNoOne(n) ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-icon">
                          {n.access?.answer === "declined" ? <LockKeyhole className="size-3.5" /> : <LockKeyholeOpen className="size-3.5" />}
                        </span>
                      ) : words(n) === null ? (
                        <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-icon">
                          <Bell className="size-3.5" />
                        </span>
                      ) : n.kind === "bar_check" ? (
                        <span aria-hidden className={clsx("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full", n.bar?.verified ? "bg-cta-soft text-cta-ink" : "bg-surface text-icon")}>
                          <BadgeCheck className="size-3.5" />
                        </span>
                      ) : (
                        <Avatar name={noticeBy(n)} size="md" className="mt-0.5 shrink-0" />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {fromNoOne(n) ? (
                          <>
                            <span className={clsx("text-sm leading-snug [overflow-wrap:anywhere]", n.read ? "text-ink-2" : "font-medium text-ink")}>{noticeText(n)}</span>
                            {n.recordName ? <span className="truncate text-xs text-muted">{n.recordName}</span> : null}
                          </>
                        ) : (
                          <span className={clsx("text-sm leading-snug", n.read ? "text-ink-2" : "text-ink")}>
                            <span className="font-medium text-ink">{noticeBy(n)}</span> {noticeText(n)}
                          </span>
                        )}
                        {(n.reply || n.release) && n.recordName ? <span className="truncate text-xs text-muted">{n.recordName}</span> : null}
                        {n.reply?.words ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.reply.words}”
                          </span>
                        ) : null}
                        {n.inquiry?.about ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.inquiry.about}”
                          </span>
                        ) : null}
                        {n.access?.why && n.access.answer !== "approved" ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            {n.access.answer ? "You wrote: " : null}“{n.access.why}”
                          </span>
                        ) : null}
                        {n.release?.note ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.release.note}”
                          </span>
                        ) : null}
                        {n.cover?.note ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.cover.note}”
                          </span>
                        ) : null}
                        {n.activity?.excerpt && (n.kind === "mention" || n.kind === "activity") ? (
                          <span className="line-clamp-2 text-xs text-muted">“{n.activity.excerpt}”</span>
                        ) : null}
                        {n.comment?.excerpt ? (
                          <span className="line-clamp-2 text-xs text-muted">“{n.comment.excerpt}”</span>
                        ) : null}
                        {n.kind === "rsvp" && n.event?.note ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.event.note}”
                          </span>
                        ) : null}
                        {n.kind === "agreement_declined" && n.ending?.reason ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.ending.reason}”
                          </span>
                        ) : null}
                        {n.kind === "bar_check" && !n.bar?.verified && n.bar?.note ? (
                          <span data-notice-note className="line-clamp-2 text-xs text-muted">
                            “{n.bar.note}”
                          </span>
                        ) : null}
                        <time dateTime={n.at} title={exactTime(new Date(n.at), timeZone)} className="text-xs text-muted">
                          {relativeTime(new Date(n.at), now, timeZone)}
                        </time>
                      </span>
                      {n.read ? null : (
                        <span className="absolute top-3.5 right-3.5 size-2 rounded-full bg-cta group-hover/notice:opacity-0 group-focus-within/notice:opacity-0">
                          <span className="sr-only">Unread</span>
                        </span>
                      )}
                    </Link>
                    <div className="absolute top-2 right-1.5 opacity-0 group-hover/notice:opacity-100 group-focus-within/notice:opacity-100">
                      <IconButton label={n.read ? "Mark as unread" : "Mark as read"} side="left" size="sm" onClick={() => void setRead(n, !n.read)}>
                        {n.read ? <Circle /> : <CircleCheck />}
                      </IconButton>
                    </div>
                  </li>
                ))}
                {page.next ? (
                  <li className="px-3 py-2">
                    <Button variant="ghost" size="sm" className="w-full" onClick={() => void showOlder()} disabled={older}>
                      {older ? "Loading…" : "Show older"}
                    </Button>
                  </li>
                ) : null}
              </ul>
            ) : tab === "unread" ? (
              <EmptyState title="You're all caught up." className="py-10">
                New mentions, assignments, approvals, invitations, deadline reminders, signed agreements, new leads, clients&apos; replies, requests for access, matters shared with you, covers and changes to records you follow show up here.
              </EmptyState>
            ) : (
              <EmptyState title="No notifications yet." className="py-10">
                You&apos;ll hear here when someone mentions you, assigns you something, needs your approval, invites you, signs your agreement, sends what you asked for, asks for access to your matter, shares one with you, asks you to cover for them or changes a record you follow, and as your deadlines come due.
              </EmptyState>
            )}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
