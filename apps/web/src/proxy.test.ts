import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { FIND_AREAS, FIND_STATES, findPath } from "@/components/site/find/areas";
import { config, proxy } from "./proxy";

/** Where the proxy sends an address instead, or null when it lets it through. */
const sentTo = async (path: string) => {
  const to = (await proxy(new NextRequest(`https://spector.example${path}`))).headers.get("x-middleware-rewrite");
  return to && new URL(to).pathname;
};

describe("proxy: a place to find a lawyer", () => {
  it("lets every real area in every real state through", async () => {
    const real = FIND_AREAS.flatMap((a) => FIND_STATES.map((s) => findPath(a, s)));
    expect(real.length).toBeGreaterThan(600);
    for (const path of real) expect(await sentTo(path), path).toBeNull();
  });

  it.each(["/find-a-lawyer/family/atlantis", "/find-a-lawyer/plumbing/new-york", "/find-a-lawyer/plumbing/atlantis/", "/find-a-lawyer/family/New-York"])("turns %s away before the page begins", async (path) => {
    expect(await sentTo(path)).toBe("/no-such-page");
  });

  it.each(["/find-a-lawyer/family", "/find-a-lawyer/plumbing", "/lawyers/nobody-here", "/help/fly-a-kite"])("leaves %s to its own page", async (path) => {
    expect(await sentTo(path)).toBeNull();
  });
});

describe("proxy: what never reaches it", () => {
  const reaches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  it("is every kind of picture the site has", () => {
    for (const path of ["/site/sky-1280.avif", "/site/help/open-a-matter-1.avif", "/site/elena-park.webp", "/site/og/help.jpg", "/icon.png"]) expect(reaches(path), path).toBe(false);
    for (const path of ["/", "/help", "/help/open-a-matter", "/matters", "/api/health"]) expect(reaches(path), path).toBe(true);
  });
});
