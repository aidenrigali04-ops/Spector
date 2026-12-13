import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { designGalleryOpen } = await import("./internal-pages");

const PROD = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" };
const as = (role: string) => ({ role }) as never;

describe("/internal/design", () => {
  it("is open in development, tests and previews, signed in or not", () => {
    expect(designGalleryOpen({ NODE_ENV: "development" }, null)).toBe(true);
    expect(designGalleryOpen({ NODE_ENV: "production", VERCEL_ENV: "preview" }, null)).toBe(true);
  });

  it("in production, only a firm's owner or admin sees it; a visitor or any other role gets not-found", () => {
    expect(designGalleryOpen(PROD, null)).toBe(false);
    for (const role of ["attorney", "paralegal", "staff", "billing", "member"]) expect(designGalleryOpen(PROD, as(role))).toBe(false);
    expect(designGalleryOpen(PROD, as("owner"))).toBe(true);
    expect(designGalleryOpen(PROD, as("admin"))).toBe(true);
    expect(designGalleryOpen({ NODE_ENV: "production", SPECTOR_ENV: "production" }, null)).toBe(false);
  });
});
