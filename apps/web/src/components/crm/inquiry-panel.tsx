"use client";

import { shortDay, timeRange, zonedParts } from "@spector/core";
import type { FormAnswer } from "@spector/core/intake";
import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { reviewIntake } from "@/app/(paper)/(app)/clients/intake-actions";
import type { InquiryView } from "@/server/intake";
import { Badge, Button, Callout } from "../ui";
import { ConflictHitItem } from "./conflict-hits";

/*
 * The inquiry that made this lead (Phase 3, Slice 1): what the inquirer wrote, and the conflict search on every name
 * they gave, run as the reader so their walls apply. Staff answer no conflict or a conflict. A match is a flag, never
 * a merge: the lead stays its own record until someone decides. A consultation the inquirer booked (Slice 2) shows
 * with a link to its day on Calendar. What a client answered on a form the firm sent them shows the same way. What they
 * answered on a form of the firm's own is listed under each question as it was asked, whatever the form says now.
 */

const REVIEW_BADGE = {
  pending: { tone: "warn", label: "Conflict check to review" },
  clear: { tone: "ok", label: "No conflict" },
  conflict: { tone: "danger", label: "Conflict found" },
} as const;

const HEADING = {
  form: "Inquiry from the intake form",
  profile: "Consultation request from your Spector page",
  sent: "Answers to the intake form",
} as const;

const REVIEW_ERROR = {
  hidden_hits: "Some matches are on matters you can't see. Ask someone on those matters, or an owner, to clear it.",
  not_found: "This inquiry can't be changed any more. Reload the page.",
  unavailable: "The answer couldn't be saved. Try again.",
} as const;

function when(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(
    new Date(iso),
  );
}

/** An answer as it's read: a day in words, several on one line. */
function said({ type, answer }: FormAnswer): string {
  if (type !== "date") return answer.join(", ");
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${answer[0]}T00:00:00Z`));
}

export function InquiryPanel({
  inquiry,
  timeZone,
  readOnly,
  onChanged,
}: {
  inquiry: InquiryView;
  timeZone: string;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState<"clear" | "conflict" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useId();
  const badge = REVIEW_BADGE[inquiry.review];
  // A form the firm sent was to someone it has already.
  const who = inquiry.source === "sent" ? "client" : "inquirer";
  const roleOf = (name: string) => (Object.hasOwn(inquiry.partyRoles, name) ? inquiry.partyRoles[name] : null);
  const hitCount = inquiry.searches.reduce((n, s) => n + s.hits.length, 0);

  async function answer(review: "clear" | "conflict") {
    setSaving(review);
    setError(null);
    try {
      const result = await reviewIntake(inquiry.id, review);
      if (result.ok) onChanged();
      else setError(REVIEW_ERROR[result.error]);
    } catch {
      setError(REVIEW_ERROR.unavailable);
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-labelledby={heading} className="mb-6 rounded-lg border border-line bg-paper p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={heading} className="text-sm font-semibold text-ink">
          {HEADING[inquiry.source]}
        </h2>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        Sent {when(inquiry.createdAt, timeZone)} by {inquiry.name}
        {inquiry.form ? ` · ${inquiry.form} form` : null}
        {inquiry.reviewedAt && inquiry.review !== "pending"
          ? ` · Answered by ${inquiry.reviewedBy ?? "a former member"}, ${when(inquiry.reviewedAt, timeZone)}`
          : null}
      </p>

      <p className="mt-3 text-sm leading-6 whitespace-pre-line text-ink">{inquiry.summary}</p>

      {inquiry.answers.length ? (
        <dl className="mt-3 grid gap-x-6 gap-y-2.5 border-t border-line pt-3 sm:grid-cols-2">
          {inquiry.answers.map((a) => (
            <div key={a.id} className={a.type === "long" ? "sm:col-span-2" : undefined}>
              <dt className="text-xs text-muted">{a.question}</dt>
              <dd className="mt-0.5 text-sm whitespace-pre-line text-ink">{said(a)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {inquiry.booked ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink" data-booked>
          <CalendarCheck aria-hidden className="size-4 shrink-0 text-icon" />
          <span>
            Consultation booked from the form:{" "}
            <Link href={`/calendar?date=${zonedParts(new Date(inquiry.booked.startsAt), timeZone).date}`} className="font-medium underline-offset-2 hover:underline">
              {shortDay(zonedParts(new Date(inquiry.booked.startsAt), timeZone).date)}, {timeRange(inquiry.booked.startsAt, inquiry.booked.endsAt, timeZone)}
            </Link>
          </span>
        </p>
      ) : null}

      {inquiry.matchesClient ? (
        <Callout tone="warn" className="mt-3" title="This may be an existing client">
          The name matches a client of the firm. Spector kept this inquiry as a new lead; merge it into the client only once you&apos;re sure
          they&apos;re the same.
        </Callout>
      ) : null}

      <div className="mt-4">
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">Conflict search</h3>
        {inquiry.searches.map((s) => (
          <div key={s.query} className="mt-2">
            <p className="text-sm text-ink">
              <span className="font-medium">{s.query}</span>
              <span className="text-muted">
                {s.query === inquiry.name ? ` · the ${who}` : ` · named by the ${who}${roleOf(s.query) ? ` as “${roleOf(s.query)}”` : ""}`} ·{" "}
                {s.hits.length === 0 ? "no matches you can see" : `${s.hits.length} ${s.hits.length === 1 ? "match" : "matches"}`}
              </span>
            </p>
            {s.hits.length > 0 ? (
              <ul className="mt-1 border-l-2 border-line pl-3">
                {s.hits.map((h, i) => (
                  <ConflictHitItem key={`${h.kind}:${h.id}:${h.matter?.number ?? ""}:${i}`} hit={h} />
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        {inquiry.hidden > 0 ? (
          <p className="mt-2 text-sm text-warn">
            {inquiry.hidden} more {inquiry.hidden === 1 ? "match is" : "matches are"} on matters you can&apos;t see.
          </p>
        ) : null}
      </div>

      {readOnly ? null : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            variant={inquiry.review === "clear" ? "secondary" : "primary"}
            size="sm"
            disabled={saving !== null || inquiry.review === "clear" || inquiry.hidden > 0}
            onClick={() => void answer("clear")}
          >
            {saving === "clear" ? "Saving…" : "No conflict"}
          </Button>
          <Button size="sm" disabled={saving !== null || inquiry.review === "conflict"} onClick={() => void answer("conflict")}>
            {saving === "conflict" ? "Saving…" : "Conflict found"}
          </Button>
          {inquiry.hidden > 0 ? <span className="text-xs text-muted">Only someone who sees every match can say there&apos;s no conflict.</span> : null}
          {hitCount === 0 && inquiry.hidden === 0 && inquiry.review === "pending" ? (
            <span className="text-xs text-muted">Nothing matched. Check the names yourself before you answer.</span>
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
