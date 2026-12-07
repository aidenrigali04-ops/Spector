import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const config = JSON.parse(readFileSync(`${repoRoot}vercel.json`, "utf8")) as {
  services: Record<
    string,
    { root: string; installCommand?: string; bindings?: Record<string, string>[] }
  >;
  rewrites: { source: string; destination: unknown }[];
  installCommand?: unknown;
};

describe("root vercel.json (one project, two services)", () => {
  it("has the web and verify services, and the old per-app file is gone", () => {
    expect(Object.keys(config.services).sort()).toEqual(["verify", "web"]);
    expect(existsSync(`${repoRoot}apps/web/vercel.json`)).toBe(false);
    expect(existsSync(`${repoRoot}${config.services.web.root}/package.json`)).toBe(true);
    expect(existsSync(`${repoRoot}${config.services.verify.root}/pyproject.toml`)).toBe(true);
  });

  it("keeps verify private: no rewrite reaches it, and the only public rewrite is the catch-all to web", () => {
    expect(config.rewrites).toEqual([{ source: "/(.*)", destination: { service: "web" } }]);
    expect(JSON.stringify(config.rewrites)).not.toContain("verify");
  });

  it("binds verify to web as SPECTOR_VERIFY_URL", () => {
    expect(config.services.web.bindings).toContainEqual({
      type: "service",
      service: "verify",
      format: "url",
      env: "SPECTOR_VERIFY_URL",
    });
  });

  it("keeps the clean install on the web service, and no build field at the top level", () => {
    const install = config.services.web.installCommand ?? "";
    expect(install).toContain("rm -rf node_modules");
    expect(install).toContain("pnpm install --frozen-lockfile");
    expect(config.installCommand).toBeUndefined();
  });
});
