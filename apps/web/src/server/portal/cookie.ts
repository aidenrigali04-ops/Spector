import "server-only";
import { cookies } from "next/headers";

/*
 * A client's session in their browser: a key kept for one firm's portal, which the page's scripts can't read and no
 * other page is sent. The database holds its hash and ends it.
 */

const COOKIE = "spector_portal";
const optionsFor = (address: string) =>
  ({ httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: `/portal/${address}` }) as const;

export async function readPortalSession(): Promise<string | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export async function keepPortalSession(address: string, session: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(COOKIE, session, { ...optionsFor(address), expires: expiresAt });
}

export async function dropPortalSession(address: string): Promise<void> {
  (await cookies()).set(COOKIE, "", { ...optionsFor(address), maxAge: 0 });
}
