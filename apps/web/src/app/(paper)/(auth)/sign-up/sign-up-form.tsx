"use client";

import { EFFECTIVE } from "@/components/site/legal/facts";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { Button, Input } from "@/components/ui";
import {
  CodeField,
  CodeStepButtons,
  FieldLabel,
  FormError,
  FormNotice,
  LINK,
  PasswordField,
  SPAM_HINT,
  usePressed,
  useResendWait,
} from "../sign-in/form-parts";
import { finishSignUp, resendSignUpCode, startSignUp, type SignUpState } from "../sign-in/real-actions";
import type { SignUpIntent } from "@/lib/sign-up";
import { PASSWORD_RULE_COPY } from "../sign-in/sign-in-copy";
import { signUpSubmit } from "./sign-up-copy";

function step(prev: SignUpState, form: FormData): Promise<SignUpState> | SignUpState {
  const intent = form.get("intent");
  if (prev.step === "code" && intent === "back") return { step: "details", name: prev.name, email: prev.email, intent: prev.intent };
  if (prev.step === "code" && intent === "resend") return resendSignUpCode(prev);
  return prev.step === "code" ? finishSignUp(prev, form) : startSignUp(prev, form);
}

/**
 * Real sign-up (S2): a name and a work email, then the emailed code with a new password, then onboarding. Nothing on
 * the way says whether the email already has an account.
 */
export function SignUpForm({ intent }: { intent: SignUpIntent }) {
  const [state, action, pending] = useActionState(step, { step: "details", intent });
  const sent = state.step === "code" ? state.sent : 0;
  const wait = useResendWait(sent);
  const [pressed, press] = usePressed();
  const field = useRef<HTMLInputElement>(null);
  // The new password is kept through a wrong code, so only the code is typed again.
  const [chosen, setChosen] = useState("");

  useEffect(() => {
    field.current?.focus();
  }, [state]);

  const working = (name: string) => pending && pressed === name;

  if (state.step === "code") {
    const described = ["sign-up-sent", "sign-up-rule", ...(state.error ? ["sign-in-error"] : [])].join(" ");
    return (
      <form action={action} className="flex flex-col gap-4">
        <p id="sign-up-sent" className="text-sm text-muted">
          {"We emailed a code to "}
          <span className="font-medium text-ink">{state.email}</span>
          {". Enter it and choose a password."}
        </p>
        <CodeField ref={field} invalid={Boolean(state.error)} describedBy={state.error ? "sign-in-error sign-up-sent" : "sign-up-sent"} />
        <PasswordField label="Choose a password" fresh invalid={Boolean(state.error)} describedBy={described} value={chosen} onValue={setChosen} />
        <p id="sign-up-rule" className="-mt-2 text-xs text-muted">
          {PASSWORD_RULE_COPY}
        </p>
        <FormError message={state.error} />
        {state.error ? null : <FormNotice message={state.notice} />}
        <Button variant="primary" type="submit" size="lg" disabled={pending} onClick={press("main")}>
          {working("main") ? "Creating your account…" : signUpSubmit(intent)}
        </Button>
        <CodeStepButtons wait={wait} pending={pending} onPress={press} back="Use another email" />
        <p className="text-xs text-muted">{SPAM_HINT}</p>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      {state.intent ? <input type="hidden" name="mode" value={state.intent} /> : null}
      <ProviderButtons />
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor="sign-up-name">Your name</FieldLabel>
        <Input
          ref={field}
          id="sign-up-name"
          name="name"
          autoComplete="name"
          required
          maxLength={120}
          defaultValue={state.name ?? ""}
          key={`name:${state.name ?? ""}`}
          invalid={Boolean(state.error) && !state.name}
          aria-describedby={state.error ? "sign-in-error" : undefined}
        />
      </div>
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor="sign-up-email">{intent === "intern" ? "Email" : "Work email"}</FieldLabel>
        <Input
          id="sign-up-email"
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="off"
          spellCheck={false}
          required
          defaultValue={state.email ?? ""}
          key={`email:${state.email ?? ""}`}
          invalid={Boolean(state.error) && Boolean(state.name)}
          aria-describedby={state.error ? "sign-in-error" : undefined}
        />
      </div>
      <FormError message={state.error} />
      <Button variant="primary" type="submit" size="lg" disabled={pending} onClick={press("main")}>
        {working("main") ? "Sending…" : "Email me a code"}
      </Button>
      {/* Nobody is asked to agree to a draft (components/site/legal/facts.ts). */}
      {EFFECTIVE ? (
        <p className="text-sm text-muted">
          {"By creating an account, you agree to the "}
          <Link href="/terms" target="_blank" className={LINK}>
            Terms
          </Link>
          {". The "}
          <Link href="/privacy" target="_blank" className={LINK}>
            Privacy policy
          </Link>
          {" says how we handle your information."}
        </p>
      ) : null}
      <p className="text-sm text-muted">
        {"Already have an account? "}
        <Link href={intent ? `/sign-in?intent=${intent}` : "/sign-in"} className={LINK}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
