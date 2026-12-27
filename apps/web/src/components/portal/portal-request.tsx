"use client";

import { yearDate } from "@spector/core";
import { dayRange, lastOpen, REQUEST_WORDS_MAX, type RequestNoteKind } from "@spector/core/portal";
import { clsx } from "clsx";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { sendAnswer } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import type { PortalRequest, RequestAnswer } from "@/server/portal/requests";
import { BRAND_LINK, CARD, FIELD, FirmAlert, FirmButton, FirmField, firmButtonClass, MUTED, quietButtonClass } from "./firm-page";
import { ANSWER_COPY, NOTHING_SENT, type AnswerState } from "./forms";
import { useFreshOnReturn } from "./portal-account";
import { PortalFiles } from "./portal-files";
import { PortalFrame } from "./portal-frame";
import { SentPages } from "./portal-pictures";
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
  say = null,
  now,
}: {
  address: string;
  firm: PortalFirm;
  request: PortalRequest;
  /** They pressed that they don't have it, on the way here: it's open for what to say. */
  say?: "none" | null;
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
  const guide =
    dates || r.example ? (
      <dl className="flex flex-col gap-5 text-[17px] leading-relaxed">
        {dates ? (
          <div>
            <dt className="font-semibold">Dates it should cover</dt>
            <dd className="mt-0.5 text-[#3d4556]">{dates}</dd>
          </div>
        ) : null}
        {r.example ? (
          <div>
            <dt className="font-semibold">{r.wants === "file" ? "What it should show" : "What they need to know"}</dt>
            <dd className="mt-0.5 break-words whitespace-pre-line text-[#3d4556]">{r.example}</dd>
          </div>
        ) : null}
      </dl>
    ) : null;
  return (
    <PortalFrame firm={firm} right={<BackToPortal address={address} />}>
      <div className="flex flex-col gap-x-18 gap-y-8 lg:flex-row lg:items-start">
        <div className="min-w-0 lg:w-[340px] lg:shrink-0">
          {r.open ? <p className="mb-3 font-semibold text-[var(--brand-soft-text)]">Open until {date(lastOpen(r.open_until))}</p> : null}
          <h1 className="text-[clamp(30px,3.6vw,42px)] leading-[1.1] font-semibold tracking-[-0.02em] text-balance break-words">{r.what}</h1>
          <p className="mt-3 text-lg leading-snug break-words text-[#3d4556]">{r.matter}</p>
          {/* Until they've answered. Then what became of it comes first, and this goes under it for as long as it's theirs to do. */}
          {r.notes.length ? null : guide ? <div className="mt-7">{guide}</div> : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <Outcome ref={outcome} address={address} request={r} firm={firm.firm} date={date} />
          {r.notes.length && guide && r.open && r.state !== "sent" ? <div className={clsx(CARD, "p-5 sm:p-7")}>{guide}</div> : null}
          {r.wants === "file" ? <Files address={address} request={r} firm={firm.firm} date={date} /> : r.open && r.state !== "sent" ? <Answer address={address} request={r} firm={firm.firm} /> : null}
          {r.open && r.state !== "sent" ? <Otherwise address={address} request={r} firm={firm.firm} say={say} /> : null}
          <Earlier request={r} firm={firm.firm} date={date} />
        </div>
      </div>
    </PortalFrame>
  );
}

function BackToPortal({ address }: { address: string }) {
  return (
    <a
      href={`/portal/${address}`}
      className="-mr-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-[15px] font-semibold underline-offset-[3px] outline-offset-[-2px] outline-current hover:underline focus-visible:outline-2"
    >
      Back to your portal
    </a>
  );
}

/** Theirs is done, on the firm's colour; sent back, in amber; anything else said, on the colour's tint. */
const TONE: Record<RequestNoteKind, string> = {
  files: "bg-[var(--brand)] text-[var(--brand-on)]",
  answer: "bg-[var(--brand)] text-[var(--brand-on)]",
  accepted: "bg-[var(--brand)] text-[var(--brand-on)]",
  sent_back: "bg-[#fff4de]",
  reply: "bg-[var(--brand-soft)]",
  none: "bg-[var(--brand-soft)]",
  help: "bg-[var(--brand-soft)]",
};

/** The last word on it, from either side; nothing while they've yet to answer. */
function Outcome({ ref, address, request: r, firm, date }: { ref: React.Ref<HTMLElement>; address: string; request: PortalRequest; firm: string; date: (at: string) => string }) {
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
  const done = last.kind === "files" || last.kind === "answer" || last.kind === "accepted";
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="outcome" className={clsx("flex overflow-hidden rounded-lg outline-none max-sm:flex-col", TONE[last.kind])}>
      <div className={clsx("min-w-0 flex-1", done ? "p-6 sm:p-9" : "p-5 sm:p-7")}>
        <h2 id="outcome" className={clsx("font-semibold text-balance break-words", done ? "text-[clamp(26px,3vw,34px)] leading-[1.14] tracking-[-0.015em]" : "text-[22px] leading-tight")}>
          {title}
        </h2>
        {last.body ? <p className="mt-2 text-lg leading-relaxed break-words whitespace-pre-line">{last.body}</p> : null}
        <p className={clsx("mt-2 text-[16px] leading-relaxed", last.kind === "sent_back" ? "text-[#5c4a22]" : done ? null : "text-[#3d4556]")}>{[date(last.at), then].filter(Boolean).join(" · ")}</p>
        {done ? (
          <a href={`/portal/${address}`} className={firmButtonClass("mt-6 bg-white! text-[var(--brand-soft-text)]! outline-white! hover:bg-[var(--brand-soft)]! max-sm:w-full")}>
            Go to your portal
          </a>
        ) : null}
      </div>
      {last.kind === "files" ? (
        <div className="flex shrink-0 items-end justify-center max-sm:h-[150px] max-sm:items-start sm:w-[230px]">
          <SentPages className="w-[230px]" />
        </div>
      ) : null}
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
      className={clsx("flex flex-col gap-5", className)}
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
      {(field) => <textarea {...field} name="words" rows={rows} maxLength={REQUEST_WORDS_MAX} defaultValue={words} className={clsx(FIELD, "py-3 leading-relaxed")} />}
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
    <section aria-labelledby="files" className={its.files.length ? clsx(CARD, "p-5 sm:p-7") : undefined}>
      <h2 id="files" className={clsx(its.files.length ? "mb-4 text-[22px] leading-tight font-semibold" : "sr-only")}>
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
    <section className={clsx(CARD, "p-5 sm:p-7")}>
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
function Otherwise({ address, request: r, firm, say }: { address: string; request: PortalRequest; firm: string; say: "none" | null }) {
  const none = r.wants === "file" ? "I don't have it" : "I don't know";
  return (
    <div className="grid items-start gap-3 sm:not-has-[details[open]]:grid-cols-2">
      {r.state === "none" ? null : (
        <Way id="say-none" title={none} open={say === "none"}>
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

function Way({ id, title, open, children }: { id?: string; title: string; open?: boolean; children: ReactNode }) {
  return (
    <details id={id} open={open} className="rounded-md border-[1.5px] border-[#c4cad5] bg-white open:rounded-lg">
      <summary className="flex min-h-[50px] cursor-pointer list-none items-center justify-center rounded-md px-5 font-semibold outline-offset-2 outline-[var(--brand-soft-text)] hover:bg-[#f1f3f6] focus-visible:outline-2 in-open:justify-start in-open:pt-3 in-open:text-lg in-open:hover:bg-transparent sm:in-open:px-7 [&::-webkit-details-marker]:hidden">
        {title}
      </summary>
      <div className="px-5 pt-2 pb-5 sm:px-7 sm:pb-7">{children}</div>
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
    <details>
      <summary className={clsx("flex min-h-11 w-fit cursor-pointer items-center", BRAND_LINK)}>What was said before</summary>
      <ol className="mt-1 flex flex-col gap-4">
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
    <PortalFrame firm={firm}>
      <div className="max-w-[560px]">
        <h1 className="text-[clamp(30px,3.6vw,42px)] leading-[1.1] font-semibold tracking-[-0.02em] text-balance">This isn&apos;t open to you</h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-[#3d4556]">It may have run out, been withdrawn, or be meant for someone else. Contact {firm.firm} if you expected it.</p>
        <a href={`/portal/${address}`} className={firmButtonClass("mt-8 max-sm:w-full")}>
          Go to your portal
        </a>
      </div>
    </PortalFrame>
  );
}
