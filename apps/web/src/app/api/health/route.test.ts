import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiskReport } from "@/server/disk-state";

const GB = 1_000_000_000;
const state = vi.hoisted(() => ({
  env: { SPECTOR_ENV: "production" } as Record<string, unknown>,
  disk: { state: "ok", usedBytes: 1, limitBytes: 8 } as DiskReport,
  diskArgs: [] as unknown[][],
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@spector/brain", () => ({ AUDITOR_ENV_KEYS: [] }));
vi.mock("@/deploy/migrations", () => ({ builtMigrations: () => [] }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => null }));
vi.mock("@/lib/env", () => ({ missingProductionEnv: () => [], serverEnv: () => state.env }));
vi.mock("@/lib/shared-stores", () => ({ sourceCacheQueryable: () => "the database" }));
vi.mock("@/server/schema-state", () => ({ schemaReport: async () => ({ state: "current", pending: [] }) }));
vi.mock("@/server/disk-state", () => ({
  diskReport: async (...args: unknown[]) => {
    state.diskArgs.push(args);
    return state.disk;
  },
}));

import { GET } from "./route";

describe("/api/health and the database's disk", () => {
  beforeEach(() => {
    state.env = { SPECTOR_ENV: "production" };
    state.diskArgs = [];
  });

  it("is ok with room on the disk, and reads it from the server's database with the configured size", async () => {
    state.env = { SPECTOR_ENV: "production", SPECTOR_DB_DISK_GB: 16 };
    state.disk = { state: "ok", usedBytes: 3.6 * GB, limitBytes: 16 * GB };
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", schema: "current", disk: "ok" });
    expect(state.diskArgs).toEqual([["the database", 16]]);
  });

  it("is degraded (503) when the disk is high, and says so without any byte count", async () => {
    state.disk = { state: "high", usedBytes: 7 * GB, limitBytes: 8 * GB };
    const res = await GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: "degraded", schema: "current", disk: "high" });
    expect(text).not.toMatch(/\d{4,}/);
  });

  it("an unknown disk does not degrade it", async () => {
    state.disk = { state: "unknown", usedBytes: null, limitBytes: 8 * GB };
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", schema: "current", disk: "unknown" });
  });

  it("outside production the answer also carries the sizes", async () => {
    state.env = { SPECTOR_ENV: "development" };
    state.disk = { state: "high", usedBytes: 7 * GB, limitBytes: 8 * GB };
    const body = (await (await GET()).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ status: "degraded", disk: "high", diskUsedBytes: 7 * GB, diskLimitBytes: 8 * GB });
  });
});
