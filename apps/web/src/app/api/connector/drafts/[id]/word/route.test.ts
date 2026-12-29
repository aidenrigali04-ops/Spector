import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  on: true,
  cookie: undefined as string | undefined,
  member: null as { userId: string; firmId: string } | null,
  seen: [] as string[][],
  draft: null as unknown,
  checked: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (state.cookie ? { value: state.cookie } : undefined) }) }));
vi.mock("@/lib/member", () => ({ currentMember: async () => state.member }));
vi.mock("@/lib/connector/settings", () => ({ connectorOn: () => state.on, requestOrigin: () => "https://spector.test" }));
vi.mock("@/lib/connector/setup", () => ({ CONNECTOR_COOKIE: "spector_connector" }));
vi.mock("@/lib/connector/links", () => ({ linkDepsFromEnv: () => ({}), peekLink: async (_d: unknown, token: string) => (token === "live" ? { ok: true, link: { id: "demo-link", kind: "demo" } } : token === "member-secret" ? { ok: true, link: { id: "m-link-1", kind: "member" } } : { ok: false, why: "ended" }) }));
vi.mock("@/lib/connector/member-links", () => ({ memberLinkDepsFromEnv: () => ({}), memberLinks: async () => [{ id: "m-link-1" }, { id: "m-link-2" }] }));
vi.mock("@/lib/connector/runs", () => ({ runsDepsFromEnv: () => ({}) }));
vi.mock("@/lib/connector/matter-sources", () => ({ matterContextDepsFromEnv: () => ({}) }));
vi.mock("@/lib/connector/draft", () => ({ draftDepsFromEnv: () => ({}) }));
vi.mock("@/server/docs/export", () => ({ EXPORT_TYPES: { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" } }));
vi.mock("@/lib/connector/checked-word", () => ({
  checkedWordDepsFromEnv: () => ({}),
  checkedWordForBrowser: async () => state.checked,
  checkedWordFile: async () => ({ bytes: new Uint8Array([9]), fileName: "Checked draft.docx" }),
}));
vi.mock("@/lib/connector/draft-word", () => ({
  draftForBrowser: async (_d: unknown, linkIds: string[]) => {
    state.seen.push(linkIds);
    if (state.draft === "throw") throw new Error("PRIVILEGED-DRAFT-TEXT");
    return state.draft;
  },
  draftWordFile: async () => ({ bytes: new Uint8Array([80, 75, 3, 4]), fileName: "Demand letter.docx" }),
}));

const { GET } = await import("./route");
const ask = () => GET(new Request("https://spector.test/api/connector/drafts/wrun_d1/word"), { params: Promise.resolve({ id: "wrun_d1" }) });

beforeEach(() => Object.assign(state, { on: true, cookie: undefined, member: null, seen: [], draft: { state: "done" }, checked: null }));

describe("GET a draft's Word file", () => {
  it("is not found with the connector off, or for a browser with no link and nobody signed in", async () => {
    expect((await ask()).status).toBe(404);
    expect(state.seen).toEqual([]);
    Object.assign(state, { on: false, cookie: "live" });
    expect((await ask()).status).toBe(404);
    expect(state.seen).toEqual([]);
  });

  it("reads the draft for the cookie's live link and the signed-in member's links, and answers the file privately", async () => {
    Object.assign(state, { cookie: "live", member: { userId: "u1", firmId: "f1" } });
    const res = await ask();
    expect(state.seen).toEqual([["demo-link", "m-link-1", "m-link-2"]]);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("wordprocessingml");
    expect(res.headers.get("Content-Disposition")).toContain("Demand letter.docx");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4]));
  });

  it("does not count an ended link's cookie, and is not found when none of the links started the draft", async () => {
    Object.assign(state, { cookie: "old" });
    expect((await ask()).status).toBe(404);
    expect(state.seen).toEqual([]);
    Object.assign(state, { cookie: "live", draft: null });
    expect((await ask()).status).toBe(404);
  });

  it("does not take a member link's secret in the cookie: a member's drafts open through their sign-in only", async () => {
    Object.assign(state, { cookie: "member-secret" });
    expect((await ask()).status).toBe(404);
    expect(state.seen).toEqual([]);
    Object.assign(state, { member: { userId: "u1", firmId: "f1" } });
    expect((await ask()).status).toBe(200);
    expect(state.seen).toEqual([["m-link-1", "m-link-2"]]);
  });

  it("answers a checked document's file when the id is not a draft's", async () => {
    Object.assign(state, { cookie: "live", draft: null, checked: { kind: "checked-word" } });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("Checked draft.docx");
  });

  it("answers a failure without the error's text", async () => {
    Object.assign(state, { cookie: "live", draft: "throw" });
    const res = await ask();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("PRIVILEGED");
  });
});
