import { describe, expect, it } from "vitest";
import { AUDITOR_ENV_KEYS } from "@spector/brain";
import { hostedDatabaseUrl, hostedDbConfigured, missingProductionEnv, portalDomain, readServerEnv, siteUrl } from "./env";

const PRODUCTION = {
  SPECTOR_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.example",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk",
  SUPABASE_SECRET_KEY: "sk",
  ANTHROPIC_API_KEY: "a",
  GEMINI_API_KEY: "g",
  GEMINI_AUDITOR_MODEL: "m",
  SPECTOR_VERIFY_URL: "https://verify.example",
  SPECTOR_VERIFY_KEY: "k".repeat(16),
  SPECTOR_DATABASE_URL: "postgresql://u:p@db.example:6543/postgres",
  SPECTOR_SESSION_SECRET: "s".repeat(32),
  SPECTOR_SITE_URL: "https://spector.example",
};

describe("the server's settings", () => {
  it("reads the database's disk size as a number, and an odd or blank one as unset", () => {
    expect(readServerEnv({ SPECTOR_DB_DISK_GB: "16" }).SPECTOR_DB_DISK_GB).toBe(16);
    for (const odd of ["", "  ", "big", "0", "-8"]) expect(readServerEnv({ SPECTOR_DB_DISK_GB: odd }).SPECTOR_DB_DISK_GB, odd).toBeUndefined();
    expect(readServerEnv({}).SPECTOR_DB_DISK_GB).toBeUndefined();
  });

  it("production with every required value is missing nothing", () => {
    expect(missingProductionEnv(readServerEnv(PRODUCTION))).toEqual([]);
  });

  it("production requires the auditor's provider settings, whichever provider it is bound to", () => {
    const env: Record<string, string | undefined> = { ...PRODUCTION };
    for (const k of AUDITOR_ENV_KEYS) delete env[k];
    expect(missingProductionEnv(readServerEnv(env))).toEqual([...AUDITOR_ENV_KEYS]);
  });

  it("an unusable database URL, session secret or site URL reads as missing (health 503), never throws", () => {
    const env = readServerEnv({
      ...PRODUCTION,
      SPECTOR_DATABASE_URL: "mysql://nope",
      SPECTOR_SESSION_SECRET: "short",
      SPECTOR_SITE_URL: "http://spector.example",
    });
    expect(missingProductionEnv(env)).toEqual(["SPECTOR_DATABASE_URL", "SPECTOR_SESSION_SECRET", "SPECTOR_SITE_URL"]);
  });
});

describe("the hosted database's URL", () => {
  const base = "postgresql://u:p@db.example:6543/postgres";

  it("a URL that moves its host, or allows plaintext off this computer, is not configured (the shaped refusal) and reads as missing", () => {
    for (const bad of [`${base}?host=elsewhere`, `${base}?port=5432`, `${base}?sslmode=disable`, `${base}?sslmode=prefer`, `${base}?sslmode=bogus`]) {
      expect(hostedDbConfigured({ SPECTOR_DATABASE_URL: bad }), bad).toBe(false);
      expect(() => hostedDatabaseUrl({ SPECTOR_DATABASE_URL: bad })).toThrow(/^SPECTOR_DATABASE_URL is not usable/);
      expect(() => hostedDatabaseUrl({ SPECTOR_DATABASE_URL: bad })).not.toThrow(/u:p/);
      expect(missingProductionEnv(readServerEnv({ ...PRODUCTION, SPECTOR_DATABASE_URL: bad }))).toEqual(["SPECTOR_DATABASE_URL"]);
    }
  });

  it("a blank sslmode, or verify-full, is fine", () => {
    for (const ok of [`${base}?sslmode=`, `${base}?sslmode=verify-full&sslrootcert=system`]) {
      expect(hostedDbConfigured({ SPECTOR_DATABASE_URL: ok }), ok).toBe(true);
    }
  });
});

describe("portalDomain", () => {
  it("is the site's own host, so a firm's portal is an address under it", () => {
    expect(portalDomain({ SPECTOR_SITE_URL: "https://spector.example" })).toBe("spector.example");
    expect(portalDomain({ SPECTOR_SITE_URL: "http://localhost:3400" })).toBe("localhost:3400");
  });

  it("is this computer's development address when the site has none", () => {
    expect(portalDomain({})).toBe("localhost:3000");
    expect(portalDomain({ SPECTOR_SITE_URL: "not a url" })).toBe("localhost:3000");
  });
});

describe("siteUrl", () => {
  it("is the https origin, or http on this computer", () => {
    expect(siteUrl({ SPECTOR_SITE_URL: " https://spector.example/ " })).toBe("https://spector.example");
    expect(siteUrl({ SPECTOR_SITE_URL: "http://localhost:3000" })).toBe("http://localhost:3000");
  });

  it("never http on a deployed server, even for localhost", () => {
    for (const deployed of [{ NODE_ENV: "production" }, { VERCEL: "1" }, { SPECTOR_ENV: "production" }]) {
      expect(siteUrl({ ...deployed, SPECTOR_SITE_URL: "http://localhost:3000" })).toBeNull();
      expect(siteUrl({ ...deployed, SPECTOR_SITE_URL: "https://spector.example" })).toBe("https://spector.example");
    }
    expect(missingProductionEnv(readServerEnv({ ...PRODUCTION, SPECTOR_SITE_URL: "http://localhost:3000" }))).toEqual(["SPECTOR_SITE_URL"]);
  });

  it("is null when unset or unusable: http elsewhere, a path, a query, credentials, or not a URL", () => {
    for (const v of [undefined, "", "http://spector.example", "https://spector.example/x", "https://spector.example/?a=1", "https://u:p@spector.example", "nope"]) {
      expect(siteUrl({ SPECTOR_SITE_URL: v })).toBeNull();
    }
  });
});
