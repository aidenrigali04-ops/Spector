"use client";

import Link from "next/link";
import { createMatterAction } from "@/app/(classic)/matters/actions";
import { Button } from "@/components/ui-classic/button";
import { FIELD_CLASSES, Input } from "@/components/ui-classic/input";
import { cn } from "@/lib/cn";
import { AccessOptions } from "./access-options";
import { FieldError, LABEL, type FormState } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

export const MATTER_FAILED_COPY = "The matter couldn't be created. Please try again.";

/** "New matter": a name, one of the member's readable clients, and the access (Team only unless changed). */
export function MatterForm({
  clients,
  clientId,
  initial,
}: {
  clients: readonly { id: string; name: string }[];
  clientId?: string;
  initial?: FormState;
}) {
  const { state, pending, onSubmit } = useGuardedForm(createMatterAction, MATTER_FAILED_COPY, undefined, initial);
  if (clients.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 py-8">
        <p className="text-body">Create a client first.</p>
        <Button asChild variant="primary" size="lg" className="px-4 text-small">
          <Link href="/clients/new">New client</Link>
        </Button>
      </div>
    );
  }
  const nameError = state?.field === "name" ? state.error : undefined;
  const clientError = state?.field === "client" ? state.error : undefined;
  const formError = state?.error && !state.field ? state.error : undefined;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="matter-name" className={LABEL}>
          Name
        </label>
        <Input
          id="matter-name"
          name="name"
          maxLength={200}
          autoComplete="off"
          invalid={Boolean(nameError)}
          aria-describedby={nameError ? "matter-name-error" : undefined}
        />
        {nameError ? <FieldError id="matter-name-error">{nameError}</FieldError> : null}
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="matter-client" className={LABEL}>
          Client
        </label>
        <select
          id="matter-client"
          name="clientId"
          defaultValue={clientId ?? clients[0]!.id}
          aria-invalid={clientError ? true : undefined}
          aria-describedby={clientError ? "matter-client-error" : undefined}
          className={cn(FIELD_CLASSES, "h-11 px-3")}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {clientError ? <FieldError id="matter-client-error">{clientError}</FieldError> : null}
      </div>
      <div className="flex flex-col gap-2">
        <AccessOptions value="team" />
        <p className="px-3 text-caption text-muted-foreground">You are added to the team as lead.</p>
      </div>
      {formError ? <FieldError id="matter-form-error">{formError}</FieldError> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="lg" className="px-4 text-small" disabled={pending}>
          Create matter
        </Button>
        <Button asChild variant="outline" size="lg" className="px-4 text-small">
          <Link href="/matters">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
