import { describe, expect, it, vi } from "vitest";
import { endConnection, finishConnection, pipesIdentity, readConnection, startConnection, type PipesDeps } from "./pipes";
import { connectableTool } from "./settings";

const dana = { userId: "11111111-1111-4111-8111-111111111111", firmId: "22222222-2222-4222-8222-222222222222" };
const account = { state: "connected", account_display_name: "Hale & Co", account_identifier: "123" };

/** WorkOS, as a list of "METHOD path" answers, each used in turn. */
function workos(answers: Record<string, [number, unknown?][]>) {
  const calls: { at: string; body: unknown; auth: string | null }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const at = `${init?.method} ${String(url).replace("https://api.workos.com", "")}`;
    calls.push({ at, body: init?.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init?.headers).get("authorization") });
    const [status, body] = answers[at]?.shift() ?? [500];
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), { status });
  });
  return { deps: { fetch: fetch as unknown as typeof globalThis.fetch, apiKey: "sk_test" } satisfies PipesDeps, calls };
}
const find = `GET /user_management/users/external_id/${pipesIdentity(dana).externalId}`;
const make = "POST /user_management/users";
const authorize = "POST /data-integrations/hubspot/authorize";
const theirs = "/user_management/users/user_1/connected_accounts/hubspot";
const start = { challenge: "c", returnTo: "https://spector.example/api/integrations/callback" };
const waits = { url: "https://api.workos.com/data-integrations/x/authorize-redirect", state: "s", completion: "finish_required" };

describe("which tools can be connected", () => {
  it("only a known one that is named, and only with a key", () => {
    const env = { WORKOS_API_KEY: "sk", SPECTOR_INTEGRATIONS: "gmail, hubspot" };
    expect(connectableTool("hubspot", env)).toBe("hubspot");
    expect(connectableTool("gmail", env)).toBeNull();
    expect(connectableTool("toString", { ...env, SPECTOR_INTEGRATIONS: "toString" })).toBeNull();
    expect(connectableTool("hubspot", { ...env, WORKOS_API_KEY: "" })).toBeNull();
    expect(connectableTool("hubspot", { WORKOS_API_KEY: "sk" })).toBeNull();
  });
});

describe("who a member is at WorkOS", () => {
  it("is neither their id, their firm nor their email, and differs in each firm", () => {
    const here = pipesIdentity(dana);
    expect(JSON.stringify(here)).not.toMatch(/1111|2222/);
    expect(here.email.split("@")[0]!.length).toBeLessThanOrEqual(64);
    expect(pipesIdentity(dana)).toEqual(here);
    expect(pipesIdentity({ ...dana, firmId: "33333333-3333-4333-8333-333333333333" }).externalId).not.toBe(here.externalId);
  });
});

describe("a connection", () => {
  it("reads as none for someone WorkOS hasn't met, without making them there", async () => {
    const { deps, calls } = workos({ [find]: [[404]] });
    expect(await readConnection(deps, dana, "hubspot")).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("reads the account, and whether the tool still accepts it", async () => {
    const { deps } = workos({
      [find]: [[200, { id: "user_1" }], [200, { id: "user_1" }], [200, { id: "user_1" }]],
      [`GET ${theirs}`]: [[200, account], [200, { ...account, state: "needs_reauthorization" }], [404]],
    });
    expect(await readConnection(deps, dana, "hubspot")).toEqual({ account: "Hale & Co", expired: false });
    expect(await readConnection(deps, dana, "hubspot")).toEqual({ account: "Hale & Co", expired: true });
    expect(await readConnection(deps, dana, "hubspot")).toBeNull();
  });

  it("starts for the member, held until this browser finishes it", async () => {
    const { deps, calls } = workos({ [find]: [[404]], [make]: [[201, { id: "user_1" }]], [authorize]: [[200, waits]] });
    expect(await startConnection(deps, dana, "hubspot", start)).toEqual({ url: waits.url, state: "s" });
    expect(calls[1]!.body).toEqual({ email: pipesIdentity(dana).email, external_id: pipesIdentity(dana).externalId });
    expect(calls[2]!.body).toEqual({ user_id: "user_1", return_to: start.returnTo, code_challenge: "c", code_challenge_method: "S256" });
    expect(calls.every((c) => c.auth === "Bearer sk_test")).toBe(true);
  });

  it("uses the one made by another press at the same moment", async () => {
    const { deps } = workos({ [find]: [[404], [200, { id: "user_1" }]], [make]: [[422]], [authorize]: [[200, waits]] });
    await expect(startConnection(deps, dana, "hubspot", start)).resolves.toMatchObject({ state: "s" });
  });

  it("is refused when WorkOS wouldn't wait to be finished", async () => {
    const { deps } = workos({ [find]: [[200, { id: "user_1" }]], [authorize]: [[200, { ...waits, completion: "automatic" }]] });
    await expect(startConnection(deps, dana, "hubspot", start)).rejects.toThrow();
  });

  it("finishes with the code and the verifier, once", async () => {
    const at = "POST /data-integrations/finish";
    const { deps, calls } = workos({ [at]: [[200, { connected_account: account }], [500]] });
    expect(await finishConnection(deps, { code: "k", verifier: "v", state: "s" })).toEqual({ account: "Hale & Co", expired: false });
    expect(calls[0]!.body).toEqual({ connect_code: "k", code_verifier: "v", state: "s" });
    await expect(finishConnection(deps, { code: "k", verifier: "v", state: "s" })).rejects.toThrow("500");
    expect(calls).toHaveLength(2);
  });

  it("ends, and ending one already gone is fine; any other answer isn't", async () => {
    const { deps, calls } = workos({ [find]: [[200, { id: "user_1" }], [200, { id: "user_1" }], [200, { id: "user_1" }], [404]], [`DELETE ${theirs}`]: [[204], [404], [500]] });
    await endConnection(deps, dana, "hubspot");
    await endConnection(deps, dana, "hubspot");
    await expect(endConnection(deps, dana, "hubspot")).rejects.toThrow("500");
    await endConnection(deps, dana, "hubspot");
    expect(calls.filter((c) => c.at.startsWith("DELETE"))).toHaveLength(3);
  });
});
