"use client";

import Link from "next/link";
import { createClientAction } from "@/app/(paper)/(app)/clients/firm-actions";
import { Button, Input } from "@/components/ui";
import { FieldError, LABEL, LEGEND, RadioRow, type FormState } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

export const CLIENT_FAILED_COPY = "The client couldn't be created. Please try again.";

/** "New client": a name and a type. Errors sit under the field; one submit at a time. */
export function ClientForm({ initial }: { initial?: FormState } = {}) {
  const { state, pending, onSubmit } = useGuardedForm(
    createClientAction,
    CLIENT_FAILED_COPY,
    undefined,
    initial,
  );
  const nameError = state?.field === "name" ? state.error : undefined;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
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
      {state?.error && !state.field ? (
        <FieldError id="client-form-error">{state.error}</FieldError>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="px-4 text-sm"
          disabled={pending}
        >
          Create client
        </Button>
        <Button asChild variant="secondary" size="lg" className="px-4 text-sm">
          <Link href="/clients">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
