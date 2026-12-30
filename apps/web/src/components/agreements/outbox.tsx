"use client";

import { ago, stampText } from "@spector/core/agreements";
import { clsx } from "clsx";
import { Check, Copy, Mail, MailCheck, PenLine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markOutboxHandled } from "@/app/(paper)/(app)/agreements/actions";
import type { OutboxKind, OutboxMessage } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Badge, Button, type BadgeTone } from "../ui";

/*
 * The outbox: Spector has no email service yet, so each message for a signer waits here for the firm to pass on,
 * by copying its link into their own email, opening it in their mail app, or marking it sent by hand. What was
 * done, by whom and when stays beside it.
 */

export const OUTBOX_KIND: Record<OutboxKind, { label: string; tone: BadgeTone }> = {
  request: { label: "Signing request", tone: "blue" },
  reminder: { label: "Reminder", tone: "warn" },
  completed: { label: "Completed copy", tone: "ok" },
  declined: { label: "Declined", tone: "danger" },
  voided: { label: "Withdrawn", tone: "neutral" },
  reassigned: { label: "No longer needed", tone: "neutral" },
};

const HANDLED: Record<NonNullable<OutboxMessage["handled_how"]>, string> = {
  copied: "Link copied",
  mailed: "Opened in mail app",
  marked: "Marked sent",
  in_app: "Signs in Spector",
};

/** The link as the recipient opens it (to sign, or to a signed copy): this app's address and the message's path. */
export const signingUrl = (path: string) => `${window.location.origin}${path}`;

/** A mailto: for the member's own mail app, the link at the end of the message. */
export function mailtoFor(m: Pick<OutboxMessage, "to_email" | "subject" | "body" | "link_path">): string {
  const body = m.link_path ? `${m.body}\n\n${signingUrl(m.link_path)}` : m.body;
  const to = encodeURIComponent(m.to_email).replace(/%40/g, "@");
  return `mailto:${to}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Copy the link, open it in the mail app, or say it went: each recorded. Nothing for someone who signs in Spector:
 * there's nothing to pass on, and their link is theirs alone.
 */
export function MessageActions(props: { message: OutboxMessage; size?: "xs" | "sm" }) {
  return props.message.handled_how === "in_app" ? null : <PassOnActions {...props} />;
}

function PassOnActions({ message: m, size = "sm" }: { message: OutboxMessage; size?: "xs" | "sm" }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  const record = (how: "copied" | "mailed" | "marked") =>
    start(async () => {
      const r = await markOutboxHandled(m.id, how);
      if (!r.ok) notify(r.message);
      router.refresh();
    });

  const copy = async () => {
    if (!m.link_path) return;
    try {
      await navigator.clipboard.writeText(signingUrl(m.link_path));
    } catch {
      notify("Couldn't copy the link. Open it in your mail app instead.");
      return;
    }
    notify(`Link copied. Paste it in your message to ${m.to_name}.`);
    record("copied");
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {m.link_path ? (
        <Button variant="secondary" size={size} onClick={copy} disabled={busy}>
          <Copy aria-hidden />
          Copy link
        </Button>
      ) : null}
      <Button
        variant="secondary"
        size={size}
        disabled={busy}
        onClick={() => {
          window.location.href = mailtoFor(m);
          record("mailed");
        }}
      >
        <Mail aria-hidden />
        Email
      </Button>
      {m.handled_at ? null : (
        <Button variant="ghost" size={size} disabled={busy} onClick={() => record("marked")}>
          <Check aria-hidden />
          Mark sent
        </Button>
      )}
    </div>
  );
}

/**
 * What happened to a message: waiting, or how it went and who sent it on. `now` is when the page was read, so the
 * server and the browser say the same "2 minutes ago".
 */
export function HandledNote({ message: m, timeZone, now, className }: { message: OutboxMessage; timeZone: string; now: string; className?: string }) {
  if (!m.handled_at || !m.handled_how) return <span className={clsx("text-xs font-medium text-warn", className)}>Waiting to be sent</span>;
  // Someone at the firm: nothing was passed on; they sign from the agreement's page.
  if (m.handled_how === "in_app") {
    return (
      <span className={clsx("inline-flex items-center gap-1 text-xs text-muted", className)} title={stampText(m.handled_at, timeZone)}>
        <PenLine aria-hidden className="size-3.5 text-accent" />
        {HANDLED.in_app}
      </span>
    );
  }
  return (
    <span className={clsx("inline-flex items-center gap-1 text-xs text-muted", className)} title={stampText(m.handled_at, timeZone)}>
      <MailCheck aria-hidden className="size-3.5 text-ok-mark" />
      {HANDLED[m.handled_how]}
      {m.handled_by_name ? ` by ${m.handled_by_name}` : ""} · {ago(m.handled_at, new Date(now), timeZone)}
    </span>
  );
}

/** The outbox page's list: newest first, each message with what it is, who it's for and what to do. */
export function OutboxList({ messages, timeZone, now }: { messages: OutboxMessage[]; timeZone: string; now: string }) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
      {messages.map((m) => (
        <li key={m.id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={OUTBOX_KIND[m.kind].tone}>{OUTBOX_KIND[m.kind].label}</Badge>
              <span className="font-medium text-ink">{m.to_name}</span>
              <span className="truncate text-muted">{m.to_email}</span>
            </p>
            <p className="mt-1 truncate text-xs text-ink-2">
              <Link href={`/agreements/${m.agreement_id}`} className="hover:underline">
                {m.agreement_title}
              </Link>{" "}
              · {m.client_name} · <span title={stampText(m.created_at, timeZone)}>{ago(m.created_at, new Date(now), timeZone)}</span>
            </p>
            <HandledNote message={m} timeZone={timeZone} now={now} className="mt-1" />
          </div>
          <MessageActions message={m} />
        </li>
      ))}
    </ul>
  );
}
