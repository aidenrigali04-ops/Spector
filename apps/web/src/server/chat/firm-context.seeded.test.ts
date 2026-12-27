import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The firm's records read for a chat, against a local Postgres on disk with the seeded firm, as Dana. */

vi.mock("server-only", () => ({}));
const { firmContext } = await import("./firm-context");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
let db: SpectorDb;
let dir: string;
const dana = { userId: SEED.people.dana, firmId: SEED.firmId } as Parameters<typeof firmContext>[1];
const counts = () =>
  db.asServer((x) => x.query<{ n: string }>("select (select count(*) from public.events) + (select count(*) from public.tasks) + (select count(*) from public.matters) + (select count(*) from public.clients) as n")).then((r) => r.rows[0]!.n);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-firm-context-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the firm's records a chat is given", () => {
  it("reads the client chosen in the box, names each line for it, and changes nothing", async () => {
    const before = await counts();
    const lines = await firmContext(db, dana, { matterId: null, chips: [{ kind: "client", id: SEED.clients.bellhaven }], question: "What is open?", timezone: "America/New_York" });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.name.startsWith("Client Bellhaven"))).toBe(true);
    expect(await counts()).toBe(before);
  });

  it("finds a client written out in the question alone", async () => {
    const lines = await firmContext(db, dana, { matterId: null, chips: [], question: "what is coming up for Bellhaven Marine?", timezone: null });
    expect(lines.some((l) => l.name.startsWith("Client Bellhaven") || l.name.startsWith("Matter"))).toBe(true);
  });

  it("gives nothing when the question names nothing of the firm's, or the client is not this firm's", async () => {
    expect(await firmContext(db, dana, { matterId: null, chips: [], question: "What is the statute of limitations for fraud in Ohio?", timezone: null })).toEqual([]);
    expect(await firmContext(db, dana, { matterId: null, chips: [{ kind: "client", id: "00000000-0000-4000-8000-00000000dead" }], question: "hi", timezone: null })).toEqual([]);
  });
});
