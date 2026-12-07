import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { claimDeadFile } from "../src/lock";

/**
 * The start-up lock is one atomic step: several servers starting in the same instant (separate processes,
 * as in life) and exactly one gets in, with or without a stale lock left behind.
 */
const run = promisify(execFile);
const CHILD = fileURLToPath(new URL("./lock-race-child.mjs", import.meta.url));
const LOCK_MODULE = new URL("../src/lock.ts", import.meta.url).href;
const CONTENDERS = 8;
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function race(lockPath: string): Promise<string[]> {
  const startAt = String(Date.now() + 1500);
  const outs = await Promise.all(
    Array.from({ length: CONTENDERS }, () => run(process.execPath, [CHILD, LOCK_MODULE, lockPath, startAt])),
  );
  return outs.map((o) => o.stdout.trim()).sort();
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
