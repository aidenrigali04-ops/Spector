/** Something SQL can be run on: a transaction inside `asMember` or `asServer`. */
export interface Queryable {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
}

/**
 * The firm database as callers see it. Local development implements it over PGlite on disk
 * (`openLocalDb`); Phase B's Supabase stack implements it over a real connection.
 */
export interface SpectorDb {
  /**
   * Runs `fn` as a signed-in person, with row-level security: one committed transaction with
   * `set local role authenticated` and `request.jwt.claim.sub` set, as Supabase does. Rolled back if `fn` throws.
   */
  asMember<T>(userId: string, fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Runs `fn` as the server, without row-level security (seed, sign-in lookup, retention). One transaction. */
  asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export type FirmRole = "owner" | "admin" | "attorney" | "paralegal" | "staff";

export const FIRM_ROLE_LABELS: Record<FirmRole, string> = {
  owner: "Owner",
  admin: "Admin",
  attorney: "Attorney",
  paralegal: "Paralegal",
  staff: "Staff",
};
