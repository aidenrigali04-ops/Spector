import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { IntegrationsEnv } from "@/lib/env";
import { PIPES_PROVIDERS, type ConnectableTool } from "./settings";
import type { Connection } from "./tools";

/**
 * WorkOS Pipes: it runs each tool's own consent screen and keeps the tool's keys, so Spector stores none. It is only
 * for connecting tools; nobody signs in to Spector through it.
 *
 * A connection belongs to one member in one firm. WorkOS wants a user with an email for each: it is given a made-up
 * one (`pipesIdentity`), so a member's name, email and firm are never sent there.
 */
export interface Member {
  userId: string;
  firmId: string;
}

export interface PipesDeps {
  fetch: typeof fetch;
  apiKey: string;
}

const API = "https://api.workos.com";
const TIMEOUT_MS = 10_000;

export class PipesError extends Error {
  override name = "PipesError";
  constructor(
    readonly step: string,
    readonly status: number,
  ) {
    super(`WorkOS answered ${status} (${step})`);
  }
}

export function pipesFromEnv(env: Record<string, string | undefined> = process.env): PipesDeps {
  return { fetch, apiKey: IntegrationsEnv.parse(env).WORKOS_API_KEY ?? "" };
}

/** Who a member is at WorkOS. The firm is part of it, so someone in two firms has a separate connection in each. */
export function pipesIdentity({ userId, firmId }: Member): { externalId: string; email: string } {
  const id = createHash("sha256").update(`${firmId}:${userId}`).digest("hex").slice(0, 40);
  return { externalId: `spector_${id}`, email: `${id}@example.com` };
}

const User = z.object({ id: z.string().min(1) });
const Account = z.object({ state: z.string(), account_display_name: z.string().nullish(), account_identifier: z.string().nullish() });
const Started = z.object({ url: z.url({ protocol: /^https$/ }), state: z.string().min(1), completion: z.literal("finish_required") });
const Finished = z.object({ connected_account: Account });
const Token = z.discriminatedUnion("active", [
  z.object({ active: z.literal(true), access_token: z.object({ access_token: z.string().min(1), missing_scopes: z.array(z.string()).nullish() }) }),
  z.object({ active: z.literal(false), error: z.string().nullish() }),
]);

async function call(deps: PipesDeps, step: string, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<unknown> {
  const res = await deps.fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${deps.apiKey}`, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new PipesError(step, res.status);
  return res.status === 204 ? null : await res.json();
}

const orNull = (err: unknown): null => {
  if (err instanceof PipesError && err.status === 404) return null;
  throw err;
};

async function findUser(deps: PipesDeps, member: Member): Promise<string | null> {
  const path = `/user_management/users/external_id/${pipesIdentity(member).externalId}`;
  const found = await call(deps, "find user", "GET", path).catch(orNull);
  return found === null ? null : User.parse(found).id;
}

async function ensureUser(deps: PipesDeps, member: Member): Promise<string> {
  const found = await findUser(deps, member);
  if (found) return found;
  const { externalId, email } = pipesIdentity(member);
  try {
    return User.parse(await call(deps, "make user", "POST", "/user_management/users", { email, external_id: externalId })).id;
  } catch (err) {
    // Two presses at once: the other one made it.
    const made = err instanceof PipesError ? await findUser(deps, member) : null;
    if (made) return made;
    throw err;
  }
}

const accountPath = (user: string, tool: ConnectableTool) => `/user_management/users/${encodeURIComponent(user)}/connected_accounts/${PIPES_PROVIDERS[tool]}`;

const connectionOf = (a: z.infer<typeof Account>): Connection => ({
  account: a.account_display_name || a.account_identifier || null,
  expired: a.state !== "connected",
});

/** The member's connection to a tool; null when there is none. */
export async function readConnection(deps: PipesDeps, member: Member, tool: ConnectableTool): Promise<Connection | null> {
  const user = await findUser(deps, member);
  if (!user) return null;
  const account = await call(deps, "read connection", "GET", accountPath(user, tool)).catch(orNull);
  return account === null ? null : connectionOf(Account.parse(account));
}

/**
 * Starts a connection: the address to send the member to, and the state their return must carry. WorkOS saves nothing
 * until `finishConnection` proves, with the verifier behind `challenge`, that the same browser came back. An answer
 * that doesn't promise to wait for that is refused.
 */
export async function startConnection(deps: PipesDeps, member: Member, tool: ConnectableTool, o: { challenge: string; returnTo: string }): Promise<{ url: string; state: string }> {
  const user_id = await ensureUser(deps, member);
  const { url, state } = Started.parse(
    await call(deps, "start", "POST", `/data-integrations/${PIPES_PROVIDERS[tool]}/authorize`, {
      user_id,
      return_to: o.returnTo,
      code_challenge: o.challenge,
      code_challenge_method: "S256",
    }),
  );
  return { url, state };
}

/** Saves the connection the member approved. Never tried twice: the code works once. */
export async function finishConnection(deps: PipesDeps, o: { code: string; verifier: string; state: string }): Promise<Connection> {
  const { connected_account } = Finished.parse(
    await call(deps, "finish", "POST", "/data-integrations/finish", { connect_code: o.code, code_verifier: o.verifier, state: o.state }),
  );
  return connectionOf(connected_account);
}

/** Ends the member's connection: WorkOS deletes the tool's keys. The tool may still list Spector until it's removed there. */
export async function endConnection(deps: PipesDeps, member: Member, tool: ConnectableTool): Promise<void> {
  const user = await findUser(deps, member);
  if (user) await call(deps, "disconnect", "DELETE", accountPath(user, tool)).catch(orNull);
}

/**
 * The tool's key for the member's connection, to read the tool with now. WorkOS keeps it and renews it; Spector asks
 * each time, and never stores it, logs it or sends it to the browser. Without one: why.
 */
export async function accessToken(deps: PipesDeps, member: Member, tool: ConnectableTool): Promise<{ token: string } | { token: null; why: "not_connected" | "expired" }> {
  const user_id = await findUser(deps, member);
  if (!user_id) return { token: null, why: "not_connected" };
  const found = await call(deps, "key", "POST", `/data-integrations/${PIPES_PROVIDERS[tool]}/token`, { user_id }).catch(orNull);
  if (found === null) return { token: null, why: "not_connected" };
  const answer = Token.parse(found);
  if (answer.active) return answer.access_token.missing_scopes?.length ? { token: null, why: "expired" } : { token: answer.access_token.access_token };
  return { token: null, why: answer.error === "not_installed" ? "not_connected" : "expired" };
}
