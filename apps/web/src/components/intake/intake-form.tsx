"use client";

import { INQUIRY_PARTIES_MAX, INQUIRY_SUMMARY_MAX, parseAnswer, parseInquiry, type InquiryField, type InquiryKind } from "@spector/core/intake";
import { clsx } from "clsx";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sendAnswer, sendInquiry } from "@/app/(paper)/(intake)/intake/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import { BRAND_LINK, FIELD, FirmAlert, FirmButton, FirmField } from "../portal/firm-page";
import { firstName } from "../portal/names";
import { PlainPage } from "../portal/portal-frame";
import { AfterSending, Call } from "./booking-step";
import { IntakeFrame, PICK } from "./intake-frame";

/*
 * The public intake form (Phase 3, Slice 1), in the firm's published brand: what they need, who else is involved, and
 * how to reach them, one at a time. Sending it says thank you and nothing else, whatever the firm's records hold, then
 * offers the open times for a consultation (Slice 2). Sent to a client the firm has, it asks only what the firm can't
 * answer itself: not who they are, or how to reach them.
 */

type Values = { kind: InquiryKind; name: string; email: string; phone: string; summary: string; others: string[]; website: string };
const EMPTY: Values = { kind: "person", name: "", email: "", phone: "", summary: "", others: [""], website: "" };
type Errors = Partial<Record<InquiryField, string>>;

/** What each step asks: it's checked as they leave it. */
const ASKS = { need: ["kind", "summary"], who: ["otherParties"], reach: ["name", "email", "phone"] } satisfies Record<string, InquiryField[]>;
type Step = keyof typeof ASKS;
const PUBLIC: Step[] = ["need", "who", "reach"];
const SENT: Step[] = ["need", "who"];

/** The client a firm sent the form to, and the link they opened it with. */
export interface SentTo {
  token: string;
  name: string;
  kind: InquiryKind;
  /** The firm hasn't said it acts for them yet. */
  lead: boolean;
}

const SEND_ERROR = {
  busy: "The firm has had a lot of messages in the last hour. Please try again a little later.",
  not_found: "This form is no longer open. Contact the firm another way.",
  invalid: "Something you entered can't be sent. Check the form and try again.",
  unavailable: "Your message couldn't be sent just now. Please try again.",
  link: "This link has run out. Ask the firm for a new one.",
  answered: "These questions have been answered already. Contact the firm if you'd like to add something.",
} as const;

export function IntakeFormView({ address, form, phone, sent: to }: { address: string; form: PortalFirm; phone: string | null; sent?: SentTo }) {
  const steps = to ? SENT : PUBLIC;
  const last = steps.length;
  // The questions, then a time to talk.
  const of = last + 1;
  // Made once per opening, so sending twice (a double click, a retry) is one inquiry.
  const [id] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { step, arrived, go } = useSteps(last);
  const asked = steps[step - 1]!;

  const set = <K extends keyof Values>(field: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [field]: value }));
    const said: InquiryField | null = field === "others" ? "otherParties" : field === "website" ? null : field;
    // "An email or a phone number" is answered by either.
    if (said) setErrors((e) => ({ ...e, [said]: undefined, ...(said === "phone" ? { email: undefined } : null) }));
  };
  const inquiry = { ...values, id, otherParties: values.others.join("\n") };

  /** What's wrong, of what these steps ask; the first of them takes the focus. */
  function wrong(fields: InquiryField[]): boolean {
    const parsed = to ? parseAnswer(inquiry) : parseInquiry(inquiry);
    const found = parsed.ok ? {} : (Object.fromEntries(Object.entries(parsed.errors).filter(([f]) => fields.includes(f as InquiryField))) as Errors);
    setErrors(found);
    if (!Object.keys(found).length) return false;
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
    return true;
  }

  async function submit() {
    if (wrong(ASKS[asked])) return;
    if (step < last) return go(step + 1);
    // Back and Forward can pass a step by: what it asks is still asked.
    for (let s = 1; s < last; s++) if (wrong(ASKS[steps[s - 1]!])) return go(s);
    setSending(true);
    setSendError(null);
    try {
      const result = to ? await sendAnswer(address, to.token, inquiry) : await sendInquiry(address, inquiry);
      if (result.ok) setSent(true);
      else setSendError(SEND_ERROR[result.error]);
    } catch {
      setSendError(SEND_ERROR.unavailable);
    } finally {
      setSending(false);
    }
  }

  const { kind, name } = to ?? values;
  if (sent) {
    return (
      <AfterSending
        address={address}
        firm={form}
        phone={phone}
        thanks={kind === "person" ? `Thank you, ${firstName(name)}` : "Thank you"}
        of={of}
        next={to && !to.lead ? `Someone from ${form.firm} reads this and gets in touch if they need anything else.` : undefined}
      />
    );
  }

  const business = values.kind === "organization";
  const [title, said] = {
    need: to
      ? [kind === "person" ? `Hello, ${firstName(name)}` : `Hello, ${name}`, `${form.firm} has a few questions for you. They only take a few minutes.`]
      : [`Contact ${form.firm}`, "It only takes a few minutes. Leave out anything you'd want kept private for now: they'll check they can help first."],
    who: ["Who else is involved?", `The other side, a business, a family member. ${form.firm} checks that it isn't already working for any of them. If there's nobody, go on.`],
    reach: ["How can we reach you?", `Someone from ${form.firm} will use these to get back to you.`],
  }[asked] as [string, string];
  return (
    <IntakeFrame firm={form} step={step} of={of} at={String(step)} arrived={arrived} title={title} said={said}>
      <form
        ref={formRef}
        noValidate
        aria-label={title}
        onSubmit={(e) => {
          e.preventDefault();
          if (!sending) void submit();
        }}
      >
        <div className="flex flex-col gap-7">
          {asked === "need" ? (
            <>
              {to ? null : <WhoFor kind={values.kind} onChange={(kind) => set("kind", kind)} />}
              <FirmField label="What do you need help with?" error={errors.summary} hint="A few sentences is plenty.">
                {(field) => (
                  <textarea
                    {...field}
                    value={values.summary}
                    maxLength={INQUIRY_SUMMARY_MAX}
                    rows={5}
                    onChange={(e) => set("summary", e.target.value)}
                    className={clsx(FIELD, "resize-y py-3.5 leading-normal")}
                  />
                )}
              </FirmField>
            </>
          ) : asked === "who" ? (
            <>
              <Others names={values.others} error={errors.otherParties} onChange={(names) => set("others", names)} />
              {to?.lead ? <NotYet firm={form.firm} /> : null}
            </>
          ) : (
            <>
              <TextField
                label={business ? "Business name" : "Your name"}
                value={values.name}
                onChange={(v) => set("name", v)}
                error={errors.name}
                autoComplete={business ? "organization" : "name"}
              />
              <div className="grid gap-x-3.5 gap-y-7 sm:grid-cols-2">
                <TextField label="Email" type="email" value={values.email} onChange={(v) => set("email", v)} error={errors.email} autoComplete="email" />
                <TextField label="Phone" type="tel" value={values.phone} onChange={(v) => set("phone", v)} error={errors.phone} autoComplete="tel" optional />
              </div>
              <NotYet firm={form.firm} />
            </>
          )}
          {/* For form-filling robots only: hidden from people and screen readers. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set("website", e.target.value)} />
            </label>
          </div>
        </div>

        {sendError && step === last ? (
          <div className="mt-6">
            <FirmAlert>{sendError}</FirmAlert>
          </div>
        ) : null}

        <div className="mt-8 flex flex-wrap-reverse items-center justify-between gap-x-4 gap-y-2">
          {step > 1 ? (
            <button type="button" onClick={() => window.history.back()} className={clsx("min-h-[54px] px-1 text-[17px]", BRAND_LINK)}>
              Back
            </button>
          ) : null}
          <FirmButton type="submit" busy={sending} className="ml-auto max-sm:w-full sm:min-w-[134px]">
            {sending ? "Sending…" : step < last ? "Continue" : "Send to the firm"}
          </FirmButton>
        </div>
      </form>
    </IntakeFrame>
  );
}

/**
 * The step they're on. Each one is a step of the browser's history too, so a phone's Back goes to the question before
 * and keeps what they wrote, instead of leaving the form.
 */
function useSteps(last: number) {
  const [step, setStep] = useState(1);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const moved = (e: PopStateEvent) => {
      const to = Number((e.state as { intake?: number } | null)?.intake ?? 1);
      setStep(to >= 1 && to <= last ? to : 1);
      setArrived(true);
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [last]);
  const go = (to: number) => {
    // With the router's own state kept: it reloads a page whose history it doesn't know.
    window.history.pushState({ ...(window.history.state as object | null), intake: to }, "");
    setStep(to);
    setArrived(true);
  };
  return { step, arrived, go };
}

function WhoFor({ kind, onChange }: { kind: InquiryKind; onChange: (kind: InquiryKind) => void }) {
  return (
    <fieldset>
      <legend className="font-semibold">Who is this for?</legend>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {(
          [
            ["person", "Me"],
            ["organization", "A business"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className={clsx(PICK, "flex min-h-[54px] cursor-pointer items-center justify-center px-4 text-[17px]")}>
            <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => onChange(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Said on the last step, before they send it. */
function NotYet({ firm }: { firm: string }) {
  return (
    <p className="rounded-md bg-[var(--brand-soft)] px-5 py-4 text-pretty">
      Sending this doesn&apos;t make you a client yet, and it isn&apos;t confidential legal advice. {firm} first checks that it can take your case.
    </p>
  );
}

/** Everyone else involved, a name each: the firm checks every one of them. */
function Others({ names, error, onChange }: { names: string[]; error?: string; onChange: (names: string[]) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const focus = (n: number) => requestAnimationFrame(() => list.current?.querySelectorAll("input")[n]?.focus());
  return (
    <div ref={list} className="flex flex-col gap-4.5">
      {names.map((name, i) => (
        <FirmField
          key={i}
          label={
            <>
              Person or business
              {i ? <span className="sr-only"> {i + 1}</span> : null}
            </>
          }
          error={i === 0 ? error : undefined}
        >
          {(field) => (
            <div className="flex gap-2">
              <input
                {...field}
                value={name}
                autoComplete="off"
                onChange={(e) => onChange(names.map((n, k) => (k === i ? e.target.value : n)))}
                className={clsx(FIELD, "h-[54px] min-w-0 flex-1")}
              />
              {names.length > 1 ? (
                <button
                  type="button"
                  aria-label={name.trim() ? `Remove ${name.trim()}` : `Remove person or business ${i + 1}`}
                  onClick={() => {
                    onChange(names.filter((_, k) => k !== i));
                    focus(Math.max(0, i - 1));
                  }}
                  className="inline-flex size-[54px] shrink-0 items-center justify-center rounded-md text-[#545d6e] outline-offset-2 outline-[var(--brand-soft-text)] hover:bg-[#f1f3f6] focus-visible:outline-2"
                >
                  <X aria-hidden className="size-5" />
                </button>
              ) : null}
            </div>
          )}
        </FirmField>
      ))}
      {names.length < INQUIRY_PARTIES_MAX ? (
        <button
          type="button"
          onClick={() => {
            onChange([...names, ""]);
            focus(names.length);
          }}
          className="inline-flex min-h-[54px] items-center justify-center gap-2 rounded-md border-2 border-dashed border-[var(--brand-soft-text)] font-semibold text-[var(--brand-soft-text)] outline-offset-2 outline-[var(--brand-soft-text)] hover:bg-[var(--brand-soft)] focus-visible:outline-2"
        >
          <Plus aria-hidden className="size-5" />
          Add someone else
        </button>
      ) : null}
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  optional,
  type = "text",
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  type?: "text" | "email" | "tel";
  autoComplete?: string;
}) {
  return (
    <FirmField label={label} error={error} hint={hint} optional={optional}>
      {(field) => <input {...field} value={value} type={type} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} className={clsx(FIELD, "h-[54px]")} />}
    </FirmField>
  );
}

/** While the form loads: its shape, nothing of any firm. */
export function IntakeSkeleton() {
  return (
    <div aria-busy className="flex flex-1 flex-col">
      <span className="sr-only">Loading</span>
      <div className="h-[340px] bg-[#e3e6ec]" />
      <div className="px-5 md:px-10">
        <div className="mx-auto -mt-[84px] h-[420px] w-full max-w-[820px] animate-pulse rounded-lg bg-[#f1f3f6]" />
      </div>
    </div>
  );
}

/** An address no firm has published: said plainly, nothing else shown. */
export const NoIntakeForm = () => <PlainPage title="This form isn't available" said="Check the address you were given, or contact the firm another way." />;

/** A link the firm sent that opens nothing any more, or never did: which of the two isn't said. */
export function FormLinkOver({ firm, phone }: { firm: PortalFirm; phone: string | null }) {
  return (
    <IntakeFrame firm={firm} step={null} at="over" arrived={false} eyebrow={null} title="This link doesn't open any more" said={`Links to these questions work for 14 days. Ask ${firm.firm} for a new one.`}>
      {phone ? <Call phone={phone} ask="Need a new link?" /> : <p className="text-lg">Reply to the message the link came in, and they&apos;ll send you another.</p>}
    </IntakeFrame>
  );
}

/** They, or someone they passed the link to, have answered: nothing of what was said is shown. */
export function FormAnswered({ firm, phone }: { firm: PortalFirm; phone: string | null }) {
  return (
    <IntakeFrame firm={firm} step={null} at="answered" arrived={false} title="You've answered these questions" said={`${firm.firm} has your answers.`}>
      {phone ? <Call phone={phone} /> : <p className="text-lg">You can close this page. To add something, contact them the way you usually do.</p>}
    </IntakeFrame>
  );
}
