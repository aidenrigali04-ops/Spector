import "server-only";
import { flagOn } from "@/lib/env";

type Env = Record<string, string | undefined>;

/**
 * Durable events and resume (F track, slice 3). The recovery list and its Retry are off unless
 * `SPECTOR_WORKFLOW_EVENTS=true`: off, the routes and the page answer 404 before anything else is looked at.
 */
export function workflowEventsOn(env: Env): boolean {
  return flagOn(env.SPECTOR_WORKFLOW_EVENTS);
}

/** The recovery list is the firm's owners' and admins'. */
export function canRecover(role: string): boolean {
  return role === "owner" || role === "admin";
}

export const EVENTS_NOT_FOUND_COPY = "Not found.";
export const EVENTS_SIGN_IN_COPY = "Sign in to see this.";
export const EVENTS_RETRY_COPY = "This couldn't be done just now. Try again.";

const NO_STORE = { "cache-control": "no-store" };
export const eventsError = (status: number, message: string) => Response.json({ error: message }, { status, headers: NO_STORE });
export const eventsJson = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
