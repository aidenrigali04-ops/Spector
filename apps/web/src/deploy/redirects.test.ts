import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { REDIRECTS } from "./redirects";

describe("redirects", () => {
  it("sends /settings to its first section from the config, with no page that redirects while rendering", () => {
    // A page calling redirect() under the settings layout's `instant` check made dev log "Could not validate instant".
    expect(REDIRECTS).toContainEqual({ source: "/settings", destination: "/settings/firm", permanent: false });
    const page = fileURLToPath(new URL("../app/(paper)/(app)/settings/page.tsx", import.meta.url));
    expect(existsSync(page)).toBe(false);
  });

  it("keeps the old addresses leading to the shell's pages", () => {
    expect(REDIRECTS.map((r) => r.source)).toEqual(
      expect.arrayContaining(["/documents", "/invoicing", "/email", "/preferences", "/matters/new"]),
    );
  });
});
