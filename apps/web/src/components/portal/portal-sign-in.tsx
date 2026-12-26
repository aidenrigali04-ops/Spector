"use client";

import { clsx } from "clsx";
import { useActionState, useEffect, useRef, useState } from "react";
import { signIn } from "@/app/(paper)/(portal)/portal/[address]/actions";
import type { PortalFirm } from "@/server/portal/client";
import { FIELD, FirmAlert, FirmButton, FirmField, MUTED } from "./firm-page";
import { EMPTY_FORM, type PortalFormState } from "./forms";
import { PortalCard, PortalFrame } from "./portal-frame";

/*
 * Signing in to a firm's client portal: the email address the firm has for them and the password they chose. Nothing is
 * emailed, so someone who forgot asks the firm for a new link. The form works before the page's scripts do.
 */

export function PortalSignIn({ address, firm, to = null, used = false }: { address: string; firm: PortalFirm; to?: string | null; /** They came by a link that doesn't open any more. */ used?: boolean }) {
  return (
    <PortalFrame firm={firm} narrow>
      <PortalCard
        title="Sign in"
        said={
          used
            ? `That link has been used, or has run out. Sign in with the password you chose, or ask ${firm.firm} for a new link.`
            : to
              ? `See what ${firm.firm} asked you for.`
              : `See your agreements and updates from ${firm.firm}.`
        }
      >
        <SignInForm address={address} token={null} to={to} />
      </PortalCard>
    </PortalFrame>
  );
}

/** With a link's token, signing in takes the link too; `to` is what they were asked for, when that's where they're going. */
export function SignInForm({ address, token, to }: { address: string; token: string | null; to: string | null }) {
  const [state, action, pending] = useActionState(signIn, EMPTY_FORM);
  return (
    <PortalForm from={{ address, token, to }} state={state} action={action} pending={pending} send="Sign in" sending="Signing in…">
      <EmailField state={state} />
      <PasswordField label="Password" autoComplete="current-password" state={state} />
      <p className={clsx("text-xs leading-5", MUTED)}>
        First time here, or forgot your password? Ask the firm for a link: you choose a password with it.
      </p>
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
      className="mt-6 flex flex-col gap-5"
    >
      <SentFrom {...from} />
      {state.error && !state.error.field ? <FirmAlert>{state.error.message}</FirmAlert> : null}
      {children}
      <FirmButton type="submit" busy={pending}>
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
          className={clsx(FIELD, "h-11")}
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
          <input {...field} type={shown ? "text" : "password"} name="password" autoComplete={autoComplete} className={clsx(FIELD, "h-11 pr-16")} />
          <button
            type="button"
            aria-label={shown ? "Hide password" : "Show password"}
            onClick={() => setShown((now) => !now)}
            className={clsx("absolute inset-y-0 right-0 rounded-md px-3 text-sm font-medium outline-none hover:underline focus-visible:shadow-[0_0_0_3px_var(--brand-soft)]", MUTED)}
          >
            {shown ? "Hide" : "Show"}
          </button>
        </div>
      )}
    </FirmField>
  );
}
