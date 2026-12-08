"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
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
} from "./form-parts";
import {
  resendPasswordCode,
  sendPasswordCode,
  setPasswordWithCode,
  type PasswordState,
} from "./real-actions";
import { PASSWORD_RULE_COPY } from "./sign-in-copy";

function step(prev: PasswordState, form: FormData): Promise<PasswordState> | PasswordState {
  const intent = form.get("intent");
  if (prev.step === "code" && intent === "back") return { step: "email", email: prev.email };
  if (prev.step === "code" && intent === "resend") return resendPasswordCode(prev);
  return prev.step === "code" ? setPasswordWithCode(prev, form) : sendPasswordCode(prev, form);
}

/**
 * Set or reset a password: an email, then the emailed code with the new password. New members (made by the owner)
 * have none and start here. Nothing on the way says whether the email has an account.
 */
export function PasswordForm() {
  const [state, action, pending] = useActionState(step, { step: "email" });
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
    const described = [
      "sign-in-sent",
      "sign-in-rule",
      ...(state.error ? ["sign-in-error"] : []),
    ].join(" ");
    return (
      <form action={action} className="flex flex-col gap-4">
        <p id="sign-in-sent" className="text-sm text-muted">
          {"If "}
          <span className="font-medium text-ink">{state.email}</span>
          {" has an account, we emailed it a code. Enter the code and choose your password."}
        </p>
        <CodeField
          ref={field}
          invalid={Boolean(state.error)}
          describedBy={state.error ? "sign-in-error sign-in-sent" : "sign-in-sent"}
        />
        <PasswordField
          label="New password"
          fresh
          invalid={Boolean(state.error)}
          describedBy={described}
          value={chosen}
          onValue={setChosen}
        />
        <p id="sign-in-rule" className="-mt-2 text-xs text-muted">
          {PASSWORD_RULE_COPY}
        </p>
        <FormError message={state.error} />
        {state.error ? null : <FormNotice message={state.notice} />}
        <Button
          variant="primary"
          type="submit"
          size="lg"
          disabled={pending}
          onClick={press("main")}
        >
          {working("main") ? "Saving…" : "Save password and sign in"}
        </Button>
        <CodeStepButtons wait={wait} pending={pending} onPress={press} back="Use another email" />
        <p className="text-xs text-muted">{SPAM_HINT}</p>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Enter your work email. We&apos;ll email you a code, then you choose a password.{" "}
        {PASSWORD_RULE_COPY}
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
          defaultValue={state.email ?? ""}
          key={state.email ?? ""}
          invalid={Boolean(state.error)}
          aria-describedby={state.error ? "sign-in-error" : undefined}
        />
      </div>
      <FormError message={state.error} />
      <Button variant="primary" type="submit" size="lg" disabled={pending} onClick={press("main")}>
        {working("main") ? "Sending…" : "Email me a code"}
      </Button>
      <p className="text-sm text-muted">
        {"Know your password? "}
        <Link href="/sign-in" className={LINK}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
