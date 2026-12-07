"use client";

import { calendarDate, dueLabel, type ClientStatus } from "@specter/core";
import { clsx } from "clsx";
import { Check, Circle, Copy, Globe, Mail, Phone, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ClientDetail, ContactRole, MatterStatus, TaskItem, TimelineItem } from "@/server/crm/client-record";
import { Avatar, Badge, Tip } from "../ui";
import { EmptyCell } from "./cells";

/*
 * What a client's record and its preview beside the list say the same way: the words for kinds,
 * statuses and roles, how to reach them, a property, a person, AI-use consent and an open task.
 */

export const KIND_LABEL = { organization: "Organization", person: "Person" } as const;
export const STATUS_WORD: Record<ClientStatus, string> = { lead: "Lead", client: "Client", former: "Former client" };
export const MATTER_STATUS: Record<MatterStatus, string> = { intake: "Intake", open: "Open", closed: "Closed" };
export const ROLE_LABEL: Record<ContactRole, string> = {
  primary_contact: "Primary contact",
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
};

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

/** Whether Specter may read the client's files, and what that means. */
export function Consent({ value }: { value: boolean | null }) {
  const [word, tone, meaning] =
    value === true
      ? ["Allowed", "text-ok", "Specter may read this client's files."]
      : value === false
        ? ["Declined", "text-warn", "Specter won't read this client's files."]
        : ["Not on file", "text-warn", "Specter won't read this client's files until consent is on file."];
  return (
    <>
      <span className={clsx("font-medium", tone)}>{word}</span>
      <span className="mt-0.5 block text-xs text-muted">{meaning}</span>
    </>
  );
}

/** An open task: what, for which matter, when it's due (in the firm's days) and whose it is. */
export function UpcomingTask({ task, now, timeZone }: { task: TaskItem; now: Date; timeZone: string }) {
  const due = task.dueAt ? dueLabel(new Date(task.dueAt), now, timeZone) : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
      <Circle aria-hidden className="size-4 shrink-0 text-icon" />
      <span className="min-w-0 flex-1 text-ink">{task.title}</span>
      {task.matterNumber ? <Badge tone="outline">{task.matterNumber}</Badge> : null}
      <span className={clsx("shrink-0 text-xs whitespace-nowrap", due?.overdue ? "font-medium text-warn" : "text-muted")}>{due ? due.text : "No due date"}</span>
      {task.assigneeName ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
          <Avatar name={task.assigneeName} size="xs" />
          {task.assigneeName}
        </span>
      ) : null}
    </li>
  );
}

/** The client's website, email and phone, each a link with a copy button; nothing when none is on file. */
export function ContactLines({ client, className }: { client: ClientDetail; className?: string }) {
  if (!client.domain && !client.email && !client.phone) return null;
  const tel = client.phone?.replace(/[^\d+]/g, "");
  return (
    <ul className={clsx("flex flex-col", className)}>
      {client.domain ? <ContactLine Icon={Globe} href={`https://${client.domain}`} value={client.domain} what="website" external /> : null}
      {client.email ? <ContactLine Icon={Mail} href={`mailto:${client.email}`} value={client.email} what="email" /> : null}
      {client.phone ? <ContactLine Icon={Phone} href={`tel:${tel}`} value={client.phone} what="phone number" /> : null}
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
