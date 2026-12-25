import "server-only";
import { cacheLife } from "next/cache";

/**
 * When a public page is out (owner, 2026-12-23: not all at once). Every template has a day, and later every article.
 * On the live site one that is still to come can't be opened, listed or found. Everywhere else, this computer or a
 * preview, all of them show, so someone can read them first.
 *
 * To see the site as it will be on some day, start it with SPECTOR_RELEASE_DAY=2027-01-15. The live site ignores that.
 */
type Env = Record<string, string | undefined>;

export interface Release {
  /** Today in New York, as 2027-01-15. */
  day: string;
  /** Whether pages still to come show too. */
  early: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NEW_YORK = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const NEW_YORK_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** How many seconds are left of today in New York. (An hour out on the two days a year the clocks change, which is fine here.) */
export function leftOfDay(now: Date): number {
  const [h = 0, m = 0, s = 0] = NEW_YORK_CLOCK.format(now).split(":").map(Number);
  return 86_400 - (h * 3600 + m * 60 + s);
}

/** The live site: the same test as `isProductionDeployment` in checks-server.ts, which is too much to load here. */
const live = (env: Env) => env.NODE_ENV === "production" && (env.VERCEL_ENV === "production" || env.SPECTOR_ENV === "production");

export function releaseAt(now: Date, env: Env = process.env): Release {
  const today = NEW_YORK.format(now);
  if (live(env)) return { day: today, early: false };
  const asked = env.SPECTOR_RELEASE_DAY?.trim() ?? "";
  return DAY.test(asked) ? { day: asked, early: false } : { day: today, early: true };
}

/**
 * Today's, kept until the day turns in New York. A page that asks is built ahead and kept just as long, then made again
 * for its next visitor. So a page comes out on its day with no deployment, and nobody is shown yesterday's "not found".
 */
export async function release(): Promise<Release> {
  "use cache";
  const now = new Date();
  // Never under ten minutes: Next won't build a page ahead when it's kept for less than five.
  const left = Math.max(leftOfDay(now), 600);
  cacheLife({ stale: 300, revalidate: left, expire: left + 60 });
  return releaseAt(now);
}

/** Whether a visitor can open it here: its day has come. Without a day it never does. */
export const isOut = (day: string | undefined, r: Release) => r.early || (day !== undefined && day <= r.day);
