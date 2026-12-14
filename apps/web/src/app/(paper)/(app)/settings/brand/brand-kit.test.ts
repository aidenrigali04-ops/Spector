import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrandKit } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The brand kit as Settings → Brand runs it: read, saved as a draft, logos uploaded, published, and logos served,
 * against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP), signed in as Dana, its owner, unless
 * a test signs in as someone else. The tests run in order: each starts where the one before it left the kit.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string; firm?: { id: string; name: string } } = { id: SEED.people.dana, role: "owner" };
const LABELS: Record<string, string> = { owner: "Owner", attorney: "Attorney" };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", async (importActual) => ({ ...(await importActual<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: viewer.id,
    role: viewer.role,
    roleLabel: LABELS[viewer.role],
    firm: {
      ...(viewer.firm ?? { id: viewer.id === OTHER_OWNER ? OTHER_FIRM : SEED.firmId, name: "Marrow & Lisle LLP" }),
      timezone: "America/New_York",
    },
  }),
}));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => (viewer.id ? { userId: viewer.id, firmId: SEED.firmId, role: viewer.role } : null),
}));

const OTHER_OWNER = "00000000-0000-4000-8000-0000000000c1";
const OTHER_FIRM = "00000000-0000-4000-8000-0000000000c2";
const THIRD_OWNER = "00000000-0000-4000-8000-0000000000c3";
const THIRD_FIRM = "00000000-0000-4000-8000-0000000000c4";

const { brandKit } = await import("@/server/brand-kit");
const { publishBrandKit, saveBrandDraft, uploadBrandLogo } = await import("./actions");
const { GET: asset } = await import("@/app/api/brand/assets/[id]/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const brandLines = () =>
  q<{ summary: string; detail: { changed: string[] } }>(
    "select summary, detail from public.audit_events where workspace_id = $1 and action = 'brand.published' order by at, id",
    [SEED.firmId],
  );
const draftRow = async () => (await q<Record<string, unknown>>("select * from public.brand_kits where workspace_id = $1 and stage = 'draft'", [SEED.firmId]))[0];

function png(w: number, h: number): Uint8Array {
  const b = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(b, 0);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return new Uint8Array(b);
}
function logoForm(variant: string, bytes: Uint8Array, name = "logo.png", type = "image/png"): FormData {
  const form = new FormData();
  form.set("variant", variant);
  form.set("file", new File([bytes as BlobPart], name, { type }));
  return form;
}
const call = (id: string) => asset(new Request(`http://localhost/api/brand/assets/${id}`), { params: Promise.resolve({ id }) });

const DEFAULTS: BrandKit = {
  color: "#2457f5",
  font: "instrument_sans",
  portalAddress: "marrow-lisle",
  senderName: "Marrow & Lisle LLP",
  replyTo: "",
  footerContact: "",
  privacyUrl: "",
  logoLight: null,
  logoDark: null,
};
const FORBIDDEN = { ok: false, reason: "forbidden", message: "Only owners and admins can change the brand." };
let lightLogo = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-brand-kit-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'owen.brandt@brandtpartners.example')", [OTHER_OWNER]);
  await q("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Brandt Partners', $2)", [OTHER_FIRM, OTHER_OWNER]);
  await q(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name)
     values ($1, 'published', '#0f766e', 'inter', 'brandt', 'Brandt Partners')`,
    [OTHER_FIRM],
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the brand kit", () => {
  it("starts from the firm's defaults, with nothing published", async () => {
    const view = await brandKit();
    expect(view).toMatchObject({ draft: DEFAULTS, draftSaved: false, published: null, canEdit: true, roleLabel: "Owner" });
  });

  it("publishes the defaults when the firm publishes before saving anything", async () => {
    expect(await publishBrandKit()).toMatchObject({ ok: true, changed: true });
    const view = await brandKit();
    expect(view.published).toMatchObject({ ...DEFAULTS, by: "Dana Okafor" });
    expect(view.draftSaved).toBe(true);
    expect((await brandLines()).map((l) => l.detail.changed)).toEqual([["color", "font", "portal_address", "sender_name"]]);
  });

  it("saves only what changed against what the page showed, and logs nothing for a draft", async () => {
    const first = await saveBrandDraft({ kit: { ...DEFAULTS, color: "#1d4ed8" }, seen: DEFAULTS });
    expect(first).toMatchObject({ ok: true, kit: { color: "#1d4ed8" } });
    // A second tab that still showed the defaults changes only the font; the colour stays.
    const second = await saveBrandDraft({ kit: { ...DEFAULTS, font: "libre_baskerville" }, seen: DEFAULTS });
    expect(second).toMatchObject({ ok: true, kit: { color: "#1d4ed8", font: "libre_baskerville" } });
    expect(await brandLines()).toHaveLength(1);
  });

  it("explains a colour too light to read and an address another firm holds", async () => {
    expect(await saveBrandDraft({ kit: { ...DEFAULTS, color: "#ffd400" }, seen: DEFAULTS })).toEqual({
      ok: false,
      reason: "invalid",
      message: "Check the fields marked below.",
      errors: { color: "This colour is too light to read on white" },
    });
    expect(await saveBrandDraft({ kit: { ...DEFAULTS, portalAddress: "brandt" }, seen: DEFAULTS })).toEqual({
      ok: false,
      reason: "taken",
      message: "Check the fields marked below.",
      errors: { portalAddress: "That portal address is taken. Try another." },
    });
    expect((await draftRow())!.portal_address).toBe("marrow-lisle");
  });

  it("puts an uploaded logo into the draft", async () => {
    const r = await uploadBrandLogo(logoForm("light", png(480, 160)));
    if (!r.ok) throw new Error(r.message);
    lightLogo = r.id;
    expect((await draftRow())!.logo_light).toBe(lightLogo);
    expect(await q("select content_type, width, height from public.brand_assets where id = $1", [lightLogo])).toEqual([
      { content_type: "image/png", width: 480, height: 160 },
    ]);
  });

  it("refuses a hostile SVG, a file that isn't an image and a variant that doesn't exist", async () => {
    const hostile = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(await uploadBrandLogo(logoForm("dark", hostile, "logo.svg", "image/svg+xml"))).toEqual({
      ok: false,
      reason: "invalid",
      message: "This SVG has scripts or links to other files. Export it again as a plain SVG, or upload a PNG.",
    });
    expect(await uploadBrandLogo(logoForm("dark", new TextEncoder().encode("%PDF-1.7"), "logo.png"))).toMatchObject({
      ok: false,
      message: "Upload a PNG or an SVG.",
    });
    expect(await uploadBrandLogo(logoForm("sepia", png(10, 10)))).toMatchObject({ ok: false, reason: "invalid" });
    expect((await draftRow())!.logo_dark).toBeNull();
  });

  it("publishes the draft once and logs what changed; an unchanged publish does nothing", async () => {
    expect(await publishBrandKit()).toMatchObject({ ok: true, changed: true });
    expect(await publishBrandKit()).toMatchObject({ ok: true, changed: false });
    const lines = await brandLines();
    expect(lines.map((l) => l.detail.changed)).toEqual([
      ["color", "font", "portal_address", "sender_name"],
      ["color", "font", "logo_light"],
    ]);
    expect((await brandKit()).published).toMatchObject({ color: "#1d4ed8", font: "libre_baskerville", logoLight: lightLogo });
  });

  it("publishes unsaved changes along with the draft", async () => {
    const draft = (await brandKit()).draft;
    const r = await publishBrandKit({ kit: { ...draft, senderName: "Marrow & Lisle" }, seen: draft });
    expect(r).toMatchObject({ ok: true, changed: true });
    expect((await brandKit()).published).toMatchObject({ senderName: "Marrow & Lisle" });
  });

  it("tells an attorney who can change the brand, and changes nothing", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    try {
      const view = await brandKit();
      expect(view).toMatchObject({ canEdit: false, roleLabel: "Attorney" });
      expect(await saveBrandDraft({ kit: { ...view.draft, color: "#0f766e" }, seen: view.draft })).toEqual(FORBIDDEN);
      expect(await uploadBrandLogo(logoForm("dark", png(10, 10)))).toEqual(FORBIDDEN);
      expect(await publishBrandKit({ kit: { ...view.draft, color: "#0f766e" }, seen: view.draft })).toEqual(FORBIDDEN);
      expect((await draftRow())!.color).toBe("#1d4ed8");
    } finally {
      viewer = { id: SEED.people.dana, role: "owner" };
    }
  });
});

describe("serving a logo", () => {
  it("serves the firm's own logo, sandboxed and cached for good", async () => {
    const res = await call(lightLogo);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png(480, 160));
  });

  it("is not found for another firm, a visitor, or an id that isn't one", async () => {
    viewer = { id: OTHER_OWNER, role: "owner" };
    try {
      expect((await call(lightLogo)).status).toBe(404);
      viewer = { id: "", role: "owner" };
      expect((await call(lightLogo)).status).toBe(404);
    } finally {
      viewer = { id: SEED.people.dana, role: "owner" };
    }
    expect((await call("not-a-uuid")).status).toBe(404);
    expect((await call("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("hands back the kit it published, with another admin's saved change in it", async () => {
    viewer = { id: SEED.people.dana, role: "owner" };
    const shown = (await brandKit()).draft;
    await q("update public.brand_kits set color = '#7c3aed' where workspace_id = $1 and stage = 'draft'", [SEED.firmId]);
    const r = await publishBrandKit({ kit: { ...shown, font: "eb_garamond" }, seen: shown });
    expect(r).toEqual({ ok: true, changed: true, kit: { ...shown, color: "#7c3aed", font: "eb_garamond" } });
  });

  it("offers a firm the nearest free address when another firm holds its suggestion, and lets it upload and publish", async () => {
    await q("insert into auth.users (id, email) values ($1, 'ines.brandt@brandtllp.example')", [THIRD_OWNER]);
    await q("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Brandt LLP', $2)", [THIRD_FIRM, THIRD_OWNER]);
    viewer = { id: THIRD_OWNER, role: "owner", firm: { id: THIRD_FIRM, name: "Brandt LLP" } };
    expect((await brandKit()).draft.portalAddress).toBe("brandt-2"); // Brandt Partners holds "brandt"
    expect(await uploadBrandLogo(logoForm("light", png(120, 40)))).toMatchObject({ ok: true, kit: { portalAddress: "brandt-2" } });
    expect(await publishBrandKit()).toMatchObject({ ok: true, changed: true, kit: { portalAddress: "brandt-2" } });
  });

  it("says only a firm has a brand, in a personal workspace, and stores nothing", async () => {
    const [personal] = await q<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [SEED.people.dana]);
    viewer = { id: SEED.people.dana, role: "owner", firm: { id: personal!.id, name: "Personal" } };
    expect((await brandKit()).isFirm).toBe(false);
    const notAFirm = { ok: false, reason: "forbidden", message: "Only a firm has a brand. Switch to your firm to change it." };
    expect(await saveBrandDraft({ kit: { ...DEFAULTS, color: "#0f766e" }, seen: DEFAULTS })).toEqual(notAFirm);
    expect(await publishBrandKit()).toEqual(notAFirm);
    expect(await q("select 1 from public.brand_kits where workspace_id = $1", [personal!.id])).toEqual([]);
  });
});
