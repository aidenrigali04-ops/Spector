"use server";

import { inviteToPortal, newPortalLink, turnOffPortal, type PortalChange, type PortalLinkResult } from "@/server/portal/people";

/*
 * Who at a client has the firm's portal, changed from the client's record. A lawyer's to do: the database checks who's
 * asking, and that they can see the client. A link comes back once, to pass on; nothing is sent.
 */

const text = (value: unknown): string => (typeof value === "string" ? value : "");

export async function givePortal(clientId: string, person: { name: string; email: string }): Promise<PortalLinkResult> {
  return inviteToPortal(text(clientId), text(person?.name), text(person?.email));
}

/** In place of any link still open for them. */
export async function renewPortalLink(accessId: string): Promise<PortalLinkResult> {
  return newPortalLink(text(accessId));
}

export async function endPortal(accessId: string): Promise<PortalChange> {
  return turnOffPortal(text(accessId));
}
