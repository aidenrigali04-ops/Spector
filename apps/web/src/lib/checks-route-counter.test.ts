import { afterEach, describe, expect, it, vi } from "vitest";
import { CHECKS_UNAVAILABLE_COPY } from "./check-viewer";
import { DAILY_CAP_COPY } from "./checks-server";

// The start route with its run counter replaced: outside Next and the Workflow runtime, firm database off.
vi.mock("next/server", () => ({ connection: async () => undefined, after: () => undefined }));
const start = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun: vi.fn() }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));
vi.mock("@/lib/member", () => ({ foundationOn: () => false, currentMember: async () => null }));
const tryStart = vi.fn<() => Promise<boolean>>();
vi.mock("@/lib/shared-stores", () => ({ appRunCounter: () => ({ tryStart }), productionLiveRefusal: async () => null }));

const { POST } = await import("@/app/api/checks/route");

const post = () =>
  POST(
    new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "See 347 U.S. 483." }),
    }),
  );

afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
  tryStart.mockReset();
});

describe("the start route's run counter", () => {
  it("a counter that cannot be reached refuses the run with the shaped 503, and nothing starts", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    vi.stubEnv("VERCEL", "");
    tryStart.mockRejectedValue(new Error("connection refused"));
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: CHECKS_UNAVAILABLE_COPY });
    expect(start).not.toHaveBeenCalled();
  });

  it("a counter at its cap still answers 429 with the daily-limit copy", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    vi.stubEnv("VERCEL", "");
    tryStart.mockResolvedValue(false);
    const res = await post();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: DAILY_CAP_COPY });
    expect(start).not.toHaveBeenCalled();
  });
});
