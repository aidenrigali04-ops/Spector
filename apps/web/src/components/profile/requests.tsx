"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addRequestToClients, answerRequest } from "@/app/(paper)/(app)/settings/profile/actions";
import { LocalTime } from "@/components/directory/local-time";
import { Button, Field, Textarea } from "@/components/ui";
import type { ProfileRequest, SentInvite } from "@/server/directory";

const CARD = "flex flex-col gap-4 rounded-xl border border-line bg-paper p-5 shadow-xs";

/** One request to the signed-in person: read it, then answer it. */
export function ReceivedRequest({ request: r }: { request: ProfileRequest }) {
  const interview = r.kind === "interview";
  const waiting = r.status === "new";
  return (
    <li className={clsx(CARD, !waiting && "bg-card")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="text-xs text-muted">{interview ? "Interview request" : "Consultation request"}</p>
          <h3 className="mt-0.5 text-base font-medium text-ink">{interview && r.fromFirm ? `${r.fromName}, ${r.fromFirm}` : r.fromName}</h3>
          <p className="text-sm text-muted">
            <a href={`mailto:${r.fromEmail}`} className="text-cta-ink underline-offset-4 hover:underline">
              {r.fromEmail}
            </a>
            {r.fromPhone ? `, ${r.fromPhone}` : null}
          </p>
        </div>
        <p className="text-xs text-muted">
          <LocalTime iso={r.createdAt} />
        </p>
      </div>
      <p className="max-w-[70ch] text-sm leading-relaxed whitespace-pre-line text-ink">{r.message}</p>
      {r.otherParties.length > 0 ? <p className="text-sm text-muted">Also involved: {r.otherParties.join(", ")}</p> : null}
      {!waiting ? <Outcome request={r} mine /> : interview ? <InterviewAnswer request={r} /> : <ConsultationAnswer request={r} />}
    </li>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  ) : null;
}

function ConsultationAnswer({ request: r }: { request: ProfileRequest }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <p className="text-sm text-muted">Adding {r.fromName} to Clients makes a lead and runs your conflict check, so you know before you reply.</p>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const a = await addRequestToClients(r.id);
              if (a.ok) router.push(`/clients/${a.clientId}`);
              else setProblem(a.message);
            })
          }
        >
          Add to Clients
        </Button>
        <Button asChild variant="secondary">
          <a href={`mailto:${r.fromEmail}?subject=${encodeURIComponent("Your consultation request")}`}>Reply by email</a>
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const a = await answerRequest({ id: r.id, answer: "done" });
              if (!a.ok) setProblem(a.message ?? null);
            })
          }
        >
          Mark as done
        </Button>
      </div>
    </>
  );
}

function InterviewAnswer({ request: r }: { request: ProfileRequest }) {
  const [time, setTime] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const answer = (how: "accepted" | "declined") => {
    if (how === "accepted" && !time) return setProblem("Pick one of the times first.");
    start(async () => {
      const a = await answerRequest({ id: r.id, answer: how, time: time ?? undefined, reply });
      if (!a.ok) setProblem(a.message ?? null);
    });
  };
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">Pick a time</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {r.times.map((t) => (
            <label
              key={t}
              className="cursor-pointer rounded-lg border border-line-strong px-3 py-2.5 text-sm text-ink has-checked:border-cta has-checked:bg-cta-soft has-checked:text-cta-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cta"
            >
              <input
                type="radio"
                name={`time-${r.id}`}
                className="sr-only"
                checked={time === t}
                onChange={() => {
                  setTime(t);
                  setProblem(null);
                }}
              />
              <LocalTime iso={t} />
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Reply" optional hint={`${r.fromName} sees this with your answer.`}>
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} rows={2} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} />}
      </Field>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" disabled={pending} onClick={() => answer("accepted")}>
          Confirm time
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => answer("declined")}>
          Decline
        </Button>
      </div>
    </>
  );
}

/** How it ended, for the one who answered (`mine`) or the one who asked. */
function Outcome({ request: r, mine = false }: { request: ProfileRequest; mine?: boolean }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium text-ink">
        {r.status === "accepted" && r.chosenTime ? (
          <>
            Interview on <LocalTime iso={r.chosenTime} />
          </>
        ) : r.status === "declined" ? (
          mine ? "You declined" : "They declined"
        ) : r.status === "done" ? (
          r.clientId ? (
            <Link href={`/clients/${r.clientId}`} className="text-cta-ink underline-offset-4 hover:underline">
              Open {r.fromName} in Clients
            </Link>
          ) : (
            "Done"
          )
        ) : (
          "Waiting for an answer"
        )}
      </p>
      {r.reply ? <p className="whitespace-pre-line text-muted">{r.reply}</p> : null}
    </div>
  );
}

/** An invitation the signed-in person sent to a student. */
export function SentRequest({ request: r }: { request: SentInvite }) {
  return (
    <li className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h3 className="text-base font-medium text-ink">
          {r.toSlug && r.toName ? (
            <a href={`/interns/${r.toSlug}`} className="underline-offset-4 hover:underline">
              {r.toName}
            </a>
          ) : (
            "A student whose page is down"
          )}
        </h3>
        <p className="text-xs text-muted">
          <LocalTime iso={r.createdAt} />
        </p>
      </div>
      <Outcome request={r} />
    </li>
  );
}
