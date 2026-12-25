"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { Button, Input } from "@/components/ui";
import type { SignUpIntent } from "@/lib/sign-up";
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
} from "./form-parts";
import {
  checkPassword,
  resendSignInCode,
  verifySignInCode,
  type SignInState,
} from "./real-actions";

function step(prev: SignInState, form: FormData): Promise<SignInState> | SignInState {
  const intent = form.get("intent");
  if (prev.step === "code" && intent === "back") return { step: "password", email: prev.email };
  if (prev.step === "code" && intent === "resend") return resendSignInCode(prev);
  return prev.step === "code" ? verifySignInCode(prev, form) : checkPassword(prev, form);
}

/** Real sign-in: email and password, then the code Spector emails. "Set or reset password" is for anyone without one. */
export function SignInForm({ intent }: { intent?: SignUpIntent }) {
  const [state, action, pending] = useActionState(step, { step: "password" });
  const sent = state.step === "code" ? state.sent : 0;
  const wait = useResendWait(sent);
  const [pressed, press] = usePressed();
  const field = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);

  // Focus follows the step: the email on arrival (the password when the email is already filled in), the code once
  // it is sent, and the field again after an error (the browser's form reset clears a wrong password or code).
  useEffect(() => {
    if (state.step === "password" && state.email && password.current) password.current.focus();
    else field.current?.focus();
  }, [state]);

  const working = (name: string) => pending && pressed === name;

  if (state.step === "code") {
    return (
      <form action={action} className="flex flex-col gap-4">
        {intent ? <input type="hidden" name="mode" value={intent} /> : null}
        <p id="sign-in-sent" className="text-sm text-muted">
          {"We emailed a sign-in code to "}
          <span className="font-medium text-ink">{state.email}</span>
          {". Enter it here."}
        </p>
        <CodeField
          ref={field}
          invalid={Boolean(state.error)}
          describedBy={state.error ? "sign-in-error sign-in-sent" : "sign-in-sent"}
        />
        <FormError message={state.error} />
        {state.error ? null : <FormNotice message={state.notice} />}
        <Button
          variant="primary"
          type="submit"
          size="lg"
          disabled={pending}
          onClick={press("main")}
        >
          {working("main") ? "Signing in…" : "Sign in"}
        </Button>
        <CodeStepButtons wait={wait} pending={pending} onPress={press} back="Use another email" />
        <p className="text-xs text-muted">{SPAM_HINT}</p>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <ProviderButtons />
      <p className="text-sm text-muted">
        Enter your work email and password. We&apos;ll then email you a code to finish signing in.
      </p>
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
        <Input
          ref={field}
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="off"
          spellCheck={false}
          required
          // Kept after an error or "Use another email" (the browser's form reset would clear it otherwise).
          defaultValue={state.email ?? ""}
          key={state.email ?? ""}
          invalid={Boolean(state.error)}
          aria-describedby={state.error ? "sign-in-error" : undefined}
        />
      </div>
      <PasswordField
        ref={password}
        label="Password"
        invalid={Boolean(state.error)}
        describedBy={state.error ? "sign-in-error" : undefined}
      />
      <FormError message={state.error} />
      <Button variant="primary" type="submit" size="lg" disabled={pending} onClick={press("main")}>
        {working("main") ? "Checking…" : "Continue"}
      </Button>
      <p className="text-sm text-muted">
        {"No password yet, or forgot it? "}
        <Link href="/sign-in/password" className={LINK}>
          Set or reset password
        </Link>
      </p>
    </form>
  );
}
