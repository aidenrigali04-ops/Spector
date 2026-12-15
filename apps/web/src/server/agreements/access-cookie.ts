import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";

/*
 * A browser that entered a link's access code keeps the key the database gave it in a cookie of its own: named
 * for the link (by a hash, so the cookie never carries the link), sent only to that link's page, never readable
 * by scripts, and gone when the database's twelve hours are.
 */

const KEY = /^[0-9a-f]{64}$/;

export const accessCookieName = (token: string) => `spector_access_${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;

/** This browser's key for a link, when it has one. */
export async function readAccessKey(token: string): Promise<string | null> {
  const value = (await cookies()).get(accessCookieName(token))?.value;
  return value && KEY.test(value) ? value : null;
}

export async function writeAccessKey(token: string, key: string, expiresAt: string): Promise<void> {
  (await cookies()).set(accessCookieName(token), key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: `/sign/${token}`,
    expires: new Date(expiresAt),
  });
}
