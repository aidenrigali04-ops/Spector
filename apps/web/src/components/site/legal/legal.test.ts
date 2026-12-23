import { FIXED_ROLES, BRAIN_PROFILES } from "@spector/brain";
import { describe, expect, it, vi } from "vitest";
import { blanksIn, LEGAL_DOCUMENTS, PRIVACY } from "./documents";
import { EFFECTIVE } from "./facts";

vi.mock("server-only", () => ({}));

describe("the Terms and the Privacy policy", () => {
  it("can't take effect while anything is still to be supplied or confirmed", () => {
    if (EFFECTIVE) for (const doc of LEGAL_DOCUMENTS) expect(blanksIn(doc), doc.title).toEqual([]);
    else expect(LEGAL_DOCUMENTS.flatMap(blanksIn).length).toBeGreaterThan(0);
  });

  it("gives every section its own address", () => {
    for (const doc of LEGAL_DOCUMENTS) expect(new Set(doc.sections.map((s) => s.id)).size).toBe(doc.sections.length);
  });

  it("names every AI provider that is sent people's text", () => {
    const NAMES: Record<string, string> = { anthropic: "Anthropic", google: "Google" };
    const used = new Set([...JSON.stringify([FIXED_ROLES, BRAIN_PROFILES]).matchAll(/"provider":"(\w+)"/g)].map((m) => m[1]!));
    expect(used.size).toBeGreaterThan(0);
    const companies = PRIVACY.sections.find((s) => s.id === "companies")!.body.flatMap((b) => (typeof b !== "string" && "rows" in b ? b.rows.map(([k]) => k) : []));
    for (const p of used) expect(companies).toContain(NAMES[p] ?? p);
  });
});
