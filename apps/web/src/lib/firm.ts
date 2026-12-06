import "server-only";
import type { SpectorDb } from "@spector/db";
import { notFound } from "next/navigation";
import { localDbFromEnv } from "./local-db";
import { foundationOn, requireMember, type Member } from "./member";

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
