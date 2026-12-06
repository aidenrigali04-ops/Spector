import { afterEach, describe, expect, it, vi } from "vitest";

// The route modules run outside Next and the Workflow runtime here: neither may be reached.
vi.mock("next/server", () => ({ connection: async () => undefined }));
const start = vi.fn();
const getRun = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));

const { POST } = await import("@/app/api/checks/route");
const { GET } = await import("@/app/api/checks/[runId]/stream/route");

const post = () =>
  POST(
    new Request("http://localhost/api/checks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "See 347 U.S. 483." }),
    }),
  );
const get = () =>
  GET(new Request("http://localhost/api/checks/wrun_1/stream"), {
    params: Promise.resolve({ runId: "wrun_1" }),
  } as never);

afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
  getRun.mockReset();
});

describe("production gate", () => {
  it("production + flag on + no durable run counter: both routes answer 404 and nothing starts", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
    expect((await post()).status).toBe(404);
    expect((await get()).status).toBe(404);
    expect(start).not.toHaveBeenCalled();
    expect(getRun).not.toHaveBeenCalled();
  });

  it("flag off: both routes answer 404", async () => {
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "false");
    expect((await post()).status).toBe(404);
    expect((await get()).status).toBe(404);
  });

  it("preview with the flag on reaches the run lookup", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
    getRun.mockReturnValue({ exists: Promise.resolve(false) });
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This check wasn't found." });
    expect(getRun).toHaveBeenCalledWith("wrun_1");
  });
});
