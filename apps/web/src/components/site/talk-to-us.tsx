"use client";

import { clsx } from "clsx";
import { CircleCheck } from "lucide-react";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dialog } from "@/components/ui/overlay";
import { Field, fieldClass } from "@/components/ui/field";
import { talkToUs, type TalkResult } from "./actions";
import { siteButton } from "./buttons";

/** The Practice and Firm plans' button: a short form, saved for Spector's staff to answer. */
export function TalkToUs({ plan, featured, primary = false, className }: { plan: string; featured: boolean; /** Blue, where it's the one thing to do. */ primary?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [state, send, pending] = useActionState<TalkResult | null, FormData>(talkToUs, null);
  const done = state?.ok === true;
  const errors = state && !state.ok ? state.errors : {};
  // Sent by hand, not by the form's action: React empties a form once its action answers, even when the answer is no.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const request = new FormData(e.currentTarget);
    startTransition(() => send(request));
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      width={460}
      title={done ? "Thanks, we'll be in touch" : `Talk to us about the ${plan} plan`}
      description={done ? undefined : "Tell us a little about your firm. We reply by email, usually within a working day."}
      trigger={
        <button type="button" className={siteButton(primary ? "primary" : featured ? "onBlue" : "secondary", clsx("w-full", className))}>
          Talk to us
        </button>
      }
    >
      {done ? (
        <div className="flex items-start gap-3 py-2 text-[15px] text-ink-2">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok-mark" />
          <p>We have your request. Someone from Spector will email you about the {plan} plan.</p>
        </div>
      ) : (
        <form action={send} onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <input type="hidden" name="plan" value={plan} />
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
            <label>
              Website <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <Field label="Your name" error={errors.name}>
            {({ id, describedBy, invalid }) => (
              <input id={id} name="name" autoComplete="name" required aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "h-10 px-3")} />
            )}
          </Field>
          <Field label="Work email" error={errors.email}>
            {({ id, describedBy, invalid }) => (
              <input id={id} name="email" type="email" autoComplete="email" required aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "h-10 px-3")} />
            )}
          </Field>
          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <Field label="Firm" optional>
              {({ id }) => <input id={id} name="firm" autoComplete="organization" className={clsx(fieldClass, "h-10 px-3")} />}
            </Field>
            <Field label="People">
              {({ id }) => (
                <select id={id} name="teamSize" defaultValue="" className={clsx(fieldClass, "h-10 px-2")}>
                  <option value="">Choose</option>
                  {["1", "2-5", "6-20", "21-100", "100+"].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <Field label="What would you like to know?" optional error={errors.message}>
            {({ id, describedBy, invalid }) => (
              <textarea id={id} name="message" rows={3} aria-describedby={describedBy} aria-invalid={invalid} className={clsx(fieldClass, "px-3 py-2")} />
            )}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="mt-1 grid h-11 place-items-center rounded-md bg-cta text-[15px] font-medium text-cta-fg shadow-button-primary hover:bg-cta-hover disabled:opacity-60"
          >
            {pending ? "Sending…" : "Send"}
          </button>
        </form>
      )}
    </Dialog>
  );
}
