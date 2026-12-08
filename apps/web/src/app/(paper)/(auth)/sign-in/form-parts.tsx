"use client";

import {
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Input } from "@/components/ui";
import { PASSWORD_MAX, PASSWORD_MIN } from "./sign-in-copy";

/** The pieces both real sign-in forms share: the code field, the resend wait, the quiet buttons, the messages. */

/** Seconds before "Send a new code" is offered again (Supabase Auth allows one email a minute per account). */
export const RESEND_WAIT_SECONDS = 60;

/**
 * A typed or pasted code, digits only, at most 10 (Supabase Auth codes are 6 to 10 digits). A pasted sentence
 * ("Your code 123456 expires in 60 minutes") keeps its first run of 6 to 10 digits; a code split by spaces or dashes
 * ("123 456", "12-34-56") is joined.
 */
export function codeDigits(value: string): string {
  const runs = value.match(/\d+/g) ?? [];
  if (runs.length > 1) {
    const whole = runs.find((r) => r.length >= 6 && r.length <= 10);
    if (whole) return whole;
  }
  return runs.join("").slice(0, 10);
}

/** Seconds left before another code may be asked for; restarts each time a code is sent (`sent` changes). */
export function useResendWait(sent: number): number {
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

/** Which submit button started the pending action, so only that one says it is working. */
export function usePressed(): [string | null, (name: string) => () => void] {
  const [pressed, setPressed] = useState<string | null>(null);
  return [pressed, (name: string) => () => setPressed(name)];
}

export const QUIET_BUTTON =
  "text-sm font-medium text-ink underline underline-offset-4 hover:text-cta-ink disabled:cursor-not-allowed disabled:text-muted disabled:no-underline";
export const LINK = "font-medium text-ink underline underline-offset-4 hover:text-cta-ink";

export function FieldLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="text-sm font-medium">
      {children}
    </label>
  );
}

/** The error under a form, announced and linked to its field (`aria-describedby="sign-in-error"`). */
export function FormError({ message }: { message?: string }) {
  return message ? (
    <p id="sign-in-error" role="alert" className="text-sm text-danger">
      {message}
    </p>
  ) : null;
}

/** A confirmation (a new code was sent), announced politely. */
export function FormNotice({ message }: { message?: string }) {
  return message ? (
    <p role="status" className="text-sm text-muted">
      {message}
    </p>
  ) : null;
}

/** The code box: numeric keyboard, the code offered from the email or messages, digits kept, focused by the form. */
export function CodeField({
  ref,
  invalid,
  describedBy,
}: {
  ref?: Ref<HTMLInputElement>;
  invalid: boolean;
  describedBy: string;
}) {
  const keepDigits = (e: FormEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const digits = codeDigits(input.value);
    if (digits !== input.value) input.value = digits;
  };
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel htmlFor="sign-in-code">Code from the email</FieldLabel>
      <Input
        ref={ref}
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
        invalid={invalid}
        aria-describedby={describedBy}
      />
    </div>
  );
}

/** "Send a new code" (after the wait) and the way back to the first step. Neither checks the code field. */
export function CodeStepButtons({
  wait,
  pending,
  onPress,
  back,
}: {
  wait: number;
  pending: boolean;
  onPress: (name: string) => () => void;
  back: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <button
        type="submit"
        name="intent"
        value="resend"
        formNoValidate
        disabled={pending || wait > 0}
        onClick={onPress("resend")}
        className={QUIET_BUTTON}
      >
        {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
      </button>
      <button
        type="submit"
        name="intent"
        value="back"
        formNoValidate
        disabled={pending}
        onClick={onPress("back")}
        className={QUIET_BUTTON}
      >
        {back}
      </button>
    </div>
  );
}

export const SPAM_HINT =
  "No email after a few minutes? Check your spam folder, then send a new code.";

/**
 * A password field with a Show / Hide toggle (a typo is easier to see than to retype). `fresh` is for choosing a new
 * one (`new-password`, the rule linked as its description); otherwise the browser offers the saved one.
 */
export function PasswordField({
  ref,
  label,
  fresh = false,
  invalid,
  describedBy,
  value,
  onValue,
}: {
  ref?: Ref<HTMLInputElement>;
  label: string;
  fresh?: boolean;
  invalid: boolean;
  describedBy?: string;
  /** Held by the form (kept through a wrong code); left out, the field is the browser's. */
  value?: string;
  onValue?: (value: string) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor="sign-in-password">{label}</FieldLabel>
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-controls="sign-in-password"
          aria-pressed={shown}
          className={QUIET_BUTTON}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      <Input
        ref={ref}
        id="sign-in-password"
        name="password"
        type={shown ? "text" : "password"}
        autoComplete={fresh ? "new-password" : "current-password"}
        autoCapitalize="off"
        spellCheck={false}
        required
        minLength={fresh ? PASSWORD_MIN : undefined}
        maxLength={PASSWORD_MAX}
        invalid={invalid}
        aria-describedby={describedBy}
        {...(onValue
          ? {
              value: value ?? "",
              onChange: (e: ChangeEvent<HTMLInputElement>) => onValue(e.currentTarget.value),
            }
          : {})}
      />
    </div>
  );
}
