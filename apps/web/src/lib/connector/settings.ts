import { checksEnabled } from "@/lib/checks-server";
import { ConnectorEnv, siteUrl } from "@/lib/env";

type Env = Record<string, string | undefined>;

/** A demo link works for this many days from the moment it is made. */
export const DEMO_DAYS = 7;

/** The connector answers only with its own flag on and checks on (so, in production, the durable run counter). */
export function connectorOn(env: Env): boolean {
  return ConnectorEnv.parse(env).SPECTOR_CONNECTOR === "true" && checksEnabled(env);
}

export interface ConnectorSettings {
  demoDailyRuns: number;
  /** Checks a member's link may start per day. */
  memberDailyRuns: number;
  /** All demo links together, per day. */
  demoTotalDailyRuns: number;
  waitSeconds: number;
}

export function connectorSettings(env: Env): ConnectorSettings {
  const parsed = ConnectorEnv.parse(env);
  return { demoDailyRuns: parsed.SPECTOR_CONNECTOR_DEMO_DAILY_RUNS, memberDailyRuns: parsed.SPECTOR_CONNECTOR_MEMBER_DAILY_RUNS, demoTotalDailyRuns: parsed.SPECTOR_CONNECTOR_DEMO_TOTAL_DAILY_RUNS, waitSeconds: parsed.SPECTOR_CONNECTOR_WAIT_SECONDS };
}

/** This site's address for a server action, which has the request's headers and no URL: SPECTOR_SITE_URL when set, else the host the browser asked for. */
export function originOf(headers: Headers, env: Env): string {
  const site = siteUrl(env);
  if (site) return site.replace(/\/+$/, "");
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return `${headers.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;
}

/**
 * This site's address as the lawyer reaches it, for their link and the sign-in pointer: SPECTOR_SITE_URL when set,
 * else the request's own host (from the Host header: `request.url` says localhost even when the server listens on
 * 127.0.0.1 only).
 */
export function requestOrigin(request: Request, env: Env): string {
  const site = siteUrl(env);
  if (site) return site.replace(/\/+$/, "");
  const url = new URL(request.url);
  const host = request.headers.get("host");
  return host ? `${url.protocol}//${host}` : url.origin;
}
