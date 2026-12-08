/**
 * What may be logged of an error: its name and, for a database error, its code (a Postgres SQLSTATE such as
 * 23505). Never the message, detail or the object itself: a Postgres error can carry user text (a fact, a
 * jurisdiction, a document name).
 */
export function errorSummary(err: unknown): string {
  if (!(err instanceof Error)) return "unknown";
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,16}$/.test(code) ? `${err.name} ${code}` : err.name;
}
