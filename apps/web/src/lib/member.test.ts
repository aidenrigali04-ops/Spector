import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { foundationOn, localSignInAllowed, memberFromToken } from "./member";
import { signSession } from "./session";

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const SECRET = "s".repeat(40);
let dir: string;
let db: SpectorDb;
const sql = (text: string, params: unknown[]) => db.asServer((q) => q.query(text, params));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-member-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

afterAll(async () => {
  await db.close();
  rmSync(dir, { recursive: true, force: true });
});

const token = (uid: string) => signSession({ uid, fid: SEED.firmId, iat: 100, exp: 100 + 43200 }, SECRET);

describe("memberFromToken", () => {
  it("is the signed-in member for a valid cookie", async () => {
    const m = await memberFromToken(db, token(SEED.people.priya), SECRET, 200);
    expect(m).toMatchObject({ name: "Priya Natarajan", role: "paralegal", firmName: "Marrow & Lisle LLP" });
  });

  it("is null for no cookie or a bad one", async () => {
    expect(await memberFromToken(db, undefined, SECRET, 200)).toBeNull();
    expect(await memberFromToken(db, token(SEED.people.priya), "x".repeat(40), 200)).toBeNull();
  });

  it("is null for a valid cookie whose person was removed from the firm", async () => {
    const gone = "00000000-0000-4000-8000-0000000000cc";
    await sql("insert into auth.users (id, email) values ($1, 'gone@example.com')", [gone]);
    await sql("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [SEED.firmId, gone]);
    const t = token(gone);
    expect(await memberFromToken(db, t, SECRET, 200)).not.toBeNull();
    await sql("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, gone]);
    expect(await memberFromToken(db, t, SECRET, 200)).toBeNull();
  });
});

describe("localSignInAllowed", () => {
  const dev = { NODE_ENV: "development" };

  it("allows this computer in development", () => {
    expect(localSignInAllowed(dev, "localhost:3000")).toBe(true);
    expect(localSignInAllowed(dev, "127.0.0.1:3000")).toBe(true);
    expect(localSignInAllowed(dev, "[::1]:3000")).toBe(true);
    expect(localSignInAllowed(dev, "localhost")).toBe(true);
  });

  it("refuses any other host", () => {
    expect(localSignInAllowed(dev, "spector.example.com")).toBe(false);
    expect(localSignInAllowed(dev, "localhost.example.com")).toBe(false);
    expect(localSignInAllowed(dev, "192.168.1.20:3000")).toBe(false);
    expect(localSignInAllowed(dev, null)).toBe(false);
  });

  it("refuses Vercel and production, even on localhost", () => {
    expect(localSignInAllowed({ VERCEL: "1" }, "localhost")).toBe(false);
    expect(localSignInAllowed({ NODE_ENV: "production", SPECTOR_ENV: "production" }, "localhost:3000")).toBe(false);
    // `next start` anywhere: the Host header alone is never trusted.
    expect(localSignInAllowed({ NODE_ENV: "production" }, "localhost:3000")).toBe(false);
    expect(foundationOn({ NODE_ENV: "production" })).toBe(false);
    expect(foundationOn({ NODE_ENV: "development" })).toBe(true);
  });
});
