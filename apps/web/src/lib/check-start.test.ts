import { afterEach, describe, expect, it, vi } from "vitest";
import { CHECKS_UNAVAILABLE_COPY } from "./check-viewer";
import { DAILY_CAP_COPY, NOT_FOUND_COPY } from "./checks-server";

vi.mock("server-only", () => ({}));
const start = vi.fn();
vi.mock("workflow/api", () => ({ start, getRun: vi.fn() }));
vi.mock("@/workflows/cite-check", () => ({ citeCheckWorkflow: {} }));
const tryStart = vi.fn<() => Promise<boolean>>();
const productionLiveRefusal = vi.fn<() => Promise<string | null>>(async () => null);
vi.mock("@/lib/shared-stores", () => ({ appRunCounter: () => ({ tryStart }), productionLiveRefusal }));

const { startCheckRun } = await import("./check-start");

const on = () => {
  vi.stubEnv("SPECTOR_CHECKS_ENABLED", "true");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_VERIFY_URL", "http://127.0.0.1:8787");
  vi.stubEnv("VERCEL", "");
};
const run = () => startCheckRun(process.env, { documentName: "Draft", text: "See 347 U.S. 483.", mode: "quick" });

afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
  tryStart.mockReset();
  productionLiveRefusal.mockReset().mockResolvedValue(null);
});

describe("startCheckRun", () => {
  it("is not found while checks are off", async () => {
    expect(await run()).toEqual({ ok: false, status: 404, message: NOT_FOUND_COPY });
    expect(tryStart).not.toHaveBeenCalled();
  });

  it("starts the workflow in the asked mode and answers its run id", async () => {
    on();
    tryStart.mockResolvedValue(true);
    start.mockResolvedValue({ runId: "wrun_9" });
    expect(await run()).toEqual({ ok: true, runId: "wrun_9" });
    const [, [input]] = start.mock.calls[0]!;
    expect(input).toMatchObject({ documentName: "Draft", text: "See 347 U.S. 483.", mode: "quick" });
    expect(input.spectorModel).toBeTruthy();
    expect(input.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("refuses at the site's daily cap, when the counter can't be reached, and where production isn't ready", async () => {
    on();
    tryStart.mockResolvedValue(false);
    expect(await run()).toEqual({ ok: false, status: 429, message: DAILY_CAP_COPY });
    tryStart.mockRejectedValue(new Error("connection refused"));
    expect(await run()).toEqual({ ok: false, status: 503, message: CHECKS_UNAVAILABLE_COPY });
    productionLiveRefusal.mockResolvedValue("no ledger");
    tryStart.mockClear();
    expect(await run()).toEqual({ ok: false, status: 503, message: CHECKS_UNAVAILABLE_COPY });
    expect(tryStart).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
});
