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

  it("opens a saved link to a client's or matter's chat in the workspace, and leaves the landing page alone", () => {
    const home = REDIRECTS.filter((r) => r.source === "/");
    expect(home.map((r) => "has" in r && r.has?.map((h) => h.key))).toEqual([["client"], ["matter"]]);
    expect(home.every((r) => r.destination === "/dashboard" && !r.permanent)).toBe(true);
  });

  it("has no mock-up of a planned page standing open: /templates and /agents lead to real ones", () => {
    expect(REDIRECTS).toContainEqual({ source: "/templates", destination: "/legal-templates", permanent: false });
    expect(REDIRECTS).toContainEqual({ source: "/agents", destination: "/dashboard", permanent: false });
    // Exactly those two addresses: the articles under /templates/ are pages of their own.
    expect(REDIRECTS.filter((r) => r.source.startsWith("/templates/"))).toEqual([]);
  });

  it("keeps the old addresses leading to the shell's pages", () => {
    expect(REDIRECTS.map((r) => r.source)).toEqual(
      expect.arrayContaining(["/documents", "/invoicing", "/email", "/preferences", "/matters/new"]),
    );
  });
});
