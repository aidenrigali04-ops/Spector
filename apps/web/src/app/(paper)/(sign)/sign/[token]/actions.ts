"use server";

import { MAX_SIGNATURE_IMAGE, SIGNATURE_STYLES, type SignatureStyle, type SigningValues } from "@spector/core/agreements";
import { headers } from "next/headers";
import { declineAgreement, signAgreement, signingOpened, type SigningResult, type Visitor } from "@/server/agreements/signing";

/*
 * The signing page's actions. Whoever holds the link is the signer; the database checks the link, the turn, the
 * consent and every field. Each records where the request came from (its address and browser) on the trail.
 */

async function visitor(): Promise<Visitor> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { ip: (forwarded || h.get("x-real-ip") || null)?.slice(0, 64) ?? null, userAgent: h.get("user-agent")?.slice(0, 500) ?? null };
}

/** The signer opened the page. */
export async function signingPageOpened(token: string): Promise<void> {
  try {
    await signingOpened(String(token), await visitor());
  } catch (err) {
    // Not the signer's problem: the page still works, and the next opening records it.
    console.error("[spector] Recording a signing page view failed", err);
  }
}

/** Checks the shape of what the page sends before the database does: values, as strings or signatures. */
function readValues(input: unknown): SigningValues | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: SigningValues = {};
  for (const [id, v] of Object.entries(input)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(id)) return null;
    if (typeof v === "string") {
      if (v.length > 1000) return null;
      out[id] = v;
    } else if (v && typeof v === "object") {
      const s = v as Record<string, unknown>;
      const text = typeof s.text === "string" ? s.text.slice(0, 200) : "";
      if (s.method === "typed") {
        if (s.style !== undefined && !(SIGNATURE_STYLES as readonly unknown[]).includes(s.style)) return null;
        out[id] = s.style === undefined ? { method: "typed", text } : { method: "typed", text, style: s.style as SignatureStyle };
      } else if (
        (s.method === "drawn" || s.method === "uploaded") &&
        typeof s.image === "string" &&
        s.image.length <= MAX_SIGNATURE_IMAGE &&
        s.image.startsWith("data:image/png;base64,")
      ) {
        out[id] = { method: s.method, text, image: s.image };
      } else return null;
    } else return null;
  }
  return out;
}

export async function finishSigning(token: string, values: unknown, consent: boolean): Promise<SigningResult<{ status: string; opened: number }>> {
  const read = readValues(values);
  if (!read) return { ok: false, error: "invalid", message: "Something you filled in can't be kept. Check it and try again." };
  return signAgreement(String(token), read, consent === true, await visitor());
}

export async function declineSigning(token: string, reason: string): Promise<SigningResult<null>> {
  return declineAgreement(String(token), String(reason ?? "").slice(0, 1000), await visitor());
}
