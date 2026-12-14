import "server-only";
import { setupProgress, type SetupProgress } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { asViewer, row } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * The firm's guided setup (Phase 1, Slice 3): which of its four steps the firm has done, worked out by
 * public.firm_setup from the firm's own data (20261224000800_firm_setup), and whether the owner has opened setup
 * and the checklist is hidden.
 */

export interface FirmSetupView {
  /** False in a personal workspace, which has no setup. */
  isFirm: boolean;
  /** An owner or admin of a firm: they walk through setup and see the checklist. */
  canSetUp: boolean;
  /** The firm's owner: Home sends them to setup once, before it was ever opened. */
  isOwner: boolean;
  firmName: string;
  progress: SetupProgress;
  /** Setup was opened at least once. */
  started: boolean;
  /** The checklist is hidden from Home, for the whole firm. */
  hidden: boolean;
}

interface SetupRow {
  profile: boolean;
  brand: boolean;
  data: boolean;
  team: boolean;
  started: boolean;
  hidden: boolean;
}

const NOTHING = { profile: false, brand: false, data: false, team: false };

/** The signed-in person's firm setup. One read per request. */
export const firmSetup = cache(
  async (): Promise<FirmSetupView> =>
    asViewer(async (q, viewer) => {
      const r = await row<SetupRow>(
        q,
        `select profile, brand, data, team, started_at is not null as started, hidden_at is not null as hidden
         from public.firm_setup($1)`,
        [viewer.firm.id],
      );
      const isFirm = r !== null;
      return {
        isFirm,
        canSetUp: isFirm && administers(viewer.role),
        isOwner: viewer.role === "owner",
        firmName: viewer.firm.name,
        progress: setupProgress(r ? { profile: r.profile, brand: r.brand, data: r.data, team: r.team } : NOTHING),
        started: r?.started ?? false,
        hidden: r?.hidden ?? false,
      };
    }),
);

/**
 * The firm's setup, or null when it can't be read: say, in the minutes between a deploy and its migration reaching
 * the hosted database. For a page's extra (a link, a note): setup never takes a page down. `where` names it in the log.
 */
export async function firmSetupOrNull(where: string): Promise<FirmSetupView | null> {
  try {
    return await firmSetup();
  } catch (error) {
    unstable_rethrow(error);
    console.error(`[spector] Couldn't read the firm's setup for ${where}`, error);
    return null;
  }
}
