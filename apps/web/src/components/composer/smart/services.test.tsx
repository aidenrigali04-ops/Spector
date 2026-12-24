// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberProvider, type MemberSummary } from "@/components/shell/member";
import type { ComposerNames } from "@/lib/smart/load";
import type { ConflictHit } from "@/server/crm/conflicts";
import { searchPieces, useSmartServices, type SmartServices } from "./services";

/*
 * What the member's box asks the firm. The names are read once and kept for the next box, and are never another
 * person's; a conflict check looks up every name it was given, or says it didn't run.
 */

const push = vi.hoisted(() => vi.fn());
const findTime = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ findTime }));

const NAMES: ComposerNames = { entries: [{ kind: "client", id: "k1", name: "Bellhaven Marine Supply Inc.", detail: null }], more: false, ordinary: [], timeZone: "America/New_York", connected: [], invoices: true };
const hit = (id: string, name: string) => ({ kind: "client", id, name, matter: null }) as unknown as ConflictHit;

let root: Root | undefined;
let given: SmartServices | undefined;
let asked: { url: string; init: RequestInit | undefined }[];
/** What the server answers: null is a server that failed. */
let answer: (url: string, body: unknown) => unknown;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  asked = [];
  answer = () => NAMES;
  push.mockReset();
  findTime.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({ url, init });
      const said = answer(url, init?.body ? JSON.parse(String(init.body)) : null);
      return said === null ? new Response(null, { status: 500 }) : Response.json(said);
    }),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Box({ on }: { on: boolean }) {
  // eslint-disable-next-line react-hooks/globals -- the test reads what the box was given
  given = useSmartServices(on);
  return null;
}
/** A page of this member's, with the box on it. Each test has its own: the names are kept while the page is open. */
async function open(member: Partial<MemberSummary> | null, on = true) {
  act(() => root?.unmount());
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root!.render(
      <MemberProvider member={member && { name: "Dana Okafor", role: "owner", firmName: "Marrow & Lisle LLP", ...member }}>
        <Box on={on} />
      </MemberProvider>,
    ),
  );
  return given!;
}

describe("the names", () => {
  it("are read once, kept for the next box, and read again once they've aged", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = await open({ name: "Kept" });
    expect(first).toMatchObject({ names: NAMES, settled: true });
    // The next chat's box has them from the start, and asks for nothing.
    expect((await open({ name: "Kept" })).names).toEqual(NAMES);
    expect(asked.map((a) => a.url)).toEqual(["/api/composer/names"]);
    vi.setSystemTime(Date.now() + 60_000);
    answer = () => ({ ...NAMES, more: true });
    expect((await open({ name: "Kept" })).names?.more).toBe(true);
    expect(asked).toHaveLength(2);
  });

  it("are never another person's, or another firm's, in the same tab", async () => {
    await open({ name: "One" });
    answer = () => null;
    for (const next of [{ name: "Two" }, { name: "One", firmName: "Another firm" }, { name: "One", role: "staff" as const }]) expect(await open(next)).toMatchObject({ names: null, settled: true });
  });

  it("that can't be read leave a box that knows none, and says so", async () => {
    for (const said of [null, { error: "nope" }]) {
      answer = () => said;
      expect(await open({ name: `Unread ${JSON.stringify(said)}` })).toMatchObject({ names: null, settled: true });
    }
  });

  it("aren't asked for by a visitor, or where the box has none", async () => {
    expect(await open(null)).toBeUndefined();
    expect(await open({ name: "Off" }, false)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe("a conflict check", () => {
  const LONG = Array.from({ length: 30 }, (_, i) => `Harbor Street Holdings ${i}`).join(", ");

  it("reads a name whole, and a long list in pieces cut between words, with nothing left out", () => {
    expect(searchPieces("  Coastline Freight ")).toEqual(["Coastline Freight"]);
    expect(searchPieces(" ")).toEqual([]);
    const pieces = searchPieces(LONG);
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.every((p) => p.length <= 200 && p === p.trim())).toBe(true);
    expect(pieces.join(" ")).toBe(LONG);
    // One word nobody could cut.
    expect(searchPieces("x".repeat(450)).map((p) => p.length)).toEqual([200, 200, 50]);
  });

  it("keeps the name out of the address, and gives what was found", async () => {
    const box = await open({ name: "Checks" });
    answer = () => ({ hits: [hit("k1", "Coastline Freight LLC")] });
    expect(await box.conflicts("Coastline Freight")).toEqual([hit("k1", "Coastline Freight LLC")]);
    const { url, init } = asked.at(-1)!;
    expect(url).toBe("/api/crm/conflicts");
    expect([init?.method, init?.body]).toEqual(["POST", JSON.stringify({ q: "Coastline Freight" })]);
  });

  it("of a long list looks up all of it, and says a match once", async () => {
    const box = await open({ name: "Checks" });
    const read: string[] = [];
    answer = (_url, body) => {
      const { q } = body as { q: string };
      read.push(q);
      return { hits: [hit("k1", "Harbor Street Holdings LLC"), ...(q.includes("Holdings 29") ? [hit("k2", "Holdings 29 LP")] : [])] };
    };
    expect((await box.conflicts(LONG))?.map((h) => h.id)).toEqual(["k1", "k2"]);
    expect(read.join(" ")).toBe(LONG);
  });

  it("didn't run when any of it couldn't be looked up", async () => {
    const box = await open({ name: "Checks" });
    let n = 0;
    answer = () => (n++ === 1 ? null : { hits: [] });
    expect(await box.conflicts(LONG)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await box.conflicts("Coastline Freight")).toBeNull();
  });
});

describe("the rest", () => {
  it("a day that can't be read is none, and a page opens in the app", async () => {
    const box = await open({ name: "Rest" });
    findTime.mockResolvedValueOnce({ ok: true, people: [{ id: "sam" }] }).mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("offline"));
    expect(await box.day("2026-12-24", ["sam"])).toEqual([{ id: "sam" }]);
    expect(findTime).toHaveBeenCalledWith("2026-12-24", ["sam"]);
    expect(await box.day("2026-12-24", ["sam"])).toBeNull();
    expect(await box.day("2026-12-24", ["sam"])).toBeNull();
    box.open("/invoices/new");
    expect(push).toHaveBeenCalledWith("/invoices/new");
  });
});
