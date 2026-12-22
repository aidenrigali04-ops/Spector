"use client";

import { clsx } from "clsx";
import { ChevronDown, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useId, useState } from "react";
import type { TimelineItem } from "@/server/crm/timeline";
import { ProductLogo } from "../brand/logos";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, buttonClass, Skeleton, Tip } from "../ui";
import { useClientListHref, useListHref } from "./list-memory";
import { itemKey, useActivityActions } from "./log-sheets";
import { isPinned } from "./record-parts";
import { TimelineCard } from "./timeline";

/*
 * What a client's record and a person's share, as HubSpot's records do: three columns (who they are,
 * what's due and what happened, what they're connected to), the side column's folding sections, the
 * quick actions under the name, recent activity, the top bar's trail, and the shape a record has
 * while it loads. The columns follow the room the record has, not the window's width, since the
 * preview can sit beside it: from 760px who they are stays at the left column's top while its sections
 * scroll under it, and the middle scrolls on its own; from 1120px the connected records get their own
 * column, and below that they sit under the left column's sections. Narrower than 760px, everything
 * stacks with what's going on first: who they are, the tabs, then the sections and connected records.
 */

export function RecordFrame({
  banner,
  identity,
  details,
  connected,
  children,
}: {
  /** Across the top: a deleted record says so here. */
  banner?: React.ReactNode;
  /** Who they are, with the quick actions: first on a phone, pinned at the left column's top from 760px. */
  identity: React.ReactNode;
  /** About, and any other folding sections: after the tabs on a phone, scrolling under who they are from 760px. */
  details: React.ReactNode;
  /** The cards of connected records. They show in two places, so they're rendered twice. */
  connected: React.ReactNode;
  /** The middle: the record's tabs. */
  children: React.ReactNode;
}) {
  // The page's order is the phone's at every width (who they are, the tabs, the details, the connected cards), so a
  // screen reader hears the main content before the details; from 760px a grid places them in columns.
  return (
    <div className="@container/record flex min-h-0 flex-1 flex-col">
      {banner}
      <div
        className="scroll-quiet min-h-0 flex-1 overflow-y-auto @min-[760px]/record:grid @min-[760px]/record:grid-cols-[300px_minmax(0,1fr)] @min-[760px]/record:grid-rows-[auto_minmax(0,1fr)] @min-[760px]/record:overflow-hidden @min-[1120px]/record:grid-cols-[300px_minmax(0,1fr)_300px]"
      >
        <div className="min-w-0 border-line @min-[760px]/record:col-start-1 @min-[760px]/record:row-start-1 @min-[760px]/record:border-r">{identity}</div>
        <div className="scroll-quiet @container min-w-0 px-4 pt-2 pb-6 md:px-6 @min-[760px]/record:col-start-2 @min-[760px]/record:row-span-2 @min-[760px]/record:row-start-1 @min-[760px]/record:overflow-y-auto @min-[760px]/record:pb-10">
          {children}
        </div>
        <div className="scroll-quiet min-w-0 border-t border-line @min-[760px]/record:col-start-1 @min-[760px]/record:row-start-2 @min-[760px]/record:overflow-y-auto @min-[760px]/record:border-t-0 @min-[760px]/record:border-r">
          {details}
          <div className="@min-[1120px]/record:hidden">{connected}</div>
        </div>
        <div className="scroll-quiet hidden overflow-y-auto border-l border-line @min-[1120px]/record:col-start-3 @min-[1120px]/record:row-span-2 @min-[1120px]/record:row-start-1 @min-[1120px]/record:block">
          {connected}
        </div>
      </div>
    </div>
  );
}

/** The record's trail in the top bar: Clients or Matters (the list as it was left), anything between, and the record. */
export function RecordCrumbs({
  root = "clients",
  between = [],
  current,
}: {
  root?: "clients" | "matters";
  between?: { href: string; label: string }[];
  current: string;
}) {
  const listHref = useListHref(root);
  const crumb = "flex h-7 min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink";
  const slash = (
    <li aria-hidden className="text-muted">
      /
    </li>
  );
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href={listHref} className={crumb}>
          <ProductLogo product={root} size={16} />
          {root === "clients" ? "Clients" : "Matters"}
        </Link>
      </li>
      {between.map((c) => (
        <Fragment key={c.href}>
          {slash}
          <li className="min-w-0 shrink">
            <Link href={c.href} className={crumb}>
              <span className="truncate">{c.label}</span>
            </Link>
          </li>
        </Fragment>
      ))}
      {slash}
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        {current}
      </li>
    </TopBarCrumbs>
  );
}

/** One of the quick actions under a record's name: a mail link, a button, or present but not possible, saying why. */
export function QuickAction({
  Icon,
  label,
  href,
  onClick,
  unavailable,
}: {
  Icon: LucideIcon;
  label: string;
  href?: string;
  /** Given the button, so a sheet it opens can hand the keyboard back to it. */
  onClick?: (button: HTMLButtonElement) => void;
  unavailable?: string;
}) {
  const body = (
    <>
      <span className="flex size-9 items-center justify-center rounded-md border border-line bg-paper text-ink-2 shadow-xs transition-colors group-hover:border-line-strong group-hover:bg-surface group-hover:text-ink [&>svg]:size-4">
        <Icon aria-hidden />
      </span>
      <span className="text-[11px] leading-4 whitespace-nowrap text-ink-2">{label}</span>
    </>
  );
  const shape = "group flex min-w-0 flex-col items-center gap-1 rounded-md py-1";
  if (href) {
    return (
      <a href={href} className={shape}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={(e) => onClick(e.currentTarget)} className={shape}>
        {body}
      </button>
    );
  }
  // Present but not possible: it says why, rather than vanishing.
  return (
    <Tip label={unavailable} side="bottom">
      <button type="button" aria-disabled="true" className={clsx(shape, "cursor-not-allowed opacity-50")}>
        {body}
      </button>
    </Tip>
  );
}

/** A part of a record's side column, opened or folded from its heading, as in HubSpot; `action` sits beside it (+ Add). */
export function Section({ title, count, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(true);
  return (
    <section aria-labelledby={`${id}-heading`} className="border-b border-line px-4 py-3">
      <div className="flex items-center gap-1">
        <h2 id={`${id}-heading`} className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={() => setOpen(!open)}
            className={clsx(
              "-ml-1.5 flex items-center gap-1.5 rounded-sm py-1 pr-1.5 pl-1.5 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface",
              action ? "w-[calc(100%+0.375rem)]" : "-mr-1.5 w-[calc(100%+0.75rem)]",
            )}
          >
            <ChevronDown aria-hidden className={clsx("size-4 shrink-0 text-icon transition-transform duration-[var(--dur-fast)]", !open && "-rotate-90")} />
            {title}
            {count !== undefined ? <span className="text-xs font-normal text-muted tabular-nums"> {count}</span> : null}
          </button>
        </h2>
        {action}
      </div>
      <div id={`${id}-body`} hidden={!open} className="pt-2">
        {children}
      </div>
    </section>
  );
}

/** A card's + Add, as in HubSpot: "Add" on screen, what it adds for a screen reader. */
export function AddButton({ label, onClick }: { label: string; onClick: (button: HTMLButtonElement) => void }) {
  return (
    <Button variant="ghost" size="xs" aria-label={label} onClick={(e) => onClick(e.currentTarget)} className="shrink-0">
      <Plus aria-hidden />
      Add
    </Button>
  );
}

/** A figure at the top of the Overview, as HubSpot's data highlights. */
export function Highlight({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line px-3 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

export function SubHeading({ id, children, action }: { id?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 id={id} className="text-sm font-semibold text-ink">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** How a record's Overview says there's nothing yet. */
export function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">{children}</p>;
}

/** The Overview's latest activity: the pinned note, then the three latest, and the way to the rest. */
export function RecentActivity({
  timeline,
  pinned,
  more,
  timeZone,
  onAll,
  empty,
}: {
  timeline: TimelineItem[];
  pinned: TimelineItem | null;
  /** Whether the timeline goes on past its first page. */
  more: boolean;
  timeZone: string;
  onAll: () => void;
  empty: string;
}) {
  const hidden = useActivityActions()?.hidden;
  const recent = timeline.filter((i) => !isPinned(i) && !hidden?.has(itemKey(i))).slice(0, 3);
  const shown = pinned && !hidden?.has(itemKey(pinned)) ? [pinned, ...recent] : recent;
  return (
    <div>
      <SubHeading
        action={
          more || timeline.length > recent.length + (pinned ? 1 : 0) ? (
            <Button variant="link" size="sm" onClick={onAll}>
              See all activity
            </Button>
          ) : null
        }
      >
        Recent activity
      </SubHeading>
      <div data-timeline-root tabIndex={-1} className="flex flex-col gap-2 outline-none">
        {shown.length ? shown.map((item) => <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />) : <Quiet>{empty}</Quiet>}
      </div>
    </div>
  );
}

/* ───────────────────────────── loading, not found and failed ───────────────────────────── */

/** A record's shape while it loads, in the same columns as the record it stands for. */
export function RecordSkeleton({ tabs = 3 }: { tabs?: number }) {
  // The frame's shape and order: who they are, the tabs, then the details; columns from 760px.
  return (
    <div aria-busy="true" className="@container/record flex min-h-0 flex-1 flex-col">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div className="min-h-0 flex-1 overflow-hidden @min-[760px]/record:grid @min-[760px]/record:grid-cols-[300px_minmax(0,1fr)] @min-[760px]/record:grid-rows-[auto_minmax(0,1fr)]">
        <div className="border-line px-4 pt-4 pb-4 @min-[760px]/record:col-start-1 @min-[760px]/record:row-start-1 @min-[760px]/record:border-r">
          <Skeleton className="h-4 w-16" />
          <div className="mt-5 flex items-start gap-3">
            <Skeleton className="size-12 rounded-md" />
            <div className="flex-1 pt-1">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="mt-2 h-3.5 w-28" />
            </div>
          </div>
          <Skeleton className="mt-4 h-3.5 w-44" />
          <Skeleton className="mt-2 h-3.5 w-32" />
          <div className="mt-5 flex gap-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="size-9 rounded-md" />
            ))}
          </div>
        </div>
        <div className="@container min-w-0 px-4 pt-3 md:px-6 @min-[760px]/record:col-start-2 @min-[760px]/record:row-span-2 @min-[760px]/record:row-start-1">
          <div className="flex gap-5 border-b border-line pb-3">
            {["w-16", "w-16", "w-14"].slice(0, tabs).map((w, i) => (
              <Skeleton key={i} className={clsx("h-4", w)} />
            ))}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-2 @xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 rounded-md" />
            ))}
          </div>
          <Skeleton className="mt-8 h-4 w-24" />
          <Skeleton className="mt-3 h-24 rounded-md" />
          <Skeleton className="mt-8 h-4 w-28" />
          <Skeleton className="mt-3 h-28 rounded-md" />
        </div>
        <div className="hidden flex-col gap-4 border-t border-line px-4 pt-4 @min-[760px]/record:col-start-1 @min-[760px]/record:row-start-2 @min-[760px]/record:flex @min-[760px]/record:border-r">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-1.5 h-4 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Where a record that isn't there sends you: back to the list as you left it. */
export function BackToClients() {
  const listHref = useClientListHref();
  return (
    <Link href={listHref} className={buttonClass("secondary")}>
      Back to clients
    </Link>
  );
}

function BackToMatters() {
  const listHref = useListHref("matters");
  return (
    <Link href={listHref} className={buttonClass("secondary")}>
      Back to matters
    </Link>
  );
}

/** A record that isn't there for this reader: each reason reads the same, so it never confirms one exists. */
export function RecordNotFound({
  title,
  back = "clients",
  action,
  children,
}: {
  title: string;
  back?: "clients" | "matters";
  /** Something to do about it, such as asking for access. */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">{children}</p>
      {action ? <div className="mt-5 flex w-full justify-center">{action}</div> : null}
      <div className="mt-5">{back === "clients" ? <BackToClients /> : <BackToMatters />}</div>
    </div>
  );
}

/** When the record couldn't be read: what happened, and a way to try again. */
export function RecordLoadError({ what }: { what: "client" | "person" | "matter" }) {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Couldn&apos;t load this {what}</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">The record didn&apos;t load. Try again in a moment.</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => router.refresh()}>
          Try again
        </Button>
        {what === "matter" ? <BackToMatters /> : <BackToClients />}
      </div>
    </div>
  );
}
