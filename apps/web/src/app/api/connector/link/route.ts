import { cookies } from "next/headers";
import { connection } from "next/server";
import { authCookieOptions } from "@/lib/auth-cookies";
import { linkDepsFromEnv } from "@/lib/connector/links";
import { connectorOn } from "@/lib/connector/settings";
import { CONNECTOR_COOKIE, ensureSetupLink, setupLink } from "@/lib/connector/setup";
import { siteUrl } from "@/lib/env";

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const NOT_FOUND_COPY = "Not found.";
export const LIMITED_COPY = "This connection has made its links for today. Try again tomorrow, or sign in.";
export const UNAVAILABLE_COPY = "Your link couldn't be made right now. Please try again.";

const originOf = (request: Request) => siteUrl(process.env) ?? new URL(request.url).origin;

/**
 * This browser's connector link, for the setup page. `{ link }`: `{ state: "live", url, daysLeft, connected }`,
 * `{ state: "ended" }` or `{ state: "none" }`. The link's secret is in an httpOnly cookie; the page is handed the
 * whole address because copying it is the point. 404 while the connector is off.
 */
export async function GET(request: Request) {
  await connection();
  if (!connectorOn(process.env)) return error(404, NOT_FOUND_COPY);
  const token = (await cookies()).get(CONNECTOR_COOKIE)?.value;
  try {
    return Response.json({ link: await setupLink(linkDepsFromEnv(process.env), token, originOf(request)) }, { headers: { "cache-control": "no-store" } });
  } catch {
    return error(503, UNAVAILABLE_COPY);
  }
}

/** Makes this browser's link if it has none (no account; 7 days), and answers it as GET does. */
export async function POST(request: Request) {
  await connection();
  if (!connectorOn(process.env)) return error(404, NOT_FOUND_COPY);
  const jar = await cookies();
  const result = await ensureSetupLink(linkDepsFromEnv(process.env), jar.get(CONNECTOR_COOKIE)?.value, request.headers, originOf(request));
  if (result === "limited") return error(429, LIMITED_COPY);
  if (result === "unavailable") return error(503, UNAVAILABLE_COPY);
  if (result.made) jar.set(CONNECTOR_COOKIE, result.made.token, { ...authCookieOptions(process.env), path: "/", expires: result.made.expiresAt });
  return Response.json({ link: result.link }, { headers: { "cache-control": "no-store" } });
}
