/** A member's connection to a tool. */
export interface Connection {
  /** The account at the tool, as the tool names it; null when it doesn't say. */
  account: string | null;
  /** The tool stopped accepting the connection: the member has to connect again. */
  expired: boolean;
}

/** Whether a tool can be connected here, and the member's connection to it. */
export type ToolStatus = { on: false } | { on: true; connection: Connection | null } | { on: true; failed: true };

/**
 * What the Integrations screen asks the server (./actions). Given to it by the page it's on, so the screen itself holds
 * no server code: the sample firm at /try shows it with none of this, and every tool there is still to come.
 */
export interface ToolConnections {
  status: (id: string) => Promise<ToolStatus>;
  /** The address of the tool's own consent screen, for the browser to go to. */
  connect: (id: string) => Promise<{ ok: true; url: string } | { ok: false }>;
  disconnect: (id: string) => Promise<{ ok: boolean }>;
}
