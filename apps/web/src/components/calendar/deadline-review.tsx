"use client";

import { countingAssumptions, REVIEW_LABEL, reviewSentence, type ReviewState } from "@spector/core";
import { CircleAlert, CircleCheck, ShieldQuestion } from "lucide-react";
import { useId, useState, useTransition } from "react";
import type { ConfirmResult } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Field, Input, Textarea } from "@/components/ui";
import type { DeadlineReview, WeekEvent } from "@/server/calendar/week";
import { cn } from "@/lib/cn";

export type ConfirmCheck = { date: string; basis: string };

const TONE: Record<ReviewState, { box: string; text: string; icon: typeof CircleCheck }> = {
  pending: { box: "border-warn-line bg-warn-soft", text: "text-warn", icon: ShieldQuestion },
  disagree: { box: "border-danger bg-danger-soft", text: "text-danger", icon: CircleAlert },
  confirmed: { box: "border-line bg-ok-soft", text: "text-ok", icon: CircleCheck },
};

/** The words the core writes, from the review the server read. */
export function reviewWords(r: DeadlineReview): string {
  return reviewSentence({
    state: r.state,
    inputs: r.inputs,
    confirmed: r.confirmed ? { date: r.confirmed.date, by: r.confirmed.by?.name ?? "a former member", inputs: r.confirmed.inputs } : null,
    disagreed: r.disagreed ? { date: r.disagreed.date, by: r.disagreed.by?.name ?? "a former member" } : null,
    confirmers: r.confirmers,
  });
}

/**
 * A critical deadline's second check, on its card (Slice 7a): whether it's pending, confirmed or disputed, how the
 * date was counted, and, for an attorney who didn't prepare it, a form to enter the date independently with its
 * basis. The form never shows the date it's checking against: the attorney counts it themselves.
 */
export function DeadlineReviewPanel({
  event,
  viewerId,
  onConfirm,
}: {
  event: WeekEvent;
  viewerId?: string;
  onConfirm?: (event: WeekEvent, check: ConfirmCheck) => Promise<ConfirmResult>;
}) {
  const deadline = event.deadline!;
  const review = deadline.review!;
  const tone = TONE[review.state];
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [basis, setBasis] = useState("");
  const [error, setError] = useState<{ field?: "date" | "basis"; message: string } | null>(null);
  const [saving, start] = useTransition();
  const headingId = useId();
  const open_ = review.state !== "confirmed" && !deadline.done;
  const canConfirm = open_ && review.mayConfirm && onConfirm !== undefined;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return setError({ field: "date", message: "Enter the date you counted." });
    if (!basis.trim()) return setError({ field: "basis", message: "Say what the date rests on." });
    start(async () => {
      const result = await onConfirm!(event, { date, basis });
      if (result.ok) {
        setOpen(false);
        setError(null);
      } else setError({ field: result.field, message: result.message });
    });
  };

  return (
    <section aria-labelledby={headingId} data-review={review.state} className={cn("mx-4 mb-3 rounded-md border px-3 py-2.5 text-sm", tone.box)}>
      <h3 id={headingId} className={cn("flex items-center gap-1.5 font-semibold", tone.text)}>
        <tone.icon aria-hidden className="size-4 shrink-0" />
        {REVIEW_LABEL[review.state]}
      </h3>
      <p className="mt-1 text-ink [overflow-wrap:anywhere]">{reviewWords(review)}</p>
      {open_ ? (
        <ul aria-label="How it was counted" className="mt-2 grid gap-0.5 text-xs text-ink-2">
          {countingAssumptions(deadline.countDays).map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
      {open_ && !review.mayConfirm && review.preparedBy?.id === viewerId ? (
        <p className="mt-2 text-xs text-ink-2">You prepared it, so another attorney confirms it.</p>
      ) : null}
      {canConfirm && !open ? (
        <Button variant="secondary" size="sm" className="mt-2.5" onClick={() => setOpen(true)}>
          Confirm date
        </Button>
      ) : null}
      {canConfirm && open ? (
        <form onSubmit={submit} className="mt-2.5 grid gap-3" noValidate>
          <p className="text-xs text-ink-2">Count it yourself from the trigger and the rule, then enter the date you reach.</p>
          <Field label="Date you counted" error={error?.field === "date" ? error.message : undefined}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} type="date" aria-describedby={describedBy} invalid={invalid} value={date} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
          <Field label="What it rests on" error={error?.field === "basis" ? error.message : undefined}>
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                rows={2}
                maxLength={1000}
                placeholder="21 days from the affidavit of service; a Friday, no holiday."
                aria-describedby={describedBy}
                invalid={invalid}
                value={basis}
                onChange={(e) => setBasis(e.target.value)}
              />
            )}
          </Field>
          {error && !error.field ? (
            <p role="alert" className="text-xs text-danger">
              {error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              Confirm date
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
