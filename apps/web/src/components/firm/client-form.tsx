"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createClientAction } from "@/app/clients/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, LABEL, LEGEND, RadioRow, type FormState } from "./form-bits";

/** "New client": a name and a type. Errors sit under the field. */
export function ClientForm({ initial }: { initial?: FormState } = {}) {
  const [state, action, pending] = useActionState(createClientAction, initial);
  const nameError = state?.field === "name" ? state.error : undefined;
  return (
    <form action={action} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="client-name" className={LABEL}>
          Name
        </label>
        <Input
          id="client-name"
          name="name"
          maxLength={200}
          autoComplete="off"
          invalid={Boolean(nameError)}
          aria-describedby={nameError ? "client-name-error" : undefined}
        />
        {nameError ? <FieldError id="client-name-error">{nameError}</FieldError> : null}
      </div>
      <fieldset className="flex flex-col">
        <legend className={LEGEND}>Type</legend>
        <RadioRow name="kind" value="organization" label="Organization" defaultChecked />
        <RadioRow name="kind" value="person" label="Person" />
      </fieldset>
      {state?.error && !state.field ? <FieldError id="client-form-error">{state.error}</FieldError> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="lg" className="px-4 text-small" disabled={pending}>
          Create client
        </Button>
        <Button asChild variant="outline" size="lg" className="px-4 text-small">
          <Link href="/clients">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
