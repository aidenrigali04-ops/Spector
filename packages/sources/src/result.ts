export type SourceFailureReason =
  | "not_found"
  | "unavailable"
  | "rate_limited"
  | "unknown_reporter"
  | "ambiguous"
  | "not_configured";

/**
 * Every source lookup returns this instead of throwing. `not_found` means the lookup succeeded and
 * returned nothing; a source that could not be asked is `unavailable` (or `rate_limited`), never `not_found`.
 */
export type SourceResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: SourceFailureReason;
      detail?: string;
      retryAt?: string;
      /** Set on a `rate_limited` that is Spector's own treatment share running out, not CourtListener's 429. */
      budget?: true;
    };

export function ok<T>(value: T): SourceResult<T> {
  return { ok: true, value };
}

export function fail<T = never>(
  reason: SourceFailureReason,
  detail?: string,
  retryAt?: string,
): SourceResult<T> {
  return {
    ok: false,
    reason,
    ...(detail !== undefined ? { detail } : {}),
    ...(retryAt !== undefined ? { retryAt } : {}),
  };
}
