import "server-only";
import { READER_NAMES, type ReaderName } from "@spector/core";
import { flagOn } from "@/lib/env";

type Env = Record<string, string | undefined>;

/**
 * Scoped readers (F track, slice 1) are off unless `SPECTOR_WORKFLOW_READERS=true`. Off, their routes answer 404
 * before anything else is looked at, as an address that does not exist would.
 */
export function workflowReadersOn(env: Env): boolean {
  return flagOn(env.SPECTOR_WORKFLOW_READERS);
}

/**
 * Readers switched off one by one: `SPECTOR_WORKFLOW_READERS_OFF=calendar,docs`. A read still answers, and names
 * each of these as a gap, so nothing reads their silence as "there is none". Names that are not readers are ignored.
 */
export function workflowReadersOff(env: Env): ReaderName[] {
  const asked = (env.SPECTOR_WORKFLOW_READERS_OFF ?? "").split(",").map((s) => s.trim().toLowerCase());
  return READER_NAMES.filter((r) => asked.includes(r));
}

export const READ_NOT_FOUND_COPY = "Not found.";
export const READ_SIGN_IN_COPY = "Sign in to read this.";
export const READ_BAD_REQUEST_COPY = "The request couldn't be read.";
export const READ_UNAVAILABLE_COPY = "This couldn't be read just now. Please try again.";

export const readError = (status: number, message: string) => Response.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
export const readJson = (body: unknown) => Response.json(body, { headers: { "cache-control": "no-store" } });
