import "server-only";
import { timingSafeEqual } from "node:crypto";

/** Whether a request carries `Authorization: Bearer <CRON_SECRET>`, as Vercel's schedules send it. With no secret set, none is let in. */
export function fromSchedule(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
