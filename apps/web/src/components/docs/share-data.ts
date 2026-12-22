import type { ShareOp, SharesView } from "@/server/docs/shares";

/*
 * The Share dialog's reads and changes (/api/docs/[id]/shares). Each answer is the sharing as it is now, or what
 * went wrong, as the dialog says it.
 */

export type { SharesView };

export type SharesFailure =
  "missing" | "removed" | "read_only" | "owner" | "cant_open" | "invalid" | "off" | "failed";

export const SHARE_MESSAGES: Record<SharesFailure, string> = {
  missing: "This document isn't available any more",
  removed: "This document is in the trash. Restore it to share it.",
  read_only: "Only editors can change who has access",
  owner: "The owner can always edit",
  cant_open: "They can't open documents on this matter, so it can't be shared with them",
  invalid: "Couldn't change who has access",
  off: "Sharing isn't available yet. Try again in a minute.",
  failed: "Couldn't change who has access. Try again.",
};

const FAILURE: Record<string, SharesFailure> = {
  not_found: "missing",
  removed: "removed",
  read_only: "read_only",
  owner: "owner",
  cant_open: "cant_open",
  bad_request: "invalid",
  too_large: "invalid",
  unsupported: "invalid",
  off: "off",
};

type Answer = { shares: SharesView } | { error: SharesFailure };

/** The document's sharing, or (with `op`) a change to it. */
export async function askShares(docId: string, op?: ShareOp): Promise<Answer> {
  try {
    const res = await fetch(`/api/docs/${docId}/shares`, {
      method: op ? "POST" : "GET",
      headers: op ? { "content-type": "application/json" } : undefined,
      body: op ? JSON.stringify(op) : undefined,
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      shares?: SharesView;
      error?: string;
    } | null;
    if (res.ok && body?.shares) return { shares: body.shares };
    return { error: FAILURE[body?.error ?? ""] ?? "failed" };
  } catch {
    return { error: "failed" };
  }
}
