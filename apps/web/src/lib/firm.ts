import "server-only";
import type { SpectorDb } from "@spector/db";
import { notFound } from "next/navigation";
import { localDbFromEnv } from "./local-db";
import { foundationOn, requireMember, type Member } from "./member";
import { errorSummary } from "./error-summary";

/**
 * The firm database and the signed-in member, for a firm screen or action. Not found when the firm
 * database is off; anyone signed out goes to /sign-in. Every read and write then runs as the member.
 */
export async function firmContext(env: Record<string, string | undefined> = process.env): Promise<{ db: SpectorDb; member: Member }> {
  if (!foundationOn(env)) notFound();
  const member = await requireMember();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  return { db, member };
}

/**
 * A firm screen's read, with a failure kept apart from "not found": the caller shows its own error state.
 * Only database work goes in `load`; `notFound()` is decided by the caller from the value, so a walled id
 * is never mistaken for a failure.
 */
export async function tryLoad<T>(load: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await load() };
  } catch (err) {
    console.error("Firm screen read failed", errorSummary(err));
    return { ok: false };
  }
}
