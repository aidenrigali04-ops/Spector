import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { designGalleryOpen, staffPagesOpen } = await import("./internal-pages");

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

describe("Spector's staff pages (/internal/inquiries)", () => {
  const person = (email: string) => ({ email }) as never;

  it("is open outside a production deployment", () => {
    expect(staffPagesOpen({ NODE_ENV: "development" }, null)).toBe(true);
    expect(staffPagesOpen({ NODE_ENV: "production", VERCEL_ENV: "preview" }, null)).toBe(true);
  });

  it("is closed on a preview that reads the hosted database, whose letters are real people's", () => {
    const env = { NODE_ENV: "production", VERCEL_ENV: "preview", SPECTOR_DATABASE_URL: "postgres://db.example/spector", SPECTOR_STAFF_EMAILS: "staff@spector.example" };
    expect(staffPagesOpen(env, null)).toBe(false);
    expect(staffPagesOpen(env, person("owner@firm.example"))).toBe(false);
    expect(staffPagesOpen(env, person("staff@spector.example"))).toBe(true);
  });

  it("in production, only an email in SPECTOR_STAFF_EMAILS sees it; a firm's owner is not Spector staff", () => {
    const env = { ...PROD, SPECTOR_STAFF_EMAILS: " Staff@Spector.example , other@spector.example" };
    expect(staffPagesOpen(env, null)).toBe(false);
    expect(staffPagesOpen(env, person("owner@firm.example"))).toBe(false);
    expect(staffPagesOpen(env, person("staff@spector.example"))).toBe(true);
    expect(staffPagesOpen(PROD, person("staff@spector.example"))).toBe(false);
  });
});

