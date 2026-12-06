import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readSession, sessionSecret, signSession, type SessionClaims } from "./session";

const SECRET = "a".repeat(40);
const claims: SessionClaims = { uid: "5eed0000-0000-4000-8000-0000000097a1", fid: "5eed0000-0000-4000-8000-00000000f177", iat: 1000, exp: 1000 + 43200 };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("session cookie", () => {
  it("reads back what it signed", () => {
    expect(readSession(signSession(claims, SECRET), SECRET, 2000)).toEqual(claims);
  });

  it("refuses an edited payload", () => {
    const token = signSession(claims, SECRET);
    const [payload, sig] = token.split(".");
    const json = Buffer.from(payload!, "base64url").toString("utf8").replace("97a1", "da7a");
    const forged = `${Buffer.from(json).toString("base64url")}.${sig}`;
    expect(readSession(forged, SECRET, 2000)).toBeNull();
    // One changed byte anywhere in the payload.
    const flipped = (payload!.startsWith("e") ? "f" : "e") + payload!.slice(1);
    expect(readSession(`${flipped}.${sig}`, SECRET, 2000)).toBeNull();
  });

  it("refuses a cookie signed with another secret", () => {
    expect(readSession(signSession(claims, "b".repeat(40)), SECRET, 2000)).toBeNull();
  });

  it("refuses an expired cookie", () => {
    const token = signSession(claims, SECRET);
    expect(readSession(token, SECRET, claims.exp)).toBeNull();
    expect(readSession(token, SECRET, claims.exp + 1)).toBeNull();
  });

  it("refuses junk", () => {
    expect(readSession(undefined, SECRET, 2000)).toBeNull();
    expect(readSession("", SECRET, 2000)).toBeNull();
    expect(readSession("not-a-token", SECRET, 2000)).toBeNull();
    expect(readSession("a.b.c", SECRET, 2000)).toBeNull();
    const notJson = Buffer.from("{nope").toString("base64url");
    expect(readSession(`${notJson}.x`, SECRET, 2000)).toBeNull();
  });
});

describe("sessionSecret", () => {
  it("uses SPECTOR_SESSION_SECRET when it is long enough", () => {
    const dir = mkdtempSync(join(tmpdir(), "spector-secret-"));
    dirs.push(dir);
    expect(sessionSecret({ SPECTOR_SESSION_SECRET: SECRET }, dir)).toBe(SECRET);
  });

  it("otherwise writes a random secret once, private to this user, and reads it again", () => {
    const dir = mkdtempSync(join(tmpdir(), "spector-secret-"));
    dirs.push(dir);
    const first = sessionSecret({ SPECTOR_SESSION_SECRET: "too-short" }, dir);
    expect(first.length).toBeGreaterThanOrEqual(32);
    expect(statSync(join(dir, "session-secret")).mode & 0o777).toBe(0o600);
    expect(sessionSecret({}, dir)).toBe(first);
  });
});
