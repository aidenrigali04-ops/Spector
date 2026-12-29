"use client";

import type { MatterAccess } from "@spector/db";
import { setAccessAction } from "@/app/(paper)/(app)/matters/firm-actions";
import { Button } from "@/components/ui";
import { AccessOptions } from "./access-options";
import { FieldError } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

export const ACCESS_FAILED_COPY = "Access couldn't be saved. Please try again.";

/** Changes who can see a matter. Shown only to someone who can manage it. */
export function AccessForm({
  matterId,
  access,
  joins,
}: {
  matterId: string;
  access: MatterAccess;
  /** The lead attorney of a matter open to the firm, when they aren't on its team: they join it if it's kept to its team. */
  joins?: string;
}) {
  const { state, pending, onSubmit } = useGuardedForm(setAccessAction, ACCESS_FAILED_COPY);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="matterId" value={matterId} />
      {/* Remounts on a saved change, so the checked option follows the matter. */}
      <AccessOptions key={access} value={access} joins={joins} />
      {state?.error ? <FieldError id="access-error">{state.error}</FieldError> : null}
      <div>
        <Button
          type="submit"
          variant="secondary"
          size="lg"
          className="px-4 text-sm"
          disabled={pending}
        >
          Save access
        </Button>
      </div>
    </form>
  );
}
