import { describe, expect, it } from "vitest";
import { LOCK_LEASE_MS, LOCK_POLL_MS, LOCK_RENEW_MS, leaseLive, renewDue } from "./locks";

/*
 * One editor at a time: a lease lasts 60 seconds after its last heartbeat; the editor renews every 20 seconds and
 * polls every 10. The database's literals (supabase/migrations/…_document_locks.sql) name this file.
 */
describe("the lease's timings", () => {
  it("are 60, 20 and 10 seconds, so two renewals can be missed before the lease lapses", () => {
    expect(LOCK_LEASE_MS).toBe(60_000);
    expect(LOCK_RENEW_MS).toBe(20_000);
    expect(LOCK_POLL_MS).toBe(10_000);
    expect(LOCK_LEASE_MS / LOCK_RENEW_MS).toBeGreaterThanOrEqual(3);
  });

  it("a lease is live until 60 seconds after its heartbeat, and not at 60", () => {
    const beat = new Date("2026-12-13T10:00:00Z");
    expect(leaseLive(beat, new Date("2026-12-13T10:00:59.999Z"))).toBe(true);
    expect(leaseLive(beat, new Date("2026-12-13T10:01:00Z"))).toBe(false);
    expect(leaseLive("2026-12-13T10:00:00Z", new Date("2026-12-13T10:00:30Z"))).toBe(true);
    expect(leaseLive("not a time", new Date("2026-12-13T10:00:30Z"))).toBe(false);
  });

  it("on a 10-second poll, a renewal is due every second tick: never later than waiting would allow", () => {
    expect(renewDue(0, 10_000)).toBe(false);
    // Timers fire a little late: the first tick still doesn't renew.
    expect(renewDue(0, 10_050)).toBe(false);
    expect(renewDue(0, 20_000)).toBe(true);
    // A tick a little early still renews rather than waiting 30 seconds.
    expect(renewDue(0, 19_950)).toBe(true);
    expect(renewDue(0, 9_000)).toBe(false);
    // A tab asleep for minutes renews at once.
    expect(renewDue(0, 300_000)).toBe(true);
  });
});
