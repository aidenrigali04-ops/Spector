"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resendSignInCode, sendSignInCode, verifySignInCode, type CodeFormState } from "./actions";

/** Seconds before "Send a new code" is offered again (Supabase Auth allows one email a minute per account). */
export const RESEND_WAIT_SECONDS = 60;

/** A pasted or typed code, digits only, at most 10 (Supabase Auth codes are 6 to 10 digits). */
export const codeDigits = (value: string) => value.replace(/\D+/g, "").slice(0, 10);

function step(prev: CodeFormState, form: FormData): Promise<CodeFormState> | CodeFormState {
  const intent = form.get("intent");
  if (prev.step === "code" && intent === "back") return { step: "email", email: prev.email };
  if (prev.step === "code" && intent === "resend") return resendSignInCode(prev);
  return prev.step === "code" ? verifySignInCode(prev, form) : sendSignInCode(prev, form);
}

/** Seconds left before another code may be asked for; restarts each time a code is sent. */
function useResendWait(sent: number): number {
  const [left, setLeft] = useState(RESEND_WAIT_SECONDS);
  // A new send restarts the wait (set while rendering, React's pattern for state that follows a prop).
  const [counted, setCounted] = useState(sent);
  if (counted !== sent) {
    setCounted(sent);
    setLeft(RESEND_WAIT_SECONDS);
  }
  useEffect(() => {
    if (sent === 0) return;
    const until = Date.now() + RESEND_WAIT_SECONDS * 1000;
    const timer = setInterval(() => {
      const next = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(next);
      if (next === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sent]);
  return left;
}

const QUIET_BUTTON = "text-small font-medium text-foreground underline underline-offset-4 hover:text-primary disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline";

/** Real sign-in: an email, then the code emailed to it (the same email has a sign-in link). */
export function EmailCodeForm() {
  const [state, action, pending] = useActionState(step, { step: "email" });
  const sent = state.step === "code" ? state.sent : 0;
  const wait = useResendWait(sent);
  const field = useRef<HTMLInputElement>(null);

  // Focus follows the step: the email field on arrival, the code field once a code is sent, and either again
  // after an error (the browser's form reset clears a wrong code, ready to type again).
  useEffect(() => {
    field.current?.focus();
  }, [state]);

  const error = state.error ? (
    <p id="sign-in-error" role="alert" className="text-small text-destructive">
      {state.error}
    </p>
  ) : null;

  if (state.step === "code") {
    const keepDigits = (e: FormEvent<HTMLInputElement>) => {
      const input = e.currentTarget;
      const digits = codeDigits(input.value);
      if (digits !== input.value) input.value = digits;
    };
    return (
      <form action={action} className="flex flex-col gap-4">
        <p id="sign-in-sent" className="text-small text-muted-foreground">
          {"If "}
          <span className="font-medium text-foreground">{state.email}</span>
          {" has an account, we emailed it a sign-in code and link. Enter the code here, or open the link on this device."}
        </p>
        <div className="flex flex-col gap-2">
          <label htmlFor="sign-in-code" className="text-small font-medium">
            Sign-in code
          </label>
          <Input
            ref={field}
            id="sign-in-code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            required
            onInput={keepDigits}
            className="font-mono tracking-[0.2em]"
            invalid={Boolean(state.error)}
            aria-describedby={state.error ? "sign-in-error sign-in-sent" : "sign-in-sent"}
          />
        </div>
        {error}
        {state.notice && !state.error ? (
          <p role="status" className="text-small text-muted-foreground">
            {state.notice}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Checking…" : "Sign in"}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <button type="submit" name="intent" value="resend" formNoValidate disabled={pending || wait > 0} className={QUIET_BUTTON}>
            {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
          </button>
          <button type="submit" name="intent" value="back" formNoValidate disabled={pending} className={QUIET_BUTTON}>
            Use another email
          </button>
        </div>
        <p className="text-caption text-muted-foreground">No email after a few minutes? Check your spam folder, then send a new code.</p>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <p className="text-small text-muted-foreground">Enter your work email. We&apos;ll email you a code to sign in.</p>
      <div className="flex flex-col gap-2">
        <label htmlFor="sign-in-email" className="text-small font-medium">
          Email
        </label>
        <Input
          ref={field}
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="email"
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
      {error}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Email me a code"}
      </Button>
    </form>
  );
}
