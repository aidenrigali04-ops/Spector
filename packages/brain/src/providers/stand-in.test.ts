import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AUDITOR_STAND_IN, auditorBinding, auditorStandInEnabled, FIXED_ROLES, GEMINI_AUDITOR } from "../profiles";
import { ModelRouter } from "./index";
import type { StructuredModel, StructuredRequest, StructuredResult } from "./types";

const recorder = () => {
  const seen: Array<StructuredRequest<unknown>["binding"]> = [];
  const model: StructuredModel = {
    generate: async <T>(req: StructuredRequest<T>) => {
      seen.push(req.binding);
      return { data: {} as T } as StructuredResult<T>;
    },
  };
  return { seen, model };
};
const req = (binding: StructuredRequest<unknown>["binding"]) => ({ binding, system: [], user: "x", schema: z.any() });

afterEach(() => vi.unstubAllEnvs());

describe("auditor stand-in (test runs only)", () => {
  it("is off by default: the auditor goes to its fixed binding (Claude since 2026-12-08), the second family's to Gemini", async () => {
    vi.stubEnv("SPECTOR_AUDITOR_STAND_IN", "");
    const a = recorder();
    const g = recorder();
    const router = new ModelRouter({ anthropic: a.model, google: g.model });
    await router.generate(req(FIXED_ROLES.auditor));
    await router.generate(req(GEMINI_AUDITOR));
    expect(a.seen).toEqual([FIXED_ROLES.auditor]);
    expect(g.seen).toEqual([GEMINI_AUDITOR]);
    expect(auditorBinding({})).toBe(FIXED_ROLES.auditor);
  });

  it("sends only the auditor's call to the stand-in, a different model from the tie-breaker", async () => {
    vi.stubEnv("SPECTOR_AUDITOR_STAND_IN", "same-family");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL", "");
    const a = recorder();
    const g = recorder();
    const router = new ModelRouter({ anthropic: a.model, google: g.model });
    await router.generate(req(FIXED_ROLES.auditor));
    await router.generate(req(FIXED_ROLES.tiebreaker));
    expect(g.seen).toEqual([]);
    expect(a.seen).toEqual([AUDITOR_STAND_IN, FIXED_ROLES.tiebreaker]);
    expect(AUDITOR_STAND_IN.model).not.toBe(FIXED_ROLES.tiebreaker.model);
  });

  it("is refused in production and on a deployment, and accepts no other value", () => {
    expect(() => auditorStandInEnabled({ SPECTOR_AUDITOR_STAND_IN: "same-family", NODE_ENV: "production" })).toThrow(/refused in production/);
    expect(() => auditorStandInEnabled({ SPECTOR_AUDITOR_STAND_IN: "same-family", VERCEL: "1" })).toThrow(/refused in production/);
    expect(() => auditorStandInEnabled({ SPECTOR_AUDITOR_STAND_IN: "true" })).toThrow(/same-family/);
    expect(auditorStandInEnabled({ SPECTOR_AUDITOR_STAND_IN: "same-family" })).toBe(true);
  });
});
