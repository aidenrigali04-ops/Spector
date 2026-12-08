"use client";

import { addToTeamAction, removeFromTeamAction } from "@/app/(paper)/(app)/matters/firm-actions";
import { Button, fieldClass } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ROW, ROW_ITEM, RowCard } from "./firm-body";
import { FieldError, LABEL } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

export const TEAM_ADD_FAILED_COPY = "They couldn't be added to the team. Please try again.";
export const TEAM_REMOVE_FAILED_COPY = "They couldn't be removed from the team. Please try again.";

/** A team row as the browser gets it: the id only when the member can manage the team. */
export interface TeamRow {
  id?: string;
  name: string;
  role: string;
  lead: boolean;
}

/**
 * A matter's team. With `canManage`: "Add someone" (firm members not on the team) and a Remove per row.
 * Without it, the names only: no control that would always be refused.
 */
export function TeamPanel({
  matterId,
  team,
  candidates,
  canManage,
  initialError,
}: {
  matterId: string;
  team: readonly TeamRow[];
  candidates: readonly { id: string; name: string }[];
  canManage: boolean;
  initialError?: string;
}) {
  const {
    state: removed,
    pending: removing,
    onSubmit: onRemove,
  } = useGuardedForm(
    removeFromTeamAction,
    TEAM_REMOVE_FAILED_COPY,
    undefined,
    initialError ? { error: initialError } : undefined,
  );
  const {
    state: added,
    pending: adding,
    onSubmit: onAdd,
  } = useGuardedForm(addToTeamAction, TEAM_ADD_FAILED_COPY);
  const error = removed?.error ?? added?.error;
  // The only lead can't be removed (the database refuses it), so their row offers no Remove.
  const soleLead = team.filter((p) => p.lead).length === 1;
  return (
    <div className="flex flex-col gap-4">
      <RowCard>
        {team.map((p, i) => (
          <li
            key={p.id ?? `${i}:${p.name}`}
            className={cn("flex min-h-11 items-center justify-between gap-4", ROW_ITEM, ROW)}
          >
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-sm font-medium break-words">{p.name}</span>
              <span className="text-xs text-muted">
                {p.role}
                {p.lead ? " · Lead" : null}
              </span>
            </span>
            {canManage && p.id && p.lead && soleLead ? (
              <span className="text-xs text-muted">A matter needs at least one lead.</span>
            ) : canManage && p.id ? (
              <form onSubmit={onRemove}>
                <input type="hidden" name="matterId" value={matterId} />
                <input type="hidden" name="userId" value={p.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  disabled={removing}
                  aria-label={`Remove ${p.name} from the team`}
                >
                  Remove
                </Button>
              </form>
            ) : null}
          </li>
        ))}
      </RowCard>
      {error ? <FieldError id="team-error">{error}</FieldError> : null}
      {canManage && candidates.length > 0 ? (
        <form onSubmit={onAdd} className="flex flex-col gap-2">
          <label htmlFor="team-add" className={LABEL}>
            Add someone
          </label>
          <div className="flex flex-wrap gap-2">
            <input type="hidden" name="matterId" value={matterId} />
            <select
              id="team-add"
              name="userId"
              className={cn(fieldClass, "h-11 min-w-0 flex-1 px-3")}
            >
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button
              type="submit"
              variant="secondary"
              size="lg"
              className="px-4 text-sm"
              disabled={adding}
            >
              Add
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
