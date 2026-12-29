import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Every route under /api/crm answers a visitor with a 401 JSON body (C1), never a redirect to the sign-in page's
 * HTML, and reads nothing first. A signed-in member goes on to the read.
 */

let member: { userId: string } | null = null;
vi.mock("@/lib/member", () => ({ currentMember: async () => member }));
const reads: string[] = [];
const read = (name: string, value: unknown = null) => async () => {
  reads.push(name);
  return value;
};
vi.mock("@/server/crm/conflicts", () => ({ searchConflicts: read("conflicts", []) }));
vi.mock("@/server/crm/members", () => ({ firmMembers: read("members", []) }));
vi.mock("@/server/crm/timeline", () => ({
  UUID: /^[0-9a-f-]{36}$/i,
  TIMELINE_KINDS: [],
  recordExists: read("recordExists", false),
  getTimeline: read("timeline"),
}));
vi.mock("@/server/sql", () => ({ asViewer: read("asViewer"), rows: read("rows", []) }));
vi.mock("@/server/crm/people", () => ({ getPersonSummary: read("person") }));
vi.mock("@/server/crm/clients", () => ({ pickableClients: read("clients", []) }));
vi.mock("@/server/crm/client-record", () => ({ getClientSummary: read("client") }));
vi.mock("@/server/crm/export", () => ({
  EXPORT_LIMIT: 10_000,
  csvText: read("csvText", ""),
  exportFileName: read("exportFileName", "x"),
  exportRecords: read("export", []),
}));
vi.mock("@/server/crm/matters", () => ({ getMatterSummary: read("matter"), findMatters: read("matters", []) }));
vi.mock("@/server/crm/records", () => ({ findRecords: read("records", {}), findOnPages: read("pages", {}) }));

const ID = "5eed0000-0000-4000-8000-0000000c0001";
const ctx = { params: Promise.resolve({ id: ID }) } as never;
const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (url: string) => new Request(`http://localhost${url}`);

const calls: [string, () => Promise<Response>][] = [
  ["conflicts", async () => (await import("@/app/api/crm/conflicts/route")).POST(post("/api/crm/conflicts", { q: "bell" }))],
  ["history", async () => (await import("@/app/api/crm/history/route")).GET(get(`/api/crm/history?object=client&id=${ID}&property=name`))],
  ["timeline", async () => (await import("@/app/api/crm/timeline/route")).GET(get(`/api/crm/timeline?object=client&id=${ID}`))],
  ["people/[id]", async () => (await import("@/app/api/crm/people/[id]/route")).GET(get(`/api/crm/people/${ID}`), ctx)],
  ["clients/search", async () => (await import("@/app/api/crm/clients/search/route")).POST(post("/api/crm/clients/search", { q: "bell" }))],
  ["clients/[id]", async () => (await import("@/app/api/crm/clients/[id]/route")).GET(get(`/api/crm/clients/${ID}`), ctx)],
  ["matters/search", async () => (await import("@/app/api/crm/matters/search/route")).POST(post("/api/crm/matters/search", { q: "bell" }))],
  ["records/search", async () => (await import("@/app/api/crm/records/search/route")).POST(post("/api/crm/records/search", { q: "lumbar" }))],
  ["records/find", async () => (await import("@/app/api/crm/records/find/route")).POST(post("/api/crm/records/find", { record: ID, q: "lumbar", page: 1 }))],
  ["export", async () => (await import("@/app/api/crm/export/route")).POST(post("/api/crm/export", { object: "client", params: "", format: "csv" }))],
  ["matters/[id]", async () => (await import("@/app/api/crm/matters/[id]/route")).GET(get(`/api/crm/matters/${ID}`), ctx)],
];

afterEach(() => {
  member = null;
  reads.length = 0;
});

describe("/api/crm/* for a visitor", () => {
  it.each(calls)("%s answers 401 JSON and reads nothing", async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "sign_in" });
    expect(reads).toEqual([]);
  });

  it("a signed-in member's search goes on to the read", async () => {
    member = { userId: "u1" };
    const res = await calls.find(([n]) => n === "matters/search")![1]();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ matters: [] });
    expect(reads).toEqual(["matters"]);
  });
});
