import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  regions?: string[];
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

  it("keeps the whole clean install on the web service, ending in the marker the build checks", () => {
    expect(config.services.web.installCommand).toBe(
      "cd ../.. && rm -f apps/web/.clean-install-ok && rm -rf node_modules apps/*/node_modules packages/*/node_modules && pnpm install --frozen-lockfile && touch apps/web/.clean-install-ok",
    );
    expect(config.installCommand).toBeUndefined();
    expect(config.regions).toEqual(["pdx1"]);
  });
});

describe("the web build refuses a deploy whose clean install did not run", () => {
  const guard = `${repoRoot}apps/web/scripts/require-clean-install.mjs`;
  const webPackage = JSON.parse(readFileSync(`${repoRoot}apps/web/package.json`, "utf8")) as {
    scripts: Record<string, string>;
  };

  /** A copy of the guard in a fresh folder, so the marker it looks for is the one the test controls. */
  function run(env: Record<string, string>, marker: boolean) {
    const dir = mkdtempSync(join(tmpdir(), "guard-"));
    mkdirSync(join(dir, "scripts"));
    copyFileSync(guard, join(dir, "scripts", "require-clean-install.mjs"));
    if (marker) writeFileSync(join(dir, ".clean-install-ok"), "");
    const base: Record<string, string> = { PATH: process.env.PATH ?? "" };
    return spawnSync(process.execPath, [join(dir, "scripts", "require-clean-install.mjs")], {
      env: { ...base, ...env } as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
  }

  it("runs the guard before next build", () => {
    expect(webPackage.scripts.build).toBe("node scripts/require-clean-install.mjs && next build");
  });

  it("fails on Vercel without the marker, with a message that says why", () => {
    const r = run({ VERCEL: "1" }, false);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("the clean install did not run");
  });

  it("passes on Vercel with the marker, and anywhere else without it", () => {
    expect(run({ VERCEL: "1" }, true).status).toBe(0);
    expect(run({}, false).status).toBe(0);
  });
});
