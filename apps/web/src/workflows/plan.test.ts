import type { CheckResult } from "@spector/core";
import { describe, expect, it } from "vitest";
import { carriedStore, chunk, mergeCarried, planLookupRetry, planTreatmentRetry, type CarriedTreatment } from "./plan";

const result = (outcome: CheckResult["outcome"]): CheckResult => ({
  kind: "treatment",
  outcome,
  performedBy: "treatment_graph",
  reason: "r",
});

describe("chunk", () => {
  it("splits work into batches of four", () => {
    expect(chunk([1, 2, 3, 4, 5, 6, 7, 8, 9], 4)).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9]]);
    expect(chunk([], 4)).toEqual([]);
  });
});

describe("R33: treatment results carried between steps", () => {
  it("a carried result is answered from the store, so the case isn't searched again", async () => {
    const carried: CarriedTreatment = { "cap:1|347us483": { result: result("pass") } };
    const { store } = carriedStore(carried);
    expect(await store.get("cap:1|347us483")).toEqual({ result: result("pass") });
    expect(await store.get("cap:2|1f3d1")).toBeUndefined();
  });

  it("returns only what this step settled, never a rate-limited outcome", async () => {
    const { store, settled } = carriedStore({ old: { result: result("pass") } });
    await store.set("new", { result: result("fail") });
    await store.set("limited", { result: result("uncertain"), retryAt: "2026-12-06T10:01:00Z" });
    expect(settled()).toEqual({ new: { result: result("fail") } });
    expect(await store.get("limited")).toBeUndefined();
    expect(await store.get("new")).toEqual({ result: result("fail") });
  });

  it("never reads a rate-limited outcome in from the carry", async () => {
    const { store } = carriedStore({ limited: { result: result("uncertain"), retryAt: "2026-12-06T10:01:00Z" } });
    expect(await store.get("limited")).toBeUndefined();
  });

  it("merges each step's settled results into the carry, dropping rate-limited ones", () => {
    const merged = mergeCarried(
      { a: { result: result("pass") } },
      { b: { result: result("fail") }, c: { result: result("uncertain"), retryAt: "2026-12-06T10:01:00Z" } },
    );
    expect(merged).toEqual({ a: { result: result("pass") }, b: { result: result("fail") } });
  });

  it("the carry survives a JSON round trip (it crosses workflow steps)", async () => {
    const { store, settled } = carriedStore({});
    await store.set("k", { result: result("pass") });
    const crossed = JSON.parse(JSON.stringify(mergeCarried({}, settled()))) as CarriedTreatment;
    expect(await carriedStore(crossed).store.get("k")).toEqual({ result: result("pass") });
  });
});

describe("planTreatmentRetry", () => {
  const T0 = Date.parse("2026-12-06T10:00:00Z");
  const at = (s: number) => new Date(T0 + s * 1000).toISOString();
  const pending = (...secs: number[]) => secs.map((s, i) => ({ id: `c${i}`, retryAt: at(s) }));

  it("sleeps until the earliest retryAt and retries only what is due", () => {
    const plan = planTreatmentRetry({ pending: pending(60, 120), now: T0, waitStartedAt: T0, capSeconds: 600, attempt: 1 });
    expect(plan).toEqual({ sleepUntil: T0 + 60_000, finalAttempt: false, due: ["c0"] });
  });

  it("is the final attempt, for everything and with no wait, once the earliest retryAt reaches the cap", () => {
    // The source says it is limiting past the cap: holding the run until the cap would change nothing.
    const plan = planTreatmentRetry({ pending: pending(700, 900), now: T0, waitStartedAt: T0, capSeconds: 600, attempt: 1 });
    expect(plan).toEqual({ sleepUntil: T0, finalAttempt: true, due: ["c0", "c1"] });
  });

  it("counts the wait from when waiting started", () => {
    const now = T0 + 550_000;
    const plan = planTreatmentRetry({ pending: pending(560), now, waitStartedAt: T0, capSeconds: 600, attempt: 2 });
    expect(plan.finalAttempt).toBe(false);
    const late = planTreatmentRetry({ pending: pending(640), now, waitStartedAt: T0, capSeconds: 600, attempt: 2 });
    expect(late).toMatchObject({ sleepUntil: now, finalAttempt: true });
  });

  it("a cap of 0 makes the first attempt final, with no wait", () => {
    const plan = planTreatmentRetry({ pending: pending(60), now: T0, waitStartedAt: T0, capSeconds: 0, attempt: 1 });
    expect(plan).toEqual({ sleepUntil: T0, finalAttempt: true, due: ["c0"] });
  });

  it("the fifth attempt is final whatever the cap", () => {
    expect(planTreatmentRetry({ pending: pending(10), now: T0, waitStartedAt: T0, capSeconds: 600, attempt: 5 }).finalAttempt).toBe(true);
  });

  it("a retryAt in the past or unreadable is due now", () => {
    const plan = planTreatmentRetry({
      pending: [
        { id: "a", retryAt: at(-30) },
        { id: "b", retryAt: "not a date" },
        { id: "c", retryAt: at(300) },
      ],
      now: T0,
      waitStartedAt: T0,
      capSeconds: 600,
      attempt: 1,
    });
    expect(plan).toEqual({ sleepUntil: T0, finalAttempt: false, due: ["a", "b"] });
  });
});

describe("planLookupRetry", () => {
  const T0 = Date.parse("2026-12-06T10:00:00.000Z");
  const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
  const plan = (retryAt: string | null, attempt = 1, now = T0) =>
    planLookupRetry({ retryAt, now, waitStartedAt: T0, capSeconds: 600, attempt });

  it("asks again at the source's time", () => {
    expect(plan(at(60))).toBe(T0 + 60_000);
  });
  it("asks again now when the time is past or unreadable", () => {
    expect(plan(at(-5))).toBe(T0);
    expect(plan("soon")).toBe(T0);
  });
  it("keeps the attempt when nothing asked to be tried again, on the third attempt, or at the cap", () => {
    expect(plan(null)).toBeNull();
    expect(plan(at(60), 3)).toBeNull();
    expect(plan(at(600))).toBeNull();
    // The cap counts from when waiting started, not from each attempt.
    expect(plan(at(700), 2, T0 + 500_000)).toBeNull();
  });
});
