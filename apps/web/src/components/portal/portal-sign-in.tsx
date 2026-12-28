"use client";

import { clsx } from "clsx";
import { useActionState, useEffect, useRef, useState } from "react";
import { signIn } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import { FIELD, FirmAlert, FirmButton, FirmField } from "./firm-page";
import { EMPTY_FORM, type PortalFormState } from "./forms";
import { DoorHelp, PortalDoor } from "./portal-frame";

/*
 * Signing in to a firm's client portal: the email address the firm has for them and the password they chose. Nothing is
 * emailed, so someone who forgot asks the firm for a new link. The form works before the page's scripts do.
 */

export function PortalSignIn({ address, firm, to = null, used = false }: { address: string; firm: PortalFirm; to?: string | null; /** They came by a link that doesn't open any more. */ used?: boolean }) {
  return (
    <PortalDoor
      firm={firm}
      title="Sign in to your portal"
      said={
        used
          ? `That link has been used, or has run out. Sign in with the password you chose, or ask ${firm.firm} for a new link.`
          : to
            ? `See what ${firm.firm} asked you for.`
            : `Use the email address ${firm.firm} has for you.`
      }
    >
      <SignInForm address={address} token={null} to={to} />
      <DoorHelp title="First time here, or forgot your password?">Ask {firm.firm} for a link: you choose a password with it.</DoorHelp>
    </PortalDoor>
  );
}

/** With a link's token, signing in takes the link too; `to` is what they were asked for, when that's where they're going. */
export function SignInForm({ address, token, to }: { address: string; token: string | null; to: string | null }) {
  const [state, action, pending] = useActionState(signIn, EMPTY_FORM);
  return (
    <PortalForm from={{ address, token, to }} state={state} action={action} pending={pending} send="Sign in" sending="Signing in…">
      <EmailField state={state} />
      <PasswordField label="Password" autoComplete="current-password" state={state} />
    </PortalForm>
  );
}

/** The portal a form is sent from, the link they came by, and what they were asked for. */
export interface From {
  address: string;
  token: string | null;
  to: string | null;
}

/** Where a form is sent from, kept in the form: one sent before the page's scripts load can't use an action bound to it. */
export function SentFrom({ address, token, to }: From) {
  return (
    <>
      <input type="hidden" name="address" value={address} />
      {token === null ? null : <input type="hidden" name="token" value={token} />}
      {to === null ? null : <input type="hidden" name="to" value={to} />}
    </>
  );
}

/** A form with one button: sent once at a time, and what's wrong is where the keyboard lands. */
export function PortalForm({
  from,
  state,
  action,
  pending,
  send,
  sending,
  children,
}: {
  from: From;
  state: PortalFormState;
  action: (form: FormData) => void;
  pending: boolean;
  send: string;
  sending: string;
  children: React.ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.error?.field) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);
  return (
    <form
      ref={form}
      action={action}
      noValidate
      onSubmit={(e) => {
        if (pending) e.preventDefault();
      }}
      className="mt-8 flex flex-col gap-5.5"
    >
      <SentFrom {...from} />
      {state.error && !state.error.field ? <FirmAlert>{state.error.message}</FirmAlert> : null}
      {children}
      <FirmButton type="submit" busy={pending} className="mt-1.5">
        {pending ? sending : send}
      </FirmButton>
    </form>
  );
}

const errorOn = (state: PortalFormState, field: "email" | "password") => (state.error?.field === field ? state.error.message : undefined);

export function EmailField({ state, hint }: { state: PortalFormState; hint?: string }) {
  return (
    <FirmField label="Email" error={errorOn(state, "email")} hint={hint}>
      {(field) => (
        <input
          {...field}
          // Typed again from what came back, as a form a browser sends is emptied after.
          key={state.email}
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.email}
          maxLength={320}
          className={clsx(FIELD, "h-[52px]")}
        />
      )}
    </FirmField>
  );
}

export function PasswordField({
  label,
  hint,
  autoComplete,
  state,
}: {
  label: string;
  hint?: string;
  autoComplete: "current-password" | "new-password";
  state: PortalFormState;
}) {
  const [shown, setShown] = useState(false);
  return (
    <FirmField label={label} error={errorOn(state, "password")} hint={hint}>
      {(field) => (
        <div className="relative">
          <input {...field} type={shown ? "text" : "password"} name="password" autoComplete={autoComplete} className={clsx(FIELD, "h-[52px] pr-20")} />
          <button
            type="button"
            aria-label={shown ? "Hide password" : "Show password"}
            onClick={() => setShown((now) => !now)}
            className="absolute inset-y-1 right-1 rounded-md px-3.5 text-[16px] font-semibold text-[var(--brand-soft-text)] outline-[var(--brand-soft-text)] hover:underline hover:underline-offset-[3px] focus-visible:outline-2"
          >
            {shown ? "Hide" : "Show"}
          </button>
        </div>
      )}
    </FirmField>
  );
}
