"use client";

import { INQUIRY_PARTIES_MAX, INQUIRY_SUMMARY_MAX, parseInquiry, type InquiryField, type InquiryKind } from "@spector/core/intake";
import { clsx } from "clsx";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sendInquiry } from "@/app/(paper)/(intake)/intake/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import { BRAND_LINK, FIELD, FirmAlert, FirmButton, FirmField } from "../portal/firm-page";
import { firstName } from "../portal/names";
import { PlainPage } from "../portal/portal-frame";
import { AfterSending } from "./booking-step";
import { IntakeFrame, PICK, STEPS } from "./intake-frame";

/*
 * The public intake form (Phase 3, Slice 1), in the firm's published brand: what they need, who else is involved, and
 * how to reach them, one at a time. Sending it says thank you and nothing else, whatever the firm's records hold, then
 * offers the open times for a consultation (Slice 2).
 */

type Values = { kind: InquiryKind; name: string; email: string; phone: string; summary: string; others: string[]; website: string };
const EMPTY: Values = { kind: "person", name: "", email: "", phone: "", summary: "", others: [""], website: "" };
type Errors = Partial<Record<InquiryField, string>>;

/** What each step asks: it's checked as they leave it. */
const ASKS: Record<number, InquiryField[]> = { 1: ["kind", "summary"], 2: ["otherParties"], 3: ["name", "email", "phone"] };
const LAST = STEPS - 1;

const SEND_ERROR = {
  busy: "The firm has had a lot of messages in the last hour. Please try again a little later.",
  not_found: "This form is no longer open. Contact the firm another way.",
  invalid: "Something you entered can't be sent. Check the form and try again.",
  unavailable: "Your message couldn't be sent just now. Please try again.",
} as const;

export function IntakeFormView({ address, form, phone }: { address: string; form: PortalFirm; phone: string | null }) {
  // Made once per opening, so sending twice (a double click, a retry) is one inquiry.
  const [id] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { step, arrived, go } = useSteps();

  const set = <K extends keyof Values>(field: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [field]: value }));
    const said: InquiryField | null = field === "others" ? "otherParties" : field === "website" ? null : field;
    // "An email or a phone number" is answered by either.
    if (said) setErrors((e) => ({ ...e, [said]: undefined, ...(said === "phone" ? { email: undefined } : null) }));
  };
  const inquiry = { ...values, id, otherParties: values.others.join("\n") };

  /** What's wrong, of what these steps ask; the first of them takes the focus. */
  function wrong(fields: InquiryField[]): boolean {
    const parsed = parseInquiry(inquiry);
    const found = parsed.ok ? {} : (Object.fromEntries(Object.entries(parsed.errors).filter(([f]) => fields.includes(f as InquiryField))) as Errors);
    setErrors(found);
    if (!Object.keys(found).length) return false;
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
    return true;
  }

  async function submit() {
    if (wrong(ASKS[step]!)) return;
    if (step < LAST) return go(step + 1);
    // Back and Forward can pass a step by: what it asks is still asked.
    for (let s = 1; s < LAST; s++) if (wrong(ASKS[s]!)) return go(s);
    setSending(true);
    setSendError(null);
    try {
      const result = await sendInquiry(address, inquiry);
      if (result.ok) setSent(true);
      else setSendError(SEND_ERROR[result.error]);
    } catch {
      setSendError(SEND_ERROR.unavailable);
    } finally {
      setSending(false);
    }
  }

  if (sent) return <AfterSending address={address} firm={form} phone={phone} thanks={values.kind === "person" ? `Thank you, ${firstName(values.name)}` : "Thank you"} />;

  const business = values.kind === "organization";
  const [title, said] = {
    1: [`Contact ${form.firm}`, "It only takes a few minutes. Leave out anything you'd want kept private for now: they'll check they can help first."],
    2: ["Who else is involved?", `The other side, a business, a family member. ${form.firm} checks that it isn't already working for any of them. If there's nobody, go on.`],
    3: ["How can we reach you?", `Someone from ${form.firm} will use these to get back to you.`],
  }[step as 1 | 2 | 3] as [string, string];
  return (
    <IntakeFrame firm={form} step={step} at={String(step)} arrived={arrived} title={title} said={said}>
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
          {step === 1 ? (
            <>
              <fieldset>
                <legend className="font-semibold">Who is this for?</legend>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {(
                    [
                      ["person", "Me"],
                      ["organization", "A business"],
                    ] as const
                  ).map(([kind, label]) => (
                    <label key={kind} className={clsx(PICK, "flex min-h-[54px] cursor-pointer items-center justify-center px-4 text-[17px]")}>
                      <input type="radio" name="kind" value={kind} checked={values.kind === kind} onChange={() => set("kind", kind)} className="sr-only" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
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
          ) : step === 2 ? (
            <Others names={values.others} error={errors.otherParties} onChange={(names) => set("others", names)} />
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
              <p className="rounded-md bg-[var(--brand-soft)] px-5 py-4 text-pretty">
                Sending this doesn&apos;t make you a client yet, and it isn&apos;t confidential legal advice. {form.firm} first checks that it can take your case.
              </p>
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

        {sendError && step === LAST ? (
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
            {sending ? "Sending…" : step < LAST ? "Continue" : "Send to the firm"}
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
function useSteps() {
  const [step, setStep] = useState(1);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const moved = (e: PopStateEvent) => {
      const to = Number((e.state as { intake?: number } | null)?.intake ?? 1);
      setStep(to >= 1 && to <= LAST ? to : 1);
      setArrived(true);
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);
  const go = (to: number) => {
    // With the router's own state kept: it reloads a page whose history it doesn't know.
    window.history.pushState({ ...(window.history.state as object | null), intake: to }, "");
    setStep(to);
    setArrived(true);
  };
  return { step, arrived, go };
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
