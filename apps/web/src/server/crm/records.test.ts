import type { SpectorDb } from "@spector/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The routes behind the search of records: what they take, what they answer, and that a failure logs none of the words. */

vi.mock("server-only", () => ({}));
vi.mock("@/lib/member", () => ({ currentMember: async () => ({ userId: "u1" }) }));
let answer: () => unknown;
const query = vi.fn(async () => ({ rows: [{ found: answer() }] }));
const db = { asMember: (_: string, run: (q: unknown) => unknown) => run({ query }) } as unknown as SpectorDb;
vi.mock("@/lib/firm", () => ({ firmContext: async () => ({ db, member: { userId: "u1", firmId: "f1" } }) }));

const { POST: search } = await import("@/app/api/crm/records/search/route");
const { POST: find } = await import("@/app/api/crm/records/find/route");

const ID = "5eed0000-0000-4000-8000-0000000e0001";
const post = (route: (r: Request) => Promise<Response>, body: unknown) =>
  route(new Request("http://localhost/api", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const failing = (code?: string) => () => {
  throw Object.assign(new Error('syntax error near "lumbar"'), code ? { code } : {});
};

const logged = vi.spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => {
  answer = () => ({ total: 0, pages: 0, unread: { pages: 0, waiting: 0, failed: 0 }, records: [] });
});
afterEach(() => {
  query.mockClear();
  logged.mockClear();
});

describe("the routes behind the search of records", () => {
  it("answer the person who asked, and no shared cache", async () => {
    const res = await post(search, { q: "lumbar", matter: ID, skip: 20, limit: 4 });
    expect([res.status, res.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect(await res.json()).toMatchObject({ total: 0, records: [] });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("search_records"), ["f1", "lumbar", ID, 20, 4]);
    // The database counts whole characters, a browser counts the bone as two; places that touch are marked as one.
    answer = () => ({ pages: [4], revision: 2, text: { text: "\u{1F9B4} lumbar strain", places: [[9, 15], [2, 8], [2, 9]] }, unshown: null });
    expect(await (await post(find, { record: ID, q: "lumbar strain", page: 4 })).json()).toEqual({ pages: [4], revision: 2, spans: [{ start: 3, end: 16 }], unshown: [] });
    answer = () => ({ total: 1, pages: 1, unread: { pages: 0, waiting: 0, failed: 0 }, records: [{ id: ID, best: [{ page: 4, quality: "ok", unshown: false, around: [{ text: "a lumbar strain", places: [[2, 8]] }, { text: "lumbar", places: [[0, 6]] }] }] }] });
    expect((await (await post(search, { q: "lumbar" })).json()).records[0].best).toEqual([
      { page: 4, quality: "ok", unshown: false, words: [{ text: "a ", found: false }, { text: "lumbar", found: true }, { text: " strain", found: false }, { text: " … ", found: false }, { text: "lumbar", found: true }] },
    ]);
  });

  it.each([
    ["no words", search, {}],
    ["words that aren't text", search, { q: { a: 1 } }],
    ["a matter that isn't an address", search, { q: "a", matter: "all" }],
    ["more than a page of them", search, { q: "a", limit: 500 }],
    ["nothing at all", search, "not json"],
    ["a record that isn't an address", find, { record: "r1", q: "a", page: 1 }],
    ["no page", find, { record: ID, q: "a" }],
    ["page nought", find, { record: ID, q: "a", page: 0 }],
  ])("refuse %s, and ask the database nothing", async (_, route, body) => {
    const res = await post(route, body);
    expect([res.status, await res.json()]).toEqual([400, { error: "bad_request" }]);
    expect(query).not.toHaveBeenCalled();
  });

  it("say the same of a record that can't be opened as of one there isn't", async () => {
    answer = () => null;
    const res = await post(find, { record: ID, q: "lumbar", page: 1 });
    expect([res.status, await res.json()]).toEqual([404, { error: "not_found" }]);
  });

  it("tell a database that hasn't got the search yet, and one that stopped it, from one that failed, and log none of the words", async () => {
    for (const [code, status, error] of [["42883", 503, "not_yet"], ["57014", 504, "too_long"]] as const) {
      answer = failing(code);
      for (const res of [await post(search, { q: "lumbar" }), await post(find, { record: ID, q: "lumbar", page: 1 })]) expect([res.status, await res.json()]).toEqual([status, { error }]);
    }
    expect(logged).not.toHaveBeenCalled();
    answer = failing("53300");
    for (const res of [await post(search, { q: "lumbar" }), await post(find, { record: ID, q: "lumbar", page: 1 })]) expect([res.status, await res.json()]).toEqual([500, { error: "unavailable" }]);
    expect(logged).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("lumbar");
    expect(JSON.stringify(logged.mock.calls)).toContain("53300");
  });
});
