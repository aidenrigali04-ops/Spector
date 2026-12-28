import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { acquireLock, claimDeadFile } from "../src/lock";

/**
 * The start-up lock is one atomic step: several servers starting in the same instant (separate processes,
 * as in life) and exactly one gets in, with or without a stale lock left behind.
 */
const CHILD = fileURLToPath(new URL("./lock-race-child.mjs", import.meta.url));
const LOCK_MODULE = new URL("../src/lock.ts", import.meta.url).href;
const CONTENDERS = 8;
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/**
 * Every contender tries once at the same instant. The winner keeps the lock until all of them have reported: a
 * fixed hold let a contender that started late on a slow machine win after the first had let go.
 */
async function race(lockPath: string): Promise<string[]> {
  const startAt = String(Date.now() + 1500);
  const kids = Array.from({ length: CONTENDERS }, () => spawn(process.execPath, [CHILD, LOCK_MODULE, lockPath, startAt], { stdio: ["pipe", "pipe", "inherit"] }));
  const outs = await Promise.all(
    kids.map(
      (kid) =>
        new Promise<string>((resolve, reject) => {
          let out = "";
          kid.stdout.on("data", (chunk: Buffer) => {
            out += chunk.toString();
            resolve(out.trim());
          });
          kid.on("error", reject);
          kid.on("exit", () => resolve(out.trim()));
        }),
    ),
  );
  await Promise.all(
    kids.map(
      (kid) =>
        new Promise<void>((done) => {
          if (kid.exitCode !== null) return done();
          kid.on("exit", () => done());
          kid.stdin.end();
        }),
    ),
  );
  return outs.sort();
}

function lockPathInTemp(): string {
  const root = mkdtempSync(join(tmpdir(), "spector-lock-"));
  dirs.push(root);
  return join(root, "db.lock");
}

describe("acquireLock across processes", () => {
  it("exactly one of several simultaneous starts wins", async () => {
    const outs = await race(lockPathInTemp());
    expect(outs).toEqual(["won", ...Array(CONTENDERS - 1).fill("refused")].sort());
  }, 30_000);

  it("exactly one wins when they all find a stale lock", async () => {
    const lockPath = lockPathInTemp();
    writeFileSync(lockPath, "2147483646");
    const outs = await race(lockPath);
    expect(outs).toEqual(["won", ...Array(CONTENDERS - 1).fill("refused")].sort());
  }, 30_000);
});

describe("acquireLock over a lock left behind", () => {
  it("takes over a dead holder's lock, and one with no pid in it", () => {
    for (const left of ["2147483646", "not a pid"]) {
      const lockPath = lockPathInTemp();
      writeFileSync(lockPath, left);
      const release = acquireLock(lockPath);
      expect(readFileSync(lockPath, "utf8")).toBe(String(process.pid));
      expect(() => acquireLock(lockPath)).toThrow(/Another Spector server/);
      release();
      expect(existsSync(lockPath)).toBe(false);
    }
  });
});

describe("claimDeadFile", () => {
  it("only one of two claims on the same dead takeover succeeds", () => {
    const path = `${lockPathInTemp()}.takeover`;
    writeFileSync(path, "2147483646");
    expect(claimDeadFile(path, 2147483646)).toBe(true);
    expect(claimDeadFile(path, 2147483646)).toBe(false);
    expect(existsSync(path)).toBe(false);
  });

  it("a fresh takeover that replaced the dead one is put back, not removed", () => {
    const path = `${lockPathInTemp()}.takeover`;
    writeFileSync(path, String(process.pid));
    expect(claimDeadFile(path, 2147483646)).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(String(process.pid));
    expect(readdirSync(dirname(path))).toEqual([basename(path)]);
  });
});
