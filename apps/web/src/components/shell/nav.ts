/**
 * What the server allows, for client frames. Browser-safe: each server page passes `NavFeatures` (from
 * `navFeatures(env)` in checks-server); the rail itself is driven by `MODULES` (lib/modules.ts).
 */

/** What the server knows and the client frame needs. */
export interface NavFeatures {
  checksOn: boolean;
  history: boolean;
  /** The local firm database is on: Clients and Matters are built. */
  foundation?: boolean;
  /** Chat is on (C4): Recent lists chats too. */
  chatOn?: boolean;
}

export const NO_FEATURES: NavFeatures = { checksOn: false, history: false };

/** History (/checks) is there to link to: checks are on and there is a store for them. */
export function historyOn(features: NavFeatures): boolean {
  return features.checksOn && features.history;
}

/**
 * Where Settings opens: its first section, linked to directly. `/settings` itself is only a redirect in the config,
 * so a link to it made every visit a second round trip through the redirect, and the page swapped in late.
 */
export const SETTINGS_HOME = "/settings/firm";
