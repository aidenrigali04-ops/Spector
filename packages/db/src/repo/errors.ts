/** The Postgres error code of a failed query, when there is one. */
export function pgCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** The constraint a failed query broke, when it broke one. The hosted driver calls it `constraint_name`, PGlite `constraint`. */
export function pgConstraint(err: unknown): string | undefined {
  const e = err as { constraint_name?: unknown; constraint?: unknown } | null;
  const name = e?.constraint_name ?? e?.constraint;
  return typeof name === "string" ? name : undefined;
}

export function pgMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The matter or the client was shared with them to look at (`private.refuse_viewer`): the database's own words say so. */
export function isViewOnly(err: unknown): boolean {
  return (err as { hint?: unknown } | null)?.hint === "view_only";
}

/** It was work given to somebody who can only look (`private.refuse_viewer_owner`). */
export function isViewOnlyOwner(err: unknown): boolean {
  return (err as { hint?: unknown } | null)?.hint === "view_only_owner";
}

/** A row-level security refusal (insufficient_privilege, or a WITH CHECK failure). */
export function isRlsRefusal(err: unknown): boolean {
  return pgCode(err) === "42501" || /row-level security/.test(pgMessage(err));
}

/** The copy the database uses when the last lead would leave a matter's team. */
export const LAST_LEAD_COPY = "A matter needs at least one lead.";

export function isLastLead(err: unknown): boolean {
  return pgMessage(err).includes(LAST_LEAD_COPY);
}

/** The signed-in person, as the repo needs them. `MemberRow` fits. */
export interface Actor {
  userId: string;
  firmId: string;
}
