"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button, Callout, Field, Input, OtpField, Spinner } from "@/components/ui";
import { advance } from "./actions";
import type { SignInState } from "./state";

type Dispatch = (form: FormData) => void;

/**
 * Signing in, one step at a time: work email, the code from the email, then the authenticator app
 * (set up the first time). The server decides every step, so a reload or an email link lands in
 * the right place.
 */
export function SignInFlow({
  initial,
  next,
  linkExpired,
  devMailbox,
}: {
  initial: SignInState;
  next: string;
  linkExpired: boolean;
  /** Where local email lands, shown only in development. */
  devMailbox?: string;
}) {
  const [state, action, pending] = useActionState(advance, initial);
  // A fresh step after every answer from the server, so a wrong code is cleared and focused again.
  const key = `${state.step}-${state.n ?? 0}`;

  return (
    <div className="rounded-lg border border-line bg-paper p-8 shadow-xs max-sm:px-5 max-sm:py-6">
      {state.step === "email" ? (
        <EmailStep key={key} state={state} action={action} pending={pending} next={next} linkExpired={linkExpired} />
      ) : state.step === "code" ? (
        <CodeStep key={key} state={state} action={action} pending={pending} next={next} devMailbox={devMailbox} />
      ) : state.step === "setup" ? (
        <SetupStep key={key} state={state} action={action} pending={pending} />
      ) : state.step === "enroll" ? (
        <EnrollStep key={key} state={state} action={action} pending={pending} next={next} />
      ) : state.step === "done" ? (
        <OpeningStep key={key} next={state.next} />
      ) : (
        <TotpStep key={key} state={state} action={action} pending={pending} next={next} />
      )}
    </div>
  );
}

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">{title}</h1>
      {children ? <p className="mt-1.5 text-sm text-muted">{children}</p> : null}
    </div>
  );
}

function Hidden({ fields }: { fields: Record<string, string> }) {
  return Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

/**
 * Signed in: the app loads afresh, not through the router, so nothing held in memory from before
 * (on a shared computer, the previews another person opened) carries into the new session.
 */
function OpeningStep({ next }: { next: string }) {
  useEffect(() => {
    window.location.replace(next);
  }, [next]);
  return (
    <>
      <Heading title="Signed in" />
      <p role="status" className="flex items-center gap-2.5 text-sm text-muted">
        <Spinner className="size-4 text-icon" />
        Opening Spector…
      </p>
    </>
  );
}

/** A quiet way back to the start: signs out of a half-finished sign-in. */
function StartOver({ action, label }: { action: Dispatch; label: string }) {
  return (
    <form action={action}>
      <Hidden fields={{ intent: "restart" }} />
      <Button type="submit" variant="link" size="sm">
        {label}
      </Button>
    </form>
  );
}

function EmailStep({
  state,
  action,
  pending,
  next,
  linkExpired,
}: {
  state: Extract<SignInState, { step: "email" }>;
  action: Dispatch;
  pending: boolean;
  next: string;
  linkExpired: boolean;
}) {
  return (
    <>
      <Heading title="Sign in to Spector">We&apos;ll email you a code. No password to remember.</Heading>
      {linkExpired && !state.error ? (
        <Callout tone="warn" className="mb-5">
          That sign-in link has expired or was already used. Enter your email for a new code.
        </Callout>
      ) : null}
      <form action={action} className="flex flex-col gap-5">
        <Hidden fields={{ intent: "send", next }} />
        <Field label="Work email" error={state.error}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              name="email"
              type="email"
              inputSize="lg"
              autoComplete="email"
              placeholder="name@firm.com"
              defaultValue={state.email}
              required
              autoFocus
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
          Send code
        </Button>
      </form>
      <p className="mt-6 text-xs text-muted">Spector is by invitation. If you don&apos;t have an account, ask your firm&apos;s admin.</p>
    </>
  );
}

function CodeForm({
  intent,
  fields,
  label,
  submit,
  error,
  action,
  pending,
}: {
  intent: string;
  fields: Record<string, string>;
  label: string;
  submit: string;
  error?: string;
  action: Dispatch;
  pending: boolean;
}) {
  const [code, setCode] = useState("");
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={action} className="flex flex-col gap-5">
      <Hidden fields={{ intent, ...fields }} />
      <Field label={label} error={error}>
        {(ids) => (
          <OtpField
            id={ids.id}
            name="code"
            aria-label={label}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={code}
            onChange={setCode}
            onComplete={() => requestAnimationFrame(() => form.current?.requestSubmit())}
            disabled={pending}
            autoFocus
          />
        )}
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={pending} disabled={code.length !== 6} className="w-full">
        {submit}
      </Button>
    </form>
  );
}

function CodeStep({
  state,
  action,
  pending,
  next,
  devMailbox,
}: {
  state: Extract<SignInState, { step: "code" }>;
  action: Dispatch;
  pending: boolean;
  next: string;
  devMailbox?: string;
}) {
  return (
    <>
      <Heading title="Check your email">
        If <span className="font-medium text-ink">{state.email}</span> has a Spector account, a 6-digit code is on its
        way. It works once, for an hour.
      </Heading>
      <CodeForm
        intent="verify"
        fields={{ email: state.email, next }}
        label="Code from the email"
        submit="Continue"
        error={state.error}
        action={action}
        pending={pending}
      />
      <div className="mt-4 flex items-center justify-between gap-3">
        <StartOver action={action} label="Use a different email" />
        <form action={action}>
          <Hidden fields={{ intent: "resend", email: state.email, next }} />
          <Button type="submit" variant="link" size="sm">
            Send a new code
          </Button>
        </form>
      </div>
      <p role="status" className="mt-2 min-h-4 text-xs text-muted">
        {state.resent && !state.error ? "A new code is on its way. Earlier codes no longer work." : null}
      </p>
      {devMailbox ? (
        <Callout tone="info" className="mt-4">
          Running locally, Spector&apos;s email goes to{" "}
          <a href={devMailbox} target="_blank" rel="noreferrer" className="font-medium text-cta-ink underline underline-offset-2">
            Mailpit
          </a>
          , not a real inbox.
        </Callout>
      ) : null}
    </>
  );
}

function SetupStep({
  state,
  action,
  pending,
}: {
  state: Extract<SignInState, { step: "setup" }>;
  action: Dispatch;
  pending: boolean;
}) {
  return (
    <>
      <Heading title="Add a second step">
        Your firm keeps client files behind two steps: the email code, then a code from an authenticator app on your
        phone, such as 1Password, Google Authenticator or Microsoft Authenticator. It takes a minute, once.
      </Heading>
      {state.error ? (
        <Callout tone="danger" className="mb-5">
          {state.error}
        </Callout>
      ) : null}
      <form action={action}>
        <Hidden fields={{ intent: "setup" }} />
        <Button type="submit" variant="primary" size="lg" loading={pending} className="w-full">
          Set up an authenticator app
        </Button>
      </form>
      <div className="mt-4">
        <StartOver action={action} label="Sign in as someone else" />
      </div>
    </>
  );
}

/** The set-up key in groups of four, the way authenticator apps show it. */
function groups(secret: string) {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

function EnrollStep({
  state,
  action,
  pending,
  next,
}: {
  state: Extract<SignInState, { step: "enroll" }>;
  action: Dispatch;
  pending: boolean;
  next: string;
}) {
  const [copied, setCopied] = useState(false);
  const qr = state.qr.startsWith("data:") ? state.qr : `data:image/svg+xml;utf-8,${encodeURIComponent(state.qr)}`;
  return (
    <>
      <Heading title="Scan with your authenticator app">
        In the app, add an account and scan this code. Then enter the 6-digit code it shows for Spector.
      </Heading>
      <div className="mb-6 flex flex-col items-center gap-3">
        {/* A data URL from Supabase: next/image would gain nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="QR code to add Spector to your authenticator app" width={168} height={168} className="rounded-md border border-line bg-paper p-2" />
        <details className="w-full text-center text-sm">
          <summary className="cursor-pointer text-cta-ink">Can&apos;t scan it? Enter a key instead</summary>
          <div className="mt-3 flex items-center justify-center gap-2">
            <code data-testid="totp-secret" data-secret={state.secret} className="rounded-sm bg-surface px-2 py-1 font-mono text-sm tracking-wide text-ink">
              {groups(state.secret)}
            </code>
            <Button
              size="xs"
              variant="ghost"
              aria-label={copied ? "Key copied" : "Copy the key"}
              onClick={() => {
                void navigator.clipboard.writeText(state.secret).then(() => setCopied(true));
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            </Button>
          </div>
        </details>
      </div>
      <CodeForm
        intent="enroll"
        fields={{ factorId: state.factorId, next }}
        label="Code from the app"
        submit="Verify and sign in"
        error={state.error}
        action={action}
        pending={pending}
      />
      <div className="mt-4">
        <StartOver action={action} label="Sign in as someone else" />
      </div>
    </>
  );
}

function TotpStep({
  state,
  action,
  pending,
  next,
}: {
  state: Extract<SignInState, { step: "totp" }>;
  action: Dispatch;
  pending: boolean;
  next: string;
}) {
  return (
    <>
      <Heading title="Enter your authenticator code">Open your authenticator app and enter the 6-digit code for Spector.</Heading>
      <CodeForm
        intent="totp"
        fields={{ factorId: state.factorId, next }}
        label="Code from the app"
        submit="Sign in"
        error={state.error}
        action={action}
        pending={pending}
      />
      <div className="mt-4">
        <StartOver action={action} label="Sign in as someone else" />
      </div>
    </>
  );
}
