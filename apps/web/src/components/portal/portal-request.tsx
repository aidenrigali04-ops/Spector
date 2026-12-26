"use client";

import { yearDate } from "@spector/core";
import { dayRange, lastOpen, REQUEST_WORDS_MAX, type RequestNoteKind } from "@spector/core/portal";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { sendAnswer } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import type { PortalRequest, RequestAnswer } from "@/server/portal/requests";
import { BRAND_LINK, CARD, FIELD, FirmAlert, FirmButton, FirmField, MUTED, quietButtonClass } from "./firm-page";
import { ANSWER_COPY, NOTHING_SENT, type AnswerState } from "./forms";
import { PortalAccount, useFreshOnReturn } from "./portal-account";
import { PortalFiles } from "./portal-files";
import { PortalCard, PortalFrame } from "./portal-frame";
import { SentFrom } from "./portal-sign-in";
import { useRequestFiles } from "./request-files";

/*
 * One thing the firm asked a client for (Phase 3, Slice 4): what it is and what a good one shows, where it stands, and
 * the ways to answer. They send a photo, a PDF or a few words; or say they don't have it, or need help. Everything but
 * adding a file works before the page's scripts do.
 */

export function PortalRequestView({
  address,
  firm,
  request: r,
  now,
}: {
  address: string;
  firm: PortalFirm;
  request: PortalRequest;
  /** When it was read, so a date reads the same on the server and here. */
  now: string;
}) {
  useFreshOnReturn();
  const date = (at: string | Date) => yearDate(new Date(at), new Date(now), firm.time_zone);
  const dates = r.from && r.to ? dayRange(r.from, r.to) : null;
  // Sent, or said: the keyboard goes to what became of it.
  const outcome = useRef<HTMLElement>(null);
  const said = useRef(r.notes.length);
  useEffect(() => {
    if (said.current === r.notes.length) return;
    said.current = r.notes.length;
    outcome.current?.focus();
  }, [r.notes.length]);
  return (
    <PortalFrame firm={firm} account={<PortalAccount address={address} email={r.email} />}>
      <a href={`/portal/${address}`} className={clsx("-ml-1 inline-flex min-h-11 items-center gap-1 text-sm", BRAND_LINK)}>
        <ChevronLeft aria-hidden className="size-4" />
        Your portal
      </a>
      <h1 className="mt-2 text-2xl font-semibold break-words">{r.what}</h1>
      <p className={clsx("mt-1 text-sm leading-6", MUTED)}>{[r.matter, r.open ? `Open until ${date(lastOpen(r.open_until))}` : null].filter(Boolean).join(" · ")}</p>
      <div className="mt-6 flex flex-col gap-5">
        <Outcome ref={outcome} request={r} firm={firm.firm} date={date} />
        {dates || r.example ? (
          <dl className={clsx(CARD, "flex flex-col gap-4 p-4 text-sm leading-6 sm:px-5")}>
            {dates ? (
              <div>
                <dt className="font-medium">Dates it should cover</dt>
                <dd>{dates}</dd>
              </div>
            ) : null}
            {r.example ? (
              <div>
                <dt className="font-medium">{r.wants === "file" ? "What it should show" : "What they need to know"}</dt>
                <dd className="whitespace-pre-line">{r.example}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {r.wants === "file" ? <Files address={address} request={r} firm={firm.firm} date={date} /> : r.open && r.state !== "sent" ? <Answer address={address} request={r} firm={firm.firm} /> : null}
        {r.open && r.state !== "sent" ? <Otherwise address={address} request={r} firm={firm.firm} /> : null}
        <Earlier request={r} firm={firm.firm} date={date} />
      </div>
    </PortalFrame>
  );
}

/** The last word on it, from either side; nothing while they've yet to answer. */
function Outcome({ ref, request: r, firm, date }: { ref: React.Ref<HTMLElement>; request: PortalRequest; firm: string; date: (at: string) => string }) {
  const last = r.notes.at(-1);
  if (!last) return null;
  const said: Record<RequestNoteKind, { title: string; then: string | null }> = {
    files: { title: `Sent to ${firm}`, then: "They'll look at it. If anything's missing, you'll see it here." },
    answer: { title: `Sent to ${firm}`, then: "They'll look at it. If they need to know more, you'll see it here." },
    none: { title: r.wants === "file" ? `You told ${firm} you don't have it` : `You told ${firm} you don't know`, then: r.wants === "file" ? "If you find it, you can still add it here." : "If you find out, you can still answer here." },
    help: { title: `You asked ${firm} for help`, then: "Their answer will be here." },
    reply: { title: `${firm} answered you`, then: null },
    sent_back: { title: `${firm} sent this back`, then: r.wants === "file" ? "Put right what they ask for, and send it again. The rest can stay." : null },
    accepted: { title: `${firm} has what it needs`, then: "There's nothing more to do here." },
  };
  const { title, then } = said[last.kind];
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="outcome" className={clsx(CARD, "border-l-4 border-l-[var(--brand)] p-4 outline-none sm:px-5")}>
      <h2 id="outcome" className="font-medium">
        {title}
      </h2>
      {last.body ? <p className="mt-1 text-sm leading-6 break-words whitespace-pre-line">{last.body}</p> : null}
      <p className={clsx("mt-1 text-sm leading-6", MUTED)}>{[date(last.at), then].filter(Boolean).join(" · ")}</p>
    </section>
  );
}

/**
 * Sends one kind of answer. Until the page's scripts load, the browser posts it. From then on it's sent from here, so that
 * with no connection the page says so and stays, with what was typed and any photos still in it.
 */
function AnswerForm({
  address,
  id,
  kind,
  check,
  className,
  children,
}: {
  address: string;
  id: string;
  kind: RequestAnswer;
  /** What's in the way of sending it, if anything. */
  check?: (words: string) => string | null;
  className?: string;
  children: (s: { words: string; pending: boolean }) => ReactNode;
}) {
  const [posted, post] = useActionState(sendAnswer, NOTHING_SENT);
  const [state, setState] = useState(posted);
  const [pending, start] = useTransition();
  const [held, setHeld] = useState<string | null>(null);
  const error = held ?? state.error;
  const send = (form: FormData) =>
    start(async () => {
      const next = await sendAnswer(state, form).catch((err: unknown): AnswerState => {
        console.error("[spector] An answer didn't go through", err);
        return { error: ANSWER_COPY.offline, words: String(form.get("words") ?? "") };
      });
      // With the page as the server has it now, not before it.
      startTransition(() => setState(next));
    });
  return (
    <form
      action={post}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const form = new FormData(e.currentTarget);
        const why = check?.(String(form.get("words") ?? "").trim()) ?? null;
        setHeld(why);
        if (!why) send(form);
      }}
      className={clsx("flex flex-col gap-4", className)}
    >
      <SentFrom address={address} token={null} to={id} />
      <input type="hidden" name="kind" value={kind} />
      {children({ words: state.words, pending })}
      {error ? <FirmAlert>{error}</FirmAlert> : null}
    </form>
  );
}

function Words({ label, optional, words, rows = 3 }: { label: string; optional?: boolean; words: string; rows?: number }) {
  return (
    <FirmField label={label} optional={optional}>
      {(field) => <textarea {...field} name="words" rows={rows} maxLength={REQUEST_WORDS_MAX} defaultValue={words} className={clsx(FIELD, "py-2 leading-6")} />}
    </FirmField>
  );
}

function Files({ address, request: r, firm, date }: { address: string; request: PortalRequest; firm: string; date: (at: string) => string }) {
  const its = useRequestFiles(address, r);
  if (!r.open && !its.files.length) return null;
  const more = its.files.some((f) => f.sentAt === null);
  // Sent back, what was sent can go again as it is, with word of why it's right.
  const again = r.state === "theirs" && its.files.some((f) => f.sentAt !== null);
  const check = (words: string) => {
    if (its.hold) return ANSWER_COPY[its.hold];
    if (its.files.some((f) => f.step === "ready" && f.sentAt === null) || (again && words)) return null;
    return again ? ANSWER_COPY.why : ANSWER_COPY.files;
  };
  return (
    <section aria-labelledby="files" className={clsx(CARD, "p-4 sm:p-5")}>
      <h2 id="files" className={clsx(its.files.length ? "mb-3 font-medium" : "sr-only")}>
        {its.files.length ? "Your files" : "Add it"}
      </h2>
      <AnswerForm key={r.notes.length} address={address} id={r.id} kind="files" check={check}>
        {({ words, pending }) => (
          <>
            <PortalFiles its={its} asked={r.from && r.to ? { from: r.from, to: r.to } : null} open={r.open} canTakeBack={r.state === "theirs"} date={date} />
            {r.open && (more || again) ? (
              <>
                <Words label={more ? "Anything they should know?" : "Right as it is? Say why"} optional={more} words={words} rows={2} />
                <FirmButton type="submit" busy={pending} className="sm:self-start">
                  {pending ? "Sending…" : `Send to ${firm}`}
                </FirmButton>
              </>
            ) : null}
          </>
        )}
      </AnswerForm>
    </section>
  );
}

function Answer({ address, request: r, firm }: { address: string; request: PortalRequest; firm: string }) {
  return (
    <section className={clsx(CARD, "p-4 sm:p-5")}>
      <AnswerForm key={r.notes.length} address={address} id={r.id} kind="answer">
        {({ words, pending }) => (
          <>
            <Words label="Your answer" words={words} rows={5} />
            <FirmButton type="submit" busy={pending} className="sm:self-start">
              {pending ? "Sending…" : `Send to ${firm}`}
            </FirmButton>
          </>
        )}
      </AnswerForm>
    </section>
  );
}

/** When they can't send it: each opens where it is, with what to say. */
function Otherwise({ address, request: r, firm }: { address: string; request: PortalRequest; firm: string }) {
  const none = r.wants === "file" ? "I don't have it" : "I don't know";
  return (
    <div className="flex flex-col gap-3">
      {r.state === "none" ? null : (
        <Way title={none}>
          <AnswerForm key={r.notes.length} address={address} id={r.id} kind="none">
            {({ words, pending }) => (
              <>
                <Words label={r.wants === "file" ? "Do you know who might have it?" : "Do you know who might?"} optional words={words} rows={2} />
                <button type="submit" aria-disabled={pending} className={quietButtonClass("sm:self-start")}>
                  {pending ? "Sending…" : `Tell ${firm}`}
                </button>
              </>
            )}
          </AnswerForm>
        </Way>
      )}
      <Way title="I need help">
        <AnswerForm key={r.notes.length} address={address} id={r.id} kind="help">
          {({ words, pending }) => (
            <>
              <Words label="What do you need help with?" words={words} />
              <button type="submit" aria-disabled={pending} className={quietButtonClass("sm:self-start")}>
                {pending ? "Sending…" : `Ask ${firm}`}
              </button>
            </>
          )}
        </AnswerForm>
      </Way>
    </div>
  );
}

function Way({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className={clsx(CARD, "group")}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 text-sm font-medium outline-none focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] sm:px-5 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronRight aria-hidden className={clsx("size-4 shrink-0 transition-transform group-open:rotate-90", MUTED)} />
      </summary>
      <div className="px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>
    </details>
  );
}

/** What each side said before the last of it. */
function Earlier({ request: r, firm, date }: { request: PortalRequest; firm: string; date: (at: string) => string }) {
  const before = r.notes.slice(0, -1);
  if (!before.length) return null;
  const who: Record<RequestNoteKind, string> = {
    files: "You sent files",
    answer: "You answered",
    none: r.wants === "file" ? "You said you don't have it" : "You said you don't know",
    help: "You asked for help",
    reply: `${firm} answered`,
    sent_back: `${firm} sent it back`,
    accepted: `${firm} accepted it`,
  };
  return (
    <details className="text-sm">
      <summary className={clsx("w-fit cursor-pointer py-2", BRAND_LINK)}>What was said before</summary>
      <ol className="mt-1 flex flex-col gap-3">
        {before.map((n) => (
          <li key={`${n.kind}-${n.at}`}>
            <p className={MUTED}>
              {who[n.kind]} · {date(n.at)}
            </p>
            {n.body ? <p className="leading-6 break-words whitespace-pre-line">{n.body}</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Nothing there for whoever is signed in. It doesn't say why, or that there ever was. */
export function NothingHere({ address, firm }: { address: string; firm: PortalFirm }) {
  return (
    <PortalFrame firm={firm} narrow>
      <PortalCard title="This isn't open to you" said={`It may have run out, been withdrawn, or be meant for someone else. Contact ${firm.firm} if you expected it.`}>
        <a href={`/portal/${address}`} className={quietButtonClass("mt-6 w-full")}>
          Go to your portal
        </a>
      </PortalCard>
    </PortalFrame>
  );
}
