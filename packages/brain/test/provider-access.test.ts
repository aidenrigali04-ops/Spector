import { describe, expect, it, vi } from "vitest";
import { checkAnthropicAccess } from "../src/providers/anthropic";
import { checkGeminiAccess } from "../src/providers/gemini";

/**
 * The preflight's credential checks read model metadata only (list / retrieve / get): nothing is generated, so
 * nothing is billed. They never return a key or a model id.
 */
const KEY = "sk-secret-123";

function fakeAnthropic(opts: { listFails?: number; missing?: number } = {}) {
  let seen = 0;
  const list = vi.fn(async () => {
    if (opts.listFails) throw Object.assign(new Error(`bad key ${KEY}`), { status: opts.listFails });
    return { data: [] };
  });
  const retrieve = vi.fn(async () => {
    if (seen++ < (opts.missing ?? 0)) throw Object.assign(new Error("nope"), { status: 404 });
    return {};
  });
  const create = vi.fn();
  const client = { models: { list, retrieve }, messages: { create }, beta: { messages: { parse: create } } };
  return { client: client as unknown as NonNullable<Parameters<typeof checkAnthropicAccess>[0]>["client"], list, retrieve, create };
}

function fakeGemini(opts: { listFails?: number; getFails?: number } = {}) {
  const list = vi.fn(async () => {
    if (opts.listFails) throw Object.assign(new Error(`bad key ${KEY}`), { status: opts.listFails });
    return { page: [] };
  });
  const get = vi.fn(async () => {
    if (opts.getFails) throw Object.assign(new Error("nope"), { status: opts.getFails });
    return {};
  });
  const generateContent = vi.fn();
  const client = { models: { list, get, generateContent } };
  return { client: client as unknown as NonNullable<Parameters<typeof checkGeminiAccess>[0]>["client"], list, get, generateContent };
}

describe("checkAnthropicAccess", () => {
  it("fails on a missing key without asking anything", async () => {
    const r = await checkAnthropicAccess({ env: {} });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/not set/);
  });

  it("lists models and retrieves each configured one, generating nothing", async () => {
    const f = fakeAnthropic();
    const r = await checkAnthropicAccess({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client });
    expect(r.ok).toBe(true);
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.retrieve).toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
    expect(r.detail).not.toMatch(/claude-|sk-/);
  });

  it("reports a refused key by status only, never the message or the key", async () => {
    const f = fakeAnthropic({ listFails: 401 });
    const r = await checkAnthropicAccess({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client });
    expect(r).toEqual({ ok: false, detail: "the key was not accepted (HTTP 401)" });
  });

  it("fails when a configured model is not available, without naming it", async () => {
    const f = fakeAnthropic({ missing: 1 });
    const r = await checkAnthropicAccess({ env: { ANTHROPIC_API_KEY: KEY }, client: f.client });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/1 of \d+ configured models/);
    expect(r.detail).not.toMatch(/claude-/);
  });
});

describe("checkGeminiAccess", () => {
  it("fails on a missing key or a missing auditor model id", async () => {
    expect((await checkGeminiAccess({ env: { GEMINI_AUDITOR_MODEL: "m" } })).detail).toMatch(/key is not set/);
    expect((await checkGeminiAccess({ env: { GEMINI_API_KEY: KEY } })).detail).toMatch(/auditor model id is not set/);
  });

  it("lists models and reads the auditor model's metadata, generating nothing", async () => {
    const f = fakeGemini();
    const r = await checkGeminiAccess({ env: { GEMINI_API_KEY: KEY, GEMINI_AUDITOR_MODEL: "secret-model" }, client: f.client });
    expect(r.ok).toBe(true);
    expect(f.get).toHaveBeenCalledWith({ model: "secret-model" });
    expect(f.generateContent).not.toHaveBeenCalled();
    expect(r.detail).not.toMatch(/secret-model|sk-/);
  });

  it("tells a refused key from an unknown auditor model", async () => {
    const env = { GEMINI_API_KEY: KEY, GEMINI_AUDITOR_MODEL: "secret-model" };
    expect(await checkGeminiAccess({ env, client: fakeGemini({ listFails: 400 }).client })).toEqual({
      ok: false,
      detail: "the key was not accepted (HTTP 400)",
    });
    const r = await checkGeminiAccess({ env, client: fakeGemini({ getFails: 404 }).client });
    expect(r).toEqual({ ok: false, detail: "the key is accepted, but the auditor model is not available to it (HTTP 404)" });
  });
});
