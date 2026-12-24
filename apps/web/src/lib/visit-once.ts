import { addressKey, authHash, clientIp } from "./auth-limits";

type Env = Record<string, string | undefined>;

/*
 * Whether an opening of someone's page is a person's, and a new one. A reload, or coming back within half an hour,
 * isn't a second visit. That's remembered in this process's memory only, under a scrambled form of the network
 * address, and never stored (the Privacy policy says so, under "What we keep").
 */

const HALF_HOUR = 30 * 60_000;
/** Never more than this in memory, whoever is knocking. */
const MOST = 20_000;
/** When each may count again, the oldest first. */
const seen = new Map<string, number>();

// Cubot makes phones.
const ROBOT = /(?<!cu)bot|crawl|spider|slurp|preview|headless|lighthouse|pingdom|monitor|fetch|scan|curl|wget|python|axios|node|java|ruby|go-http|facebookexternalhit|whatsapp|embed/i;
/** A program rather than a person, by its own name for itself. */
export const isRobot = (agent: string | null) => !agent || ROBOT.test(agent);

/** Whether this visitor's opening of `what` counts: true once, then not for half an hour. Without an address to tell visitors apart, always. */
export function countsNow(headers: Headers, what: string, env: Env = process.env, now = Date.now()): boolean {
  const ip = clientIp(headers, env);
  if (ip === "local" || ip === "unknown") return true;
  for (const [key, until] of seen) {
    if (until > now && seen.size < MOST) break;
    seen.delete(key);
  }
  const key = authHash(env, `visit:${what}:${addressKey(ip)}`);
  if (seen.has(key)) return false;
  seen.set(key, now + HALF_HOUR);
  return true;
}
