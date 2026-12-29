"use client";

import { BILLABLE_KINDS, BILLABLE_LABELS, formatHours, parseDuration, type BillableKind } from "@spector/core";
import { Clock } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { logMeetingTime, meetingTime } from "@/app/(paper)/(app)/meetings/time-actions";
import { NativeSelect } from "@/components/billing/native-select";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog, Field, Input, Textarea } from "@/components/ui";
import { formatDay } from "@/lib/billing";
import { cn } from "@/lib/cn";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { MeetingTime } from "@/server/meetings/time";

const CLOSED: Record<NonNullable<MeetingTime["closed"]>, string> = {
  matter: "This matter is closed, so it takes no new time.",
  canceled: "This meeting was canceled. If you worked on it all the same, log that on the Time page.",
  not_started: "This meeting hasn't started yet.",
};

/** The person's own time on the meeting, as an entry on Invoicing's Time page. Never anyone else's. */
export function LogTime({ meeting: m, viewerId, actionClass, subClass }: { meeting: MeetingDetail; viewerId: string; actionClass: string; subClass: string }) {
  const { notify } = useShell();
  const [time, setTime] = useState<MeetingTime | null>(null);
  const [hours, setHours] = useState("");
  const [narrative, setNarrative] = useState("");
  const [billable, setBillable] = useState<BillableKind>("billable");
  const [error, setError] = useState<string | null>(null);
  const [opening, open] = useTransition();
  const [saving, save] = useTransition();
  /** Enter twice is one entry: a second would come back as time that's already there. */
  const sending = useRef(false);
  const filed = Boolean(m.matter);

  const start = () =>
    open(async () => {
      const r = await meetingTime(m.id).catch(() => ({ ok: false as const, message: "You're offline. Try again when you're back." }));
      if (!r.ok) return notify(r.message, { tone: "danger" });
      setHours(r.time.minutes === null ? "" : formatHours(r.time.minutes));
      setNarrative(r.time.words);
      setBillable("billable");
      setError(null);
      setTime(r.time);
    });
  const submit = () => {
    if (!time || sending.current) return;
    const minutes = parseDuration(hours);
    if (minutes === null) return setError("Enter the time as 1.5, 1h30m or 90m (up to a day).");
    setError(null);
    sending.current = true;
    save(async () => {
      const sent = { from: viewerId, matter: time.matter.id, day: time.day, logged: time.logged, minutes, narrative, billable };
      const r = await logMeetingTime(m.id, sent).catch(() => ({ ok: false as const, message: "We couldn't tell whether it was saved. Try again: if it was, we'll say so." }));
      sending.current = false;
      if (!r.ok) {
        if ("time" in r && r.time) setTime(r.time);
        return setError(r.message);
      }
      setTime(null);
      notify(`Logged ${formatHours(minutes)} h on ${time.matter.label}`);
    });
  };

  return (
    <>
      <button type="button" className={actionClass} disabled={!filed || opening} onClick={start}>
        <Clock aria-hidden className={cn("mt-0.5 size-4 shrink-0", filed ? "text-ink-2" : "text-muted")} />
        <span className={cn("text-[13px] font-medium", !filed && "text-muted")}>
          Log your time
          <span className={subClass}>{filed ? "On this matter, starting from the meeting's length." : "File the meeting first: time goes on a matter."}</span>
        </span>
      </button>
      <Dialog
        open={time !== null}
        onOpenChange={(to) => {
          if (!to && !saving) setTime(null);
        }}
        title="Log your time"
        description={time ? `${time.matter.label}, ${formatDay(time.day)}` : ""}
      >
        {time ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {time.logged > 0 ? (
              <p className="text-sm text-ink-2">
                You have {formatHours(time.logged)} h on this matter that day already.{" "}
                <Link href={`/invoices/time?week=${time.day}`} className="text-cta-ink underline underline-offset-2">
                  See your time
                </Link>
              </p>
            ) : null}
            {time.closed ? (
              <p className="text-sm text-ink-2">{CLOSED[time.closed]}</p>
            ) : (
              <>
                <Field label="Hours" hint={time.minutes === null ? "The meeting's times don't say how long you worked: 1.5, 1h30m or 90m." : "From the meeting's times. Change it if it ran longer or shorter."}>
                  {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} value={hours} onChange={(e) => setHours(e.target.value)} autoComplete="off" />}
                </Field>
                <Field label="What you did" hint="The client may see this on their invoice.">
                  {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={3} maxLength={2_000} value={narrative} onChange={(e) => setNarrative(e.target.value)} />}
                </Field>
                <Field label="Billing">
                  {({ id }) => (
                    <NativeSelect id={id} value={billable} onChange={(e) => setBillable(e.target.value as BillableKind)}>
                      {BILLABLE_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {BILLABLE_LABELS[k]}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </>
            )}
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" disabled={saving} onClick={() => setTime(null)}>
                {time.closed ? "Close" : "Cancel"}
              </Button>
              {time.closed ? null : (
                <Button type="submit" variant="primary" loading={saving}>
                  Log time
                </Button>
              )}
            </div>
          </form>
        ) : null}
      </Dialog>
    </>
  );
}
