/** A member's connection to a tool. */
export interface Connection {
  /** The account at the tool, as the tool names it; null when it doesn't say. */
  account: string | null;
  /** The tool stopped accepting the connection: the member has to connect again. */
  expired: boolean;
}

/** Whether a tool can be connected here, and the member's connection to it. Failed: it can, but the connection couldn't be read. */
export type ToolStatus = { on: false } | { on: true; connection: Connection | null } | { on: true; failed: true };

/** Whether what a member brought in from a tool is kept up to date, and how the last look went. */
export interface KeepUpToDate {
  on: boolean;
  /** Why it isn't running: the connection has gone, or Spector turned it off, as a colleague took over or they may no longer import. */
  stopped: "not_connected" | "expired" | "other_account" | "colleague" | "not_allowed" | null;
  /** When it last looked, and how many clients and people that changed. */
  checkedAt: string | null;
  changed: number;
  /** What's new at the tool since they last brought some in, as it's said: "2 companies and 5 contacts". Null when nothing is. */
  waiting: string | null;
  /** How many details here aren't what the tool last gave, to choose between; `more` when there may be more than that. */
  differing: { n: number; more: boolean } | null;
}
/** `keeper` is the colleague who keeps the same account up to date already. */
export type KeepAnswer = { ok: true; now: KeepUpToDate | null } | { ok: false; keeper: string | null };

/** Keeping what came from a tool up to date: how it stands (null when nothing did), on or off, and looking now. */
export interface ToolUpdates {
  read: () => Promise<KeepUpToDate | null>;
  keep: (on: boolean) => Promise<KeepAnswer>;
  look: () => Promise<KeepAnswer>;
}

/**
 * What the Integrations screen asks the server (./actions). Given to it by the page it's on, so the screen itself holds
 * no server code: the sample firm at /try shows it with none of this, and every tool there is still to come.
 */
export interface ToolConnections {
  /** Every tool that can be connected here, by id. One that is left out can't be. */
  statuses: () => Promise<Record<string, ToolStatus>>;
  /** The address of the tool's own consent screen, for the browser to go to. */
  connect: (id: string) => Promise<{ ok: true; url: string } | { ok: false }>;
  disconnect: (id: string) => Promise<{ ok: boolean }>;
  /** By tool, for those that can be kept up to date. */
  updates?: Partial<Record<string, ToolUpdates>>;
}
