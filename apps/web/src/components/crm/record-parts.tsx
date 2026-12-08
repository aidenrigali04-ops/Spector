"use client";

import { calendarDate, dueLabel, type ClientStatus } from "@spector/core";
import { clsx } from "clsx";
import { Check, Copy, Globe, Mail, Phone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ContactRole, MatterStatus, TaskItem, TimelineItem } from "@/server/crm/client-record";
import type { PartyRole } from "@/server/crm/conflicts";
import { Avatar, Badge, Tip } from "../ui";
import { EmptyCell } from "./cells";
import { TaskCheck, TaskMenu, useTaskActions, useTaskChecks, type TaskContext } from "./task-sheet";

/*
 * What the records (a client's and a person's) and the preview beside the list say the same way: the
 * words for kinds, statuses and roles, how to reach someone, a property, a person, AI-use consent
 * and an open task.
 */

export const KIND_LABEL = { organization: "Organization", person: "Person" } as const;
export const STATUS_WORD: Record<ClientStatus, string> = { lead: "Lead", client: "Client", former: "Former client" };
export const MATTER_STATUS: Record<MatterStatus, string> = { intake: "Intake", open: "Open", closed: "Closed" };
export const ROLE_LABEL: Record<ContactRole, string> = {
  primary_contact: "Primary contact",
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
};

/** The role someone plays on a matter, as a party to it. */
export const PARTY_ROLE: Record<PartyRole, string> = {
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
  adverse_party: "Adverse party",
  opposing_counsel: "Opposing counsel",
  co_counsel: "Co-counsel",
  related_party: "Related party",
  witness: "Witness",
  expert: "Expert",
  referral_source: "Referral source",
};

/** Roles on the other side of a matter: marked wherever they're listed, as the likeliest conflicts. */
export const OPPOSED = new Set<PartyRole>(["adverse_party", "opposing_counsel"]);

/** The roles a matter's conflict search looks for: the other side, counsel beside the firm, related parties. */
export const SEARCHED = new Set<PartyRole>(["adverse_party", "opposing_counsel", "co_counsel", "related_party"]);

/** Roles as Add party and a party's menu offer them: the likeliest first. */
export const PARTY_ROLE_ORDER: PartyRole[] = [
  "adverse_party",
  "opposing_counsel",
  "co_counsel",
  "related_party",
  "witness",
  "expert",
  "referral_source",
  "decision_maker",
  "billing_contact",
];

/** A calendar date ("2021-03-15") as written, never shifted a day by a time zone. */
export const dateOnly = (day: string) => calendarDate(new Date(`${day}T12:00:00Z`), "UTC");

export const isPinned = (item: TimelineItem) => item.kind === "note" && item.pinned;

/** A property: its label above its value. */
export function Prop({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("min-w-0", className)}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

export function PersonValue({ name, empty }: { name: string | null; empty?: string }) {
  if (!name) return <EmptyCell>{empty}</EmptyCell>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar name={name} size="xs" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Whether Spector may read the client's files, and what that means. */
export function Consent({ value }: { value: boolean | null }) {
  const [word, tone, meaning] =
    value === true
      ? ["Allowed", "text-ok", "Spector may read this client's files."]
      : value === false
        ? ["Declined", "text-warn", "Spector won't read this client's files."]
        : ["Not on file", "text-warn", "Spector won't read this client's files until consent is on file."];
  // One block, so a row that lays its value out in a line can't set the word beside its meaning.
  return (
    <span className="block min-w-0">
      <span className={clsx("font-medium", tone)}>{word}</span>
      <span className="mt-0.5 block text-xs text-muted">{meaning}</span>
    </span>
  );
}

/** Soonest due first; no due date last, as the record reads them. */
const byDue = (x: TaskItem, y: TaskItem) => (x.dueAt ?? "9999").localeCompare(y.dueAt ?? "9999");

/** A record's open tasks, soonest due first; one checked off here stays, struck through (useTaskChecks). */
export function UpcomingTasks({
  tasks,
  now,
  timeZone,
  context,
  empty,
}: {
  tasks: TaskItem[];
  now: Date;
  timeZone: string;
  context: TaskContext;
  empty: React.ReactNode;
}) {
  const checks = useTaskChecks(tasks, false);
  const shown = checks.rows.sort(byDue);
  return (
    // A deleted task's list keeps the keyboard (see TaskProvider's remove), even once it's empty.
    <div data-tasks-root tabIndex={-1} className="outline-none">
      {shown.length ? (
        <ul className="divide-y divide-line rounded-md border border-line">
          {shown.map((t) => (
            <UpcomingTask key={t.id} task={t} now={now} timeZone={timeZone} context={context} done={checks.isDone(t)} onToggle={(checked) => void checks.toggle(t, checked)} />
          ))}
        </ul>
      ) : (
        empty
      )}
    </div>
  );
}

/** An open task: its check, what (opens it), for which matter, when it's due (the firm's days) and whose it is. */
export function UpcomingTask({
  task,
  now,
  timeZone,
  context,
  done,
  onToggle,
}: {
  task: TaskItem;
  now: Date;
  timeZone: string;
  context: TaskContext;
  done: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const actions = useTaskActions();
  const due = task.dueAt ? dueLabel(new Date(task.dueAt), now, timeZone) : null;
  // The title has a line of its own and wraps there; when, matter and who sit beneath it, so a long
  // title never squeezes them, and every row reads the same way at any width.
  return (
    <li className="group/card flex items-start gap-3 px-3 py-2.5 text-sm">
      <TaskCheck checked={done} label={`Complete ${task.title}`} onCheckedChange={onToggle} disabled={!actions} className="mt-px" />
      <div className="min-w-0 flex-1">
        {actions ? (
          <button
            type="button"
            onClick={(e) => actions.edit(task, context, e.currentTarget)}
            className={clsx(
              "max-w-full rounded-sm text-left break-words transition-colors duration-[var(--dur-fast)] hover:text-cta-ink hover:underline hover:underline-offset-2",
              done ? "text-muted line-through" : "text-ink",
            )}
          >
            {task.title}
          </button>
        ) : (
          <p className="break-words text-ink">{task.title}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className={clsx("whitespace-nowrap", !done && due?.overdue && "font-medium text-warn")}>
            {done ? "Completed" : due ? due.text : "No due date"}
          </span>
          {task.matterNumber ? <Badge tone="outline">{task.matterNumber}</Badge> : null}
          {task.assigneeName ? (
            <span className="flex items-center gap-1.5">
              <Avatar name={task.assigneeName} size="xs" />
              {task.assigneeName}
            </span>
          ) : null}
        </div>
      </div>
      <TaskMenu task={task} context={context} />
    </li>
  );
}

/** A client's or a person's website, email and phone, each a link with a copy button; nothing when none is on file. */
/**
 * Where someone works, under their name: "General counsel at Acme Corp", with the client a link to
 * its record; or whichever half is on file. Someone at no client shows the company they wrote down.
 */
export function WorkLine({
  title,
  client,
  company,
  linked = true,
  className,
}: {
  title: string | null;
  /** Their live client; a deleted one reads as plain text. */
  client: { id: string; name: string; deleted?: boolean } | null;
  company: string | null;
  /** False where the client is linked close by already, as in the preview's Client field. */
  linked?: boolean;
  className?: string;
}) {
  const where = client ? (
    client.deleted || !linked ? (
      client.name
    ) : (
      <Link href={`/clients/${client.id}`} className="rounded-sm text-ink hover:text-cta-ink hover:underline hover:underline-offset-2">
        {client.name}
      </Link>
    )
  ) : (
    company
  );
  if (!title && !where) return null;
  return (
    <p className={clsx("text-sm break-words text-muted", className)}>
      {title}
      {title && where ? " at " : null}
      {where}
    </p>
  );
}

export function ContactLines({
  domain,
  email,
  phone,
  className,
}: {
  domain?: string | null;
  email: string | null;
  phone: string | null;
  className?: string;
}) {
  if (!domain && !email && !phone) return null;
  const tel = phone?.replace(/[^\d+]/g, "");
  return (
    <ul className={clsx("flex flex-col", className)}>
      {domain ? <ContactLine Icon={Globe} href={`https://${domain}`} value={domain} what="website" external /> : null}
      {email ? <ContactLine Icon={Mail} href={`mailto:${email}`} value={email} what="email" /> : null}
      {phone ? <ContactLine Icon={Phone} href={`tel:${tel}`} value={phone} what="phone number" /> : null}
    </ul>
  );
}

function ContactLine({ Icon, href, value, what, external }: { Icon: LucideIcon; href: string; value: string; what: string; external?: boolean }) {
  return (
    <li className="flex min-w-0 items-center gap-2 text-sm">
      <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />
      <a
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noreferrer" : undefined}
        className="min-w-0 truncate rounded-sm text-ink-2 hover:text-cta-ink hover:underline hover:underline-offset-2"
      >
        {value}
      </a>
      <CopyButton value={value} what={what} />
    </li>
  );
}

function CopyButton({ value, what }: { value: string; what: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1600);
  };

  return (
    <>
      <Tip label={state === "copied" ? "Copied" : `Copy ${what}`} side="top">
        <button
          type="button"
          aria-label={`Copy ${what}`}
          onClick={copy}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon transition-colors hover:bg-surface hover:text-ink"
        >
          {state === "copied" ? <Check aria-hidden className="size-3.5 text-ok" /> : <Copy aria-hidden className="size-3.5" />}
        </button>
      </Tip>
      <span role="status" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? `Couldn't copy the ${what}` : ""}
      </span>
    </>
  );
}
