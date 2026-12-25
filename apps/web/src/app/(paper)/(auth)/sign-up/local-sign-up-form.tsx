"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { Button, Input } from "@/components/ui";
import { FieldLabel, FormError, LINK } from "../sign-in/form-parts";
import type { SignUpIntent } from "@/lib/sign-up";
import { signUpLocal, type LocalSignUpState } from "./local-actions";
import { LOCAL_SIGN_UP_NOTE, signUpSubmit } from "./sign-up-copy";

/** Local sign-up (S2): a name and an email make the account on this computer, then onboarding. */
export function LocalSignUpForm({ intent }: { intent: SignUpIntent }) {
  const [state, action, pending] = useActionState<LocalSignUpState, FormData>(signUpLocal, {});
  const described = state.error ? "sign-in-error" : undefined;
  return (
    <form action={action} className="flex flex-col gap-4">
      {intent ? <input type="hidden" name="mode" value={intent} /> : null}
      <ProviderButtons />
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor="sign-up-name">Your name</FieldLabel>
        <Input id="sign-up-name" name="name" autoComplete="name" required maxLength={120} autoFocus defaultValue={state.name ?? ""} key={`n:${state.name ?? ""}`} aria-describedby={described} />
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
          key={`e:${state.email ?? ""}`}
          invalid={Boolean(state.error)}
          aria-describedby={described}
        />
      </div>
      <FormError message={state.error} />
      {state.taken ? (
        <Link href={intent ? `/sign-in?intent=${intent}` : "/sign-in"} className={`${LINK} -mt-2 text-sm`}>
          Go to sign in
        </Link>
      ) : null}
      <Button variant="primary" type="submit" size="lg" disabled={pending}>
        {pending ? "Creating your account…" : signUpSubmit(intent)}
      </Button>
      <p className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-muted">{LOCAL_SIGN_UP_NOTE}</p>
      <p className="text-sm text-muted">
        {"Already have an account? "}
        <Link href={intent ? `/sign-in?intent=${intent}` : "/sign-in"} className={LINK}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
