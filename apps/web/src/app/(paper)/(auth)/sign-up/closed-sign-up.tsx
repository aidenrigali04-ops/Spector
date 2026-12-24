"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { askForAccess, type TalkResult } from "@/components/site/actions";
import { SITE_LINKS } from "@/components/site/links";
import { Button, Input } from "@/components/ui";
import type { SignUpIntent } from "@/lib/sign-up";
import { FieldLabel, FormError, LINK } from "../sign-in/form-parts";

/** Before sign-up opens (S23): an email to write to when it does, and the sample firm meanwhile. Makes no account. */
export function ClosedSignUp({ intent }: { intent: SignUpIntent }) {
  const [state, send, pending] = useActionState<TalkResult | null, FormData>(askForAccess, null);
  const [to, setTo] = useState("");
  const thanks = useRef<HTMLParagraphElement>(null);
  const sent = state?.ok === true;
  const error = state && !state.ok ? Object.values(state.errors)[0] : undefined;
  const described = error ? "sign-in-error" : undefined;

  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    // Sent by hand, not by the form's action: React empties a form once its action answers, even when the answer is no.
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setTo(String(data.get("email")).trim());
    startTransition(() => send(data));
  };

  return (
    <div className="flex flex-col gap-7">
      {sent ? (
        <p ref={thanks} role="status" tabIndex={-1} className="rounded-md bg-ok-soft px-4 py-3 text-base text-ok outline-none">
          Thank you. {to ? <>We&rsquo;ll write to <b className="font-semibold break-words">{to}</b> when it opens.</> : <>We&rsquo;ll write to you when it opens.</>}
        </p>
      ) : (
        <form action={send} onSubmit={onSubmit} className="flex flex-col gap-4">
          {intent ? <input type="hidden" name="mode" value={intent} /> : null}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
            <label>
              Website <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <FieldLabel htmlFor="sign-up-name">Your name</FieldLabel>
            <Input id="sign-up-name" name="name" autoComplete="name" required maxLength={120} autoFocus aria-describedby={described} />
          </div>
          <div className="flex flex-col gap-2">
            <FieldLabel htmlFor="sign-up-email">{intent === "intern" ? "Email" : "Work email"}</FieldLabel>
            <Input id="sign-up-email" name="email" type="email" autoComplete="email" autoCapitalize="off" spellCheck={false} required maxLength={254} invalid={Boolean(error)} aria-describedby={described} />
          </div>
          <FormError message={error} />
          <Button variant="primary" type="submit" size="lg" disabled={pending}>
            {pending ? "Sending…" : "Tell me when it opens"}
          </Button>
        </form>
      )}
      <section aria-labelledby="meanwhile" className="flex flex-col items-start gap-4 border-t border-line pt-6">
        <div>
          <h2 id="meanwhile" className="text-base font-medium">
            The sample firm is open now
          </h2>
          <p className="mt-1 text-sm text-ink-2">Work in its matters, documents, invoices and calendar. You don&rsquo;t need an account.</p>
        </div>
        <Button asChild size="lg">
          <Link href={SITE_LINKS.demo}>Try the sample firm</Link>
        </Button>
        <p className="text-sm text-muted">
          {"Already have an account? "}
          <Link href={intent ? `/sign-in?intent=${intent}` : SITE_LINKS.signIn} className={LINK}>
            Sign in
          </Link>
        </p>
      </section>
    </div>
  );
}
