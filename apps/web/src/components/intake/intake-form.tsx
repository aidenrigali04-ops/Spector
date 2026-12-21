"use client";

import { brandTheme } from "@spector/core";
import { INQUIRY_SUMMARY_MAX, parseInquiry, type InquiryField, type InquiryKind } from "@spector/core/intake";
import { clsx } from "clsx";
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { sendInquiry } from "@/app/(paper)/(intake)/intake/[address]/actions";
import { BookingStep } from "./booking-step";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";
import type { IntakeForm } from "@/server/intake";

/*
 * The public intake form (Phase 3, Slice 1), in the firm's published brand. Styled through brandTheme()'s variables
 * and fixed light colours, as the brand previews are: a firm's page looks the same whatever the visitor's device
 * theme. Sending it says thank you and nothing else, whatever the firm's records hold, then offers the open times
 * for a consultation (Slice 2).
 */

const INK = "text-[#161a24]";
const MUTED = "text-[#5d6575]";
const FIELD =
  "w-full rounded-md border border-[#cfd4dc] bg-white px-3 text-base text-[#161a24] shadow-[0_1px_1px_rgb(14_20_34/0.04)] outline-none placeholder:text-[#8a91a0] focus-visible:border-[var(--brand)] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] aria-invalid:border-[#c41d3a]";

type Values = { kind: InquiryKind; name: string; email: string; phone: string; summary: string; otherParties: string; website: string };
const EMPTY: Values = { kind: "person", name: "", email: "", phone: "", summary: "", otherParties: "", website: "" };

const SEND_ERROR = {
  busy: "The firm has had a lot of messages in the last hour. Please try again a little later.",
  not_found: "This form is no longer open. Contact the firm another way.",
  invalid: "Something you entered can't be sent. Check the form and try again.",
  unavailable: "Your message couldn't be sent just now. Please try again.",
} as const;

export function IntakeFormView({ address, form }: { address: string; form: IntakeForm }) {
  const theme = { ...brandTheme(form), fontFamily: "var(--brand-font)" } as CSSProperties;
  // Made once per opening, so sending twice (a double click, a retry) is one inquiry.
  const [id] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<InquiryField, string>>>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (field: keyof Values) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    if (field in errors) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  async function submit() {
    const parsed = parseInquiry({ ...values, id });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      // The first field with something to fix takes the focus, so a keyboard or screen reader lands on it.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const result = await sendInquiry(address, { ...values, id });
      if (result.ok) setSent(true);
      else setSendError(SEND_ERROR[result.error]);
    } catch {
      setSendError(SEND_ERROR.unavailable);
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={theme} className={clsx("flex flex-1 flex-col", BRAND_FONT_VARIABLES, INK)}>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 py-10 sm:py-14">
        <FirmMark form={form} />
        {sent ? (
          <>
            <section aria-live="polite" className="mt-8 rounded-lg border border-[#e3e6ec] bg-white p-6 shadow-[0_1px_2px_rgb(14_20_34/0.06)]">
              <CircleCheck aria-hidden className="size-6 text-[var(--brand)]" />
              <h1 className="mt-3 text-xl font-semibold">Thank you. {form.firm} has your message.</h1>
              <p className={clsx("mt-2 text-sm leading-6", MUTED)}>
                Someone from the firm will be in touch using the details you gave. Sending this doesn&apos;t make you a client of the firm yet, and
                nothing you&apos;ve shared is confidential advice until they confirm they can take your matter.
              </p>
            </section>
            <BookingStep address={address} />
          </>
        ) : (
          <form
            ref={formRef}
            noValidate
            aria-labelledby="intake-title"
            className="mt-8 rounded-lg border border-[#e3e6ec] bg-white p-6 shadow-[0_1px_2px_rgb(14_20_34/0.06)] sm:p-8"
            onSubmit={(e) => {
              e.preventDefault();
              if (!sending) void submit();
            }}
          >
            <h1 id="intake-title" className="text-xl font-semibold">
              Contact {form.firm}
            </h1>
            <p className={clsx("mt-1.5 text-sm leading-6", MUTED)}>
              Tell the firm a little about what you need. Please don&apos;t include anything confidential yet: they&apos;ll check they can help
              first.
            </p>

            <fieldset className="mt-6">
              <legend className="text-sm font-medium">Who is this for?</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ["person", "Me"],
                    ["organization", "A business"],
                  ] as const
                ).map(([kind, label]) => (
                  <label
                    key={kind}
                    className={clsx(
                      "flex h-10 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-focus-visible:shadow-[0_0_0_3px_var(--brand-soft)]",
                      values.kind === kind ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-text)]" : "border-[#cfd4dc] bg-white",
                    )}
                  >
                    <input type="radio" name="kind" value={kind} checked={values.kind === kind} onChange={() => set("kind")(kind)} className="sr-only" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="mt-5 flex flex-col gap-5">
              <TextField
                label={values.kind === "organization" ? "Business name" : "Your name"}
                value={values.name}
                onChange={set("name")}
                error={errors.name}
                autoComplete={values.kind === "organization" ? "organization" : "name"}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <TextField label="Email" type="email" value={values.email} onChange={set("email")} error={errors.email} autoComplete="email" />
                <TextField label="Phone" type="tel" value={values.phone} onChange={set("phone")} error={errors.phone} autoComplete="tel" optional />
              </div>
              <TextField
                label="What do you need help with?"
                multiline
                value={values.summary}
                onChange={set("summary")}
                error={errors.summary}
                hint="A few sentences is plenty."
                maxLength={INQUIRY_SUMMARY_MAX}
              />
              <TextField
                label="Anyone else involved"
                multiline
                rows={3}
                value={values.otherParties}
                onChange={set("otherParties")}
                error={errors.otherParties}
                hint="The other side, a business, a landlord, an employer: one name per line. The firm checks it can act for you."
                optional
              />
              {/* For form-filling robots only: hidden from people and screen readers. */}
              <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  Website
                  <input tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set("website")(e.target.value)} />
                </label>
              </div>
            </div>

            {sendError ? (
              <p role="alert" className="mt-5 flex items-start gap-2 rounded-md bg-[#fdf0f2] px-3 py-2.5 text-sm text-[#a3172f]">
                <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {sendError}
              </p>
            ) : null}

            <button
              type="submit"
              aria-disabled={sending}
              className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--brand)] px-4 text-base font-medium text-[var(--brand-on)] hover:bg-[var(--brand-hover)] focus-visible:shadow-[0_0_0_3px_var(--brand-soft)] focus-visible:outline-none aria-disabled:opacity-70 sm:w-auto"
            >
              {sending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
              {sending ? "Sending…" : "Send to the firm"}
            </button>
          </form>
        )}
      </main>
      <Footer form={form} />
    </div>
  );
}

function FirmMark({ form }: { form: IntakeForm }) {
  if (form.logo) {
    // eslint-disable-next-line @next/next/no-img-element -- a data URL from the firm's published kit
    return <img src={form.logo} alt={form.firm} className="h-10 w-auto max-w-[220px] object-contain object-left" />;
  }
  return <p className="text-lg font-semibold text-[var(--brand)]">{form.firm}</p>;
}

function Footer({ form }: { form: IntakeForm }) {
  return (
    <footer className={clsx("mx-auto w-full max-w-xl px-5 pb-8 text-xs leading-5", MUTED)}>
      {form.footer ? <p className="whitespace-pre-line">{form.footer}</p> : null}
      {form.privacy_url ? (
        <a href={form.privacy_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block underline underline-offset-2">
          Privacy policy
        </a>
      ) : null}
    </footer>
  );
}

function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  optional,
  multiline,
  rows = 5,
  type = "text",
  autoComplete,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  multiline?: boolean;
  rows?: number;
  type?: "text" | "email" | "tel";
  autoComplete?: string;
  maxLength?: number;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const common = {
    id,
    value,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": note ? noteId : undefined,
    maxLength,
  } as const;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional ? <span className={clsx("ml-0.5 font-normal", MUTED)}> Optional</span> : null}
      </label>
      {multiline ? (
        <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} className={clsx(FIELD, "resize-y py-2 leading-6")} />
      ) : (
        <input {...common} type={type} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} className={clsx(FIELD, "h-11")} />
      )}
      {note ? (
        <p id={noteId} className={clsx("flex items-start gap-1.5 text-xs leading-5", error ? "text-[#a3172f]" : MUTED)}>
          {error ? <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** While the form loads: its shape, nothing of any firm. */
export function IntakeSkeleton() {
  return (
    <main aria-busy className="mx-auto w-full max-w-xl flex-1 px-5 py-10 sm:py-14">
      <div className="h-10 w-40 animate-pulse rounded bg-[#e3e6ec]" />
      <div className="mt-8 h-[560px] animate-pulse rounded-lg bg-white" />
    </main>
  );
}

/** An address no firm has published: said plainly, nothing else shown. */
export function NoIntakeForm() {
  return (
    <main className={clsx("mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 text-center", INK)}>
      <h1 className="text-lg font-semibold">This form isn&apos;t available</h1>
      <p className={clsx("text-sm leading-6", MUTED)}>Check the address you were given, or contact the firm another way.</p>
    </main>
  );
}
