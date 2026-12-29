import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { localDataDir } from "@/lib/local-db";
import { sessionSecret } from "@/lib/session";

/*
 * The two secrets of getting paid (M5, slice 3a).
 *
 * The pay link: each invoice's token is an HMAC of its id under the server's secret, so the link needs no table to
 * look it up and can't be guessed from the invoice's number or id. The database keeps only the token's SHA-256
 * (invoice_pay_links), so a copy of the database opens no pay page. Rotating the secret retires every link; the
 * next copy registers the new one.
 *
 * The processor's events: signed the way Stripe signs its webhooks (`t=<unix seconds>,v1=<hex HMAC-SHA256 of
 * "t.body">`) under BILLING_WEBHOOK_SECRET, or a secret derived from the session secret when that isn't set. The
 * simulated processor signs its events and hands them to the same receiver a real one's webhook reaches.
 */

type Env = Record<string, string | undefined>;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** How far an event's signed time may be from now, as Stripe's libraries allow. */
export const EVENT_TOLERANCE_SECONDS = 300;

/** The token in an invoice's pay link: 43 URL-safe characters. */
export function payLinkToken(invoiceId: string, env: Env = process.env): string {
  return createHmac("sha256", sessionSecret(env, localDataDir(env))).update(`invoice-pay-link:${invoiceId}`).digest("base64url");
}

/** The token in a retainer request's link: its own, so neither opens the other. */
export function retainerLinkToken(retainerId: string, env: Env = process.env): string {
  return createHmac("sha256", sessionSecret(env, localDataDir(env))).update(`retainer-pay-link:${retainerId}`).digest("base64url");
}

/** Whether a string has the shape of a pay link token, checked before anything is looked up. */
export const isPayLinkToken = (token: string) => TOKEN.test(token);

/** What the database keeps of a token. */
export const payLinkHash = (token: string) => createHash("sha256").update(token, "utf8").digest();

export function billingWebhookSecret(env: Env = process.env): string {
  const set = env.BILLING_WEBHOOK_SECRET?.trim();
  if (set && set.length >= 32) return set;
  return createHmac("sha256", sessionSecret(env, localDataDir(env))).update("billing-webhook").digest("hex");
}

/** The Stripe-Signature-style header for a body, signed at `atSeconds`. */
export function signEvent(body: string, secret: string, atSeconds: number): string {
  const t = Math.floor(atSeconds);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

/** Whether a header signs this body with this secret, within the tolerance of now. */
export function verifyEventSignature(body: string, header: string | null, secret: string, nowSeconds: number): boolean {
  if (!header || header.length > 1000) return false;
  const parts = new Map<string, string[]>();
  for (const piece of header.split(",")) {
    const at = piece.indexOf("=");
    if (at < 1) continue;
    const key = piece.slice(0, at).trim();
    parts.set(key, [...(parts.get(key) ?? []), piece.slice(at + 1).trim()]);
  }
  const t = Number(parts.get("t")?.[0]);
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > EVENT_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"), "utf8");
  return (parts.get("v1") ?? []).some((sig) => {
    const given = Buffer.from(sig, "utf8");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
