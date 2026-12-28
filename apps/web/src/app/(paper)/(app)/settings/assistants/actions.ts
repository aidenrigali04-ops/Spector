"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { issueMemberLink, memberLinkDepsFromEnv, revokeMemberLink } from "@/lib/connector/member-links";
import { connectorOn, originOf } from "@/lib/connector/settings";
import { linkUrl } from "@/lib/connector/setup";
import { getViewer } from "@/server/viewer";

/*
 * Settings, Assistants: a member makes and turns off their own connector links. The link tables are server-only
 * (no signed-in grant), so these actions name the signed-in member on every read and write: `getViewer` says who
 * that is, and nothing the browser sends does.
 */

export type LinkMade = { ok: true; link: { id: string; madeAt: string; lastUsedAt: null }; url: string } | { ok: false; why: "full" | "off" | "failed" };

/** A new link for the signed-in member. Its address is in this answer only: Spector keeps a hash, never the link. */
export async function makeAssistantLink(): Promise<LinkMade> {
  try {
    const viewer = await getViewer();
    if (!connectorOn(process.env)) return { ok: false, why: "off" };
    const made = await issueMemberLink(memberLinkDepsFromEnv(), { userId: viewer.id, firmId: viewer.firm.id });
    if (made === "full") return { ok: false, why: "full" };
    revalidatePath("/settings/assistants");
    const h = await headers();
    return { ok: true, link: { id: made.link.id, madeAt: made.link.issuedAt.toISOString(), lastUsedAt: null }, url: linkUrl(originOf(h, process.env), made.token) };
  } catch (err) {
    // A session that has run out goes to sign-in.
    unstable_rethrow(err);
    console.error("[spector] Could not make an assistant link", err instanceof Error ? err.name : "error");
    return { ok: false, why: "failed" };
  }
}

const Id = z.uuid();

/** Turns off one of the signed-in member's own links. Anyone else's id changes nothing. */
export async function turnOffAssistantLink(id: string): Promise<{ ok: boolean }> {
  const parsed = Id.safeParse(id);
  if (!parsed.success) return { ok: false };
  try {
    const viewer = await getViewer();
    const ok = await revokeMemberLink(memberLinkDepsFromEnv(), { userId: viewer.id, firmId: viewer.firm.id }, parsed.data);
    if (ok) revalidatePath("/settings/assistants");
    return { ok };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not turn off an assistant link", err instanceof Error ? err.name : "error");
    return { ok: false };
  }
}
