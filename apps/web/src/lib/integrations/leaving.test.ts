import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { endAllConnections } from "./leaving";
import { pipesIdentity } from "./pipes";

const olu = { userId: "7f0c0000-0000-4000-8000-000000000001", firmId: "7f0c0000-0000-4000-8000-0000000000aa" };
const calls: string[] = [];
let answers: Record<string, (() => Response)[]>;
const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });
const status = (code: number) => () => new Response(null, { status: code });

beforeEach(() => {
  calls.length = 0;
  answers = { GET: [ok({ id: "user_1" })], DELETE: [status(204)] };
  vi.stubEnv("WORKOS_API_KEY", "sk_test");
  // Turned off since they connected it.
  vi.stubEnv("SPECTOR_INTEGRATIONS", "");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url.replace("https://api.workos.com/user_management/users/", "")}`);
    const left = answers[init.method!]!;
    return (left.length > 1 ? left.shift()! : left[0]!)();
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const find = `GET external_id/${pipesIdentity(olu).externalId}`;
const end = "DELETE user_1/connected_accounts/hubspot";

it("ends each tool a member who left had connected, on or off", async () => {
  await endAllConnections(olu);
  expect(calls).toEqual([find, end]);
});

it("has nothing to end for someone who never connected one, or where nothing connects", async () => {
  answers.GET = [status(404)];
  await endAllConnections(olu);
  expect(calls).toEqual([find]);
  vi.stubEnv("WORKOS_API_KEY", "");
  await endAllConnections(olu);
  expect(calls).toEqual([find]);
});

it("tries twice, then says so in the log without saying whose it was", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  answers.DELETE = [status(503), status(204)];
  await endAllConnections(olu);
  expect(calls).toEqual([find, end, find, end]);
  expect(log).not.toHaveBeenCalled();
  answers.DELETE = [status(503)];
  await endAllConnections(olu);
  expect(log.mock.calls).toEqual([["[spector] Could not end a former member's hubspot connection", "WorkOS answered 503 (disconnect)"]]);
});
