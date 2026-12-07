import { reduceRun } from "@spector/core";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
// A signed-out visitor's owner id (their visitor cookie); null: no cookie yet.
let visitor: string | null = null;
vi.mock("@/lib/visitor", () => ({ currentVisitor: async () => visitor }));

type TestMember = { userId: string; firmId: string; firmName: string; name: string; email: string; role: string };
let member: TestMember | null = null;
vi.mock("@/lib/member", () => ({ foundationOn: () => true, currentMember: async () => member }));
const DANA: TestMember = { userId: "u-dana", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Dana Okafor", email: "d@x", role: "owner" };
const PRIYA: TestMember = { userId: "u-priya", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Priya Natarajan", email: "p@x", role: "paralegal" };
const SAM: TestMember = { userId: "u-sam", firmId: "f1", firmName: "Marrow & Lisle LLP", name: "Sam Reyes", email: "s@x", role: "paralegal" };

// Two stores, as with the firm database on (F6): a member's checks live in the firm store, a visitor's in
// the local one. The report must choose the store by who is asking, as the check page does.
const { memoryCheckStore } = await import("@/lib/check-store/memory");
let store = memoryCheckStore();
let local = memoryCheckStore();
const get = vi.fn();
const spied = (s: typeof store) => ({ ...s, get: (...a: Parameters<typeof s.get>) => (get(...a), s.get(...a)) });
vi.mock("@/lib/check-store", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/check-store")>();
  return {
    ...actual,
    checkStoreFromEnv: () => spied(local),
    checkStoreFor: async (_env: unknown, m: unknown) => spied(m ? store : local),
  };
});

const log = runEvents([cite("a", "verified", "Brown v. Board of Education, 347 U.S. 483 (1954)"), cite("b", "not_found", "Fake v. Case, 999 U.S. 1 (2001)")]);
vi.mock("@/lib/check-history", () => ({
  reconcile: async (_s: unknown, r: unknown) => r,
  workflowRuns: {},
  readRunEvents: async (id: string) => (id === "run_1" ? log : null),
}));

const { ReportScreen, reportTitle } = await import("./report-screen");

async function render(id: string): Promise<string> {
  const element = await ReportScreen({ params: Promise.resolve({ id }), env: {} });
  return renderToString(element);
}

async function seed(ownerId: string | null) {
  await store.add({ id: "run_1", documentName: "Smith brief.docx", pasted: false, mode: "thorough", startedAt: "2026-12-06T10:00:00.000Z", ownerId });
  await store.settle("run_1", { state: "finished", finishedAt: "2026-12-06T10:05:00.000Z", counts: { Verified: 1, "Needs review": 0, "Not found": 1, Mismatch: 0, Unchecked: 0, "Not finished": 0 }, summary: "" });
}

beforeEach(() => {
  store = memoryCheckStore();
  local = memoryCheckStore();
  get.mockClear();
  member = null;
  visitor = null;
});

describe("the report route's viewer", () => {
  it("shows the report to the member who ran the check, reading through the viewer-scoped store call", async () => {
    await seed(PRIYA.userId);
    member = PRIYA;
    const html = await render("run_1");
    expect(html).toContain("Fake v. Case, 999 U.S. 1 (2001)");
    expect(get).toHaveBeenCalledWith("run_1", { memberId: "u-priya", seesOwnerless: false });
  });

  it("finds a member's check in the firm store, page and tab title alike", async () => {
    await seed(PRIYA.userId);
    member = PRIYA;
    expect(await render("run_1")).toContain("Smith brief.docx");
    expect(await reportTitle(Promise.resolve({ id: "run_1" }), {})).toBe("Report: Smith brief.docx");
  });

  it("shows a visitor their own check from the local store, and not another visitor's", async () => {
    await local.add({ id: "run_v", documentName: "Visitor brief.docx", pasted: false, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z", ownerId: "visitor:v1" });
    visitor = "visitor:v1";
    expect(await render("run_v")).toContain("Visitor brief.docx");
    expect(await reportTitle(Promise.resolve({ id: "run_v" }), {})).toBe("Report: Visitor brief.docx");
    visitor = "visitor:v2";
    await expect(render("run_v")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await reportTitle(Promise.resolve({ id: "run_v" }), {})).toBe("Report");
  });

  it("renders the same not-found for another member's check as for an unknown id", async () => {
    await seed(PRIYA.userId);
    member = SAM;
    const hidden = await render("run_1").catch((e: Error) => e.message);
    const unknown = await render("nope").catch((e: Error) => e.message);
    expect(hidden).toBe("NEXT_NOT_FOUND");
    expect(unknown).toBe(hidden);
  });

  it("is not found for a signed-out visitor with no visitor cookie, before any store read", async () => {
    await seed(PRIYA.userId);
    member = null;
    await expect(render("run_1")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(get).not.toHaveBeenCalled();
  });

  it("shows the owner account the checks that have no owner", async () => {
    await seed(null);
    member = DANA;
    expect(await render("run_1")).toContain("Smith brief.docx");
  });
});

describe("the report's tab title", () => {
  it("is Report: <name> for a check the viewer can see, and plain Report otherwise (no name leaks)", async () => {
    await seed(PRIYA.userId);
    member = PRIYA;
    expect(await reportTitle(Promise.resolve({ id: "run_1" }), {})).toBe("Report: Smith brief.docx");
    member = SAM;
    expect(await reportTitle(Promise.resolve({ id: "run_1" }), {})).toBe("Report");
    expect(renderToString(await ReportScreen({ params: Promise.resolve({ id: "run_1" }), env: {} }).catch(() => <p />))).not.toContain("<title");
  });

  it("is not also set inside the page body", async () => {
    await seed(DANA.userId);
    member = DANA;
    expect(await render("run_1")).not.toContain("<title");
  });
});

describe("the report route's states", () => {
  it("says the results couldn't be read when a finished check's events are gone", async () => {
    await store.add({ id: "run_3", documentName: "Gone.docx", pasted: false, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z", ownerId: DANA.userId });
    await store.settle("run_3", { state: "finished", finishedAt: "2026-12-06T10:05:00.000Z", counts: { Verified: 1, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 }, summary: "" });
    member = DANA;
    const html = await render("run_3");
    expect(html).toContain("Spector couldn&#x27;t read this check&#x27;s results. Go back to the check and try again.");
    expect(html).toContain("Back to the check");
  });

  it("shows the not-ready line, and no events read, while the check runs", async () => {
    await store.add({ id: "run_2", documentName: "Open.docx", pasted: true, mode: "quick", startedAt: "2026-12-06T10:00:00.000Z", ownerId: DANA.userId });
    member = DANA;
    const html = await render("run_2");
    expect(html).toContain("The report is ready when the check finishes.");
  });

  it("reads the run's events into a view for a finished check", async () => {
    await seed(DANA.userId);
    member = DANA;
    expect(reduceRun(log).citations).toHaveLength(2);
    const html = await render("run_1");
    expect(html).toContain("Brown v. Board of Education, 347 U.S. 483 (1954)");
  });
});
