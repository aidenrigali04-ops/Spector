"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendSignInCode, verifySignInCode, type CodeFormState } from "./actions";

const step = (prev: CodeFormState, form: FormData) => (prev.step === "code" ? verifySignInCode(prev, form) : sendSignInCode(prev, form));

/** Real sign-in: an email, then the code emailed to it (the same email has a sign-in link). */
export function EmailCodeForm() {
  const [state, action, pending] = useActionState(step, { step: "email" });
  const error = state.error ? (
    <p id="sign-in-error" role="alert" className="text-small text-destructive">
      {state.error}
    </p>
  ) : null;

  if (state.step === "code") {
    return (
      <form action={action} className="flex flex-col gap-4">
        <p className="text-small text-muted-foreground">
          If {state.email} has an account, we emailed it a sign-in code and link. Enter the code, or open the link.
        </p>
        <div className="flex flex-col gap-2">
          <label htmlFor="sign-in-code" className="text-small font-medium">
            Code
          </label>
          <Input
            id="sign-in-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            invalid={Boolean(state.error)}
            aria-describedby={state.error ? "sign-in-error" : undefined}
          />
        </div>
        {error}
        <Button type="submit" size="lg" disabled={pending}>
          Sign in
        </Button>
        <Link href="/sign-in" className="text-small underline underline-offset-4">
          Use another email
        </Link>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="sign-in-email" className="text-small font-medium">
          Email
        </label>
        <Input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          invalid={Boolean(state.error)}
          aria-describedby={state.error ? "sign-in-error" : undefined}
        />
      </div>
      {error}
      <Button type="submit" size="lg" disabled={pending}>
        Email me a code
      </Button>
    </form>
  );
}
