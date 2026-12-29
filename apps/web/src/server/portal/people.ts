import "server-only";
import { unstable_rethrow } from "next/navigation";
import { canSend } from "../agreements/queries";
import { viewOnlyWords } from "../crm/view-only";
import { asViewer, call, row } from "../sql";
import { administers } from "../viewer";

/*
 * Who at a client has the portal, for the client's record, and what a lawyer does about it. Read and changed as the
 * signed-in member: the database decides who sees a client and who may give someone a sign-in, and its refusals are
 * written for people. Nothing is sent: a link is shown once, to pass on.
 */

export interface PortalPerson {
  id: string;
  name: string;
  email: string;
  granted_at: string;
  /** When they last had this client's part of the portal on screen. */
  seen_at: string | null;
  /** While a link they haven't used still opens. */
  link_expires_at: string | null;
  /** They've used a link for this client. */
  joined: boolean;
  /** They've joined the firm since, and sign in to Spector itself. */
  member: boolean;
  /** Something new on this client, or on the matter asked about, would show to them. */
  sees: boolean;
  /**
   * Nothing on this client shows to them, until they use a new link from someone who can see it: whoever made the one
   * they chose their password with has left the firm, or can't see this client any more.
   */
  stopped: "left" | "closed" | null;
  /** Matters the reader can open whose agreements or updates don't show to them: whoever made their link can't open them. */
  hidden: { id: string; name: string }[];
}

export interface PortalPeople {
  /** The firm, as the message with a link names it. */
  firm: string;
  people: PortalPerson[];
  /** The firm's published address; without one the portal isn't open. */
  address: string | null;
  /** The firm's lawyers give a client a sign-in. */
  canInvite: boolean;
  /** Owners and admins publish the brand, which opens the portal. */
  canPublish: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** With a matter, who would see something new on it; nobody when the reader can't open it. */
export async function portalPeople(clientId: string, matterId: string | null = null): Promise<PortalPeople> {
  return asViewer(async (q, viewer) => {
    const kit = await row<{ portal_address: string }>(q, "select portal_address from public.brand_kits where workspace_id = $1 and stage = 'published'", [viewer.firm.id]);
    const asked = UUID.test(clientId) && (matterId === null || UUID.test(matterId));
    return {
      firm: viewer.firm.name,
      people: asked ? await call<PortalPerson[]>(q, "public.portal_people($1, $2)", [clientId, matterId]) : [],
      address: kit?.portal_address ?? null,
      canInvite: canSend(viewer.role),
      canPublish: administers(viewer.role),
    };
  });
}

/** A link to pass on, shown once: only its hash is kept. */
export interface PortalLink {
  access: string;
  path: string;
  expiresAt: string;
}
export type PortalLinkResult = { ok: true; link: PortalLink } | { ok: false; message: string };
export type PortalChange = { ok: true } | { ok: false; message: string };

const NOT_THERE = "That isn't there any more. Refresh the page.";

/** What the person is told when the database refuses: its words, where they were written for them. */
export function refusal(err: unknown): { ok: false; message: string } {
  unstable_rethrow(err);
  const e = err as { hint?: unknown; message?: unknown } | null;
  if (typeof e?.hint === "string" && e.hint.startsWith("portal_") && typeof e.message === "string") return { ok: false, message: e.message };
  const looks = viewOnlyWords(err);
  if (looks) return { ok: false, message: looks };
  console.error("[spector] A change to who has the client portal failed", err);
  return { ok: false, message: "That didn't go through. Try again." };
}

async function link(sql: string, params: unknown[]): Promise<PortalLinkResult> {
  try {
    const l = await asViewer((q) => call<{ access: string; address: string; token: string; expires_at: string }>(q, sql, params));
    return { ok: true, link: { access: l.access, path: `/portal/${l.address}/join/${l.token}`, expiresAt: l.expires_at } };
  } catch (err) {
    return refusal(err);
  }
}

export const inviteToPortal = async (clientId: string, name: string, email: string): Promise<PortalLinkResult> =>
  UUID.test(clientId) ? link("public.portal_invite($1, $2, $3)", [clientId, name, email]) : { ok: false, message: NOT_THERE };
export const newPortalLink = async (accessId: string): Promise<PortalLinkResult> =>
  UUID.test(accessId) ? link("public.portal_new_link($1)", [accessId]) : { ok: false, message: NOT_THERE };

export async function turnOffPortal(accessId: string): Promise<PortalChange> {
  if (!UUID.test(accessId)) return { ok: false, message: NOT_THERE };
  try {
    await asViewer((q) => q.query("select public.portal_turn_off($1)", [accessId]));
    return { ok: true };
  } catch (err) {
    return refusal(err);
  }
}
