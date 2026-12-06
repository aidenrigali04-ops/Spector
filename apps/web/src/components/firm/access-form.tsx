"use client";

import type { MatterAccess } from "@spector/db";
import { useActionState } from "react";
import { setAccessAction } from "@/app/matters/actions";
import { Button } from "@/components/ui/button";
import { AccessOptions } from "./access-options";
import { FieldError } from "./form-bits";

/** Changes who can see a matter. Shown only to someone who can manage it. */
export function AccessForm({ matterId, access }: { matterId: string; access: MatterAccess }) {
  const [state, action, pending] = useActionState(setAccessAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="matterId" value={matterId} />
      {/* Remounts on a saved change, so the checked option follows the matter. */}
      <AccessOptions key={access} value={access} />
      {state?.error ? <FieldError id="access-error">{state.error}</FieldError> : null}
      <div>
        <Button type="submit" variant="outline" size="lg" className="px-4 text-small" disabled={pending}>
          Save access
        </Button>
      </div>
    </form>
  );
}
