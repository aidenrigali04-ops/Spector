import { createHash } from "node:crypto";
import { contrast, readableShade } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, type TestPg, type TestTx, createTestDb, createUser } from "./harness";

// Two synthetic firms. Every name and address is invented.
const RACHEL = "00000000-0000-4000-8000-0000000000b1"; // Hale & Ortiz: owner
const MARCUS = "00000000-0000-4000-8000-0000000000b2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000b3"; // attorney
const OWEN = "00000000-0000-4000-8000-0000000000b4"; // Brandt Partners: owner

let db: TestPg;
let firm: string;
let other: string;
let ownLogo: string;
let otherLogo: string;

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000100000001008060000001ff3ff61", "hex");

const KIT_COLUMNS = "color, font, portal_address, sender_name, reply_to, footer_contact, privacy_url, logo_light, logo_dark";
const DRAFT = "select * from public.brand_kits where workspace_id = $1 and stage = 'draft'";
const PUBLISH = `insert into public.brand_kits (workspace_id, stage, ${KIT_COLUMNS})
  select workspace_id, 'published', ${KIT_COLUMNS} from public.brand_kits where workspace_id = $1 and stage = 'draft'
  on conflict (workspace_id, stage) do update set
    color = excluded.color, font = excluded.font, portal_address = excluded.portal_address,
    sender_name = excluded.sender_name, reply_to = excluded.reply_to, footer_contact = excluded.footer_contact,
    privacy_url = excluded.privacy_url, logo_light = excluded.logo_light, logo_dark = excluded.logo_dark`;

/** The brand lines written in this transaction (asUser rolls its own back). */
async function brandLines(tx: TestTx) {
  const r = await tx.query<{ action: string; summary: string; detail: { changed: string[] } }>(
    `select action, summary, detail from public.audit_events
     where workspace_id = $1 and action like 'brand.%' and at >= now() order by at, id`,
    [firm],
  );
  return r.rows;
}

async function insertFirm(owner: string, name: string): Promise<string> {
  return (
    await db.query<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', $2, $1) returning id",
      [owner, name],
    )
  ).rows[0]!.id;
}

async function insertAsset(ws: string, by: string): Promise<string> {
  return (
    await db.query<{ id: string }>(
      "insert into public.brand_assets (workspace_id, content_type, bytes, width, height, created_by) values ($1, 'image/png', $2, 16, 16, $3) returning id",
      [ws, PNG, by],
    )
  ).rows[0]!.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OWEN, "owen.brandt@brandtpartners.example");
  firm = await insertFirm(RACHEL, "Hale & Ortiz LLP");
  other = await insertFirm(OWEN, "Brandt Partners");
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')",
    [firm, MARCUS, PRIYA],
  );
  ownLogo = await insertAsset(firm, RACHEL);
  otherLogo = await insertAsset(other, OWEN);
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'draft', '#2457f5', 'instrument_sans', 'hale-ortiz', 'Hale & Ortiz LLP', $2)`,
    [firm, RACHEL],
  );
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'draft', '#0f766e', 'inter', 'brandt', 'Brandt Partners', $2),
            ($1, 'published', '#0f766e', 'inter', 'brandt-partners', 'Brandt Partners', $2)`,
    [other, OWEN],
  );
}, 120_000);

describe("the brand kit", () => {
  it("everyone at the firm reads the draft; another firm reads nothing", async () => {
    for (const who of [RACHEL, MARCUS, PRIYA]) {
      const r = await asUser(db, who, (tx) => tx.query(DRAFT, [firm]));
      expect(r.rows).toHaveLength(1);
    }
    const theirs = await asUser(db, OWEN, (tx) => tx.query("select * from public.brand_kits where workspace_id = $1", [firm]));
    expect(theirs.rows).toHaveLength(0);
  });

  it("an admin changes the draft and is stamped as its editor", async () => {
    const row = await asUser(db, MARCUS, async (tx) => {
      await tx.query(
        `update public.brand_kits set color = '#1d4ed8', font = 'libre_baskerville', reply_to = 'office@haleortiz.example',
           footer_contact = E'12 Hudson Street\\n(212) 555-0142', privacy_url = 'https://haleortiz.example/privacy',
           logo_light = $2, updated_by = $3
         where workspace_id = $1 and stage = 'draft'`,
        [firm, ownLogo, RACHEL],
      );
      return (await tx.query<{ color: string; font: string; logo_light: string; updated_by: string }>(DRAFT, [firm])).rows[0]!;
    });
    expect(row).toMatchObject({ color: "#1d4ed8", font: "libre_baskerville", logo_light: ownLogo, updated_by: MARCUS });
  });

  it("an attorney can neither change the kit nor add one", async () => {
    const changed = await asUser(db, PRIYA, (tx) =>
      tx.query("update public.brand_kits set color = '#1d4ed8' where workspace_id = $1", [firm]),
    );
    expect(changed.affectedRows ?? 0).toBe(0);
    await expect(asUser(db, PRIYA, (tx) => tx.query(PUBLISH, [firm]))).rejects.toThrow(/row-level security/);
  });

  it("refuses each value outside the kit's rules", async () => {
    const bad: [string, unknown][] = [
      ["color", "#FFD400"],
      ["color", "#ffd400"],
      ["color", "#ffffff"],
      ["font", "comic_sans"],
      ["portal_address", "API"],
      ["portal_address", "api"],
      ["portal_address", "-hale"],
      ["portal_address", "hale--ortiz"],
      ["portal_address", "ab"],
      ["portal_address", "a".repeat(41)],
      ["sender_name", ""],
      ["sender_name", " Hale"],
      ["sender_name", "𝔐".repeat(81)],
      ["reply_to", "office"],
      ["footer_contact", "1\n2\n3\n4\n5"],
      ["footer_contact", "a".repeat(301)],
      ["privacy_url", "http://haleortiz.example/privacy"],
    ];
    for (const [column, value] of bad) {
      await expect(
        db.query(`update public.brand_kits set ${column} = $2 where workspace_id = $1 and stage = 'draft'`, [firm, value]),
        `${column} = ${String(value)}`,
      ).rejects.toThrow(/violates/);
    }
    await db.query("update public.brand_kits set sender_name = $2 where workspace_id = $1 and stage = 'draft'", [firm, "𝔐".repeat(80)]);
  });

  it("judges contrast exactly as the app does", async () => {
    const samples = ["#2457f5", "#1d4ed8", "#0f766e", "#e11d48", "#767676", "#777777", "#ffd400", "#a3c4ff", "#00c2a8"];
    for (const c of [...samples, ...samples.map(readableShade)]) {
      const r = await db.query<{ ok: boolean }>("select private.reads_on_white($1) as ok", [c]);
      expect(r.rows[0]!.ok, c).toBe(contrast(c, "#ffffff") >= 4.5);
    }
  });

  it("keeps a portal address another firm holds, in its draft or its published kit", async () => {
    for (const taken of ["brandt", "brandt-partners"]) {
      await expect(
        asUser(db, MARCUS, (tx) =>
          tx.query("update public.brand_kits set portal_address = $2 where workspace_id = $1 and stage = 'draft'", [firm, taken]),
        ),
      ).rejects.toThrow(/portal address taken/);
    }
    const ok = await asUser(db, MARCUS, (tx) =>
      tx.query("update public.brand_kits set portal_address = 'hale-ortiz-law' where workspace_id = $1 and stage = 'draft'", [firm]),
    );
    expect(ok.affectedRows).toBe(1);
  });

  it("offers the nearest free portal address, never one another firm holds", async () => {
    const free = (who: string, ws: string, base: string) =>
      asUser(db, who, async (tx) => (await tx.query<{ a: string }>("select private.free_portal_address($1, $2) as a", [ws, base])).rows[0]!.a);
    expect(await free(MARCUS, firm, "hale-ortiz")).toBe("hale-ortiz"); // the firm's own
    expect(await free(MARCUS, firm, "brandt")).toBe("brandt-2");
    expect(await free(MARCUS, firm, "brandt-partners")).toBe("brandt-partners-2");
    expect(await free(MARCUS, firm, "free-address")).toBe("free-address");
    // The same from the other side.
    expect(await free(OWEN, other, "hale-ortiz")).toBe("hale-ortiz-2");
    // Only for a firm the asker belongs to.
    await expect(free(OWEN, firm, "brandt")).rejects.toThrow(/not a member/);
  });

  it("takes only the firm's own logos", async () => {
    await expect(
      asUser(db, MARCUS, (tx) =>
        tx.query("update public.brand_kits set logo_dark = $2 where workspace_id = $1 and stage = 'draft'", [firm, otherLogo]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("has no kit for a personal workspace", async () => {
    const personal = (
      await db.query<{ id: string }>("select id from public.workspaces where created_by = $1 and kind = 'personal'", [RACHEL])
    ).rows[0]!.id;
    await expect(
      db.query(
        `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name)
         values ($1, 'draft', '#2457f5', 'inter', 'rachel-lee', 'Rachel Lee')`,
        [personal],
      ),
    ).rejects.toThrow(/only a firm has a brand kit/);
  });

  it("logs each publish with what changed, and nothing for a draft or an unchanged publish", async () => {
    const lines = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.brand_kits set font = 'eb_garamond' where workspace_id = $1 and stage = 'draft'", [firm]);
      const afterDraft = (await brandLines(tx)).length;
      await tx.query(PUBLISH, [firm]);
      await tx.query("update public.brand_kits set color = '#0f766e', logo_light = $2 where workspace_id = $1 and stage = 'draft'", [
        firm,
        ownLogo,
      ]);
      await tx.query(PUBLISH, [firm]);
      await tx.query(PUBLISH, [firm]);
      return { afterDraft, all: await brandLines(tx) };
    });
    expect(lines.afterDraft).toBe(0);
    expect(lines.all.map((l) => [l.action, l.summary])).toEqual([
      ["brand.published", "Published the brand kit"],
      ["brand.published", "Published the brand kit"],
    ]);
    expect(lines.all[0]!.detail.changed).toEqual(["color", "font", "portal_address", "sender_name"]);
    expect(lines.all[1]!.detail.changed).toEqual(["color", "logo_light"]);
  });
});

describe("brand logos", () => {
  it("an admin adds one, hashed from its own bytes", async () => {
    const row = await asUser(db, MARCUS, async (tx) =>
      (
        await tx.query<{ sha256: string; created_by: string }>(
          "insert into public.brand_assets (workspace_id, content_type, bytes, created_by) values ($1, 'image/svg+xml', $2, $3) returning sha256, created_by",
          [firm, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), RACHEL],
        )
      ).rows[0]!,
    );
    expect(row.sha256).toBe(createHash("sha256").update('<svg xmlns="http://www.w3.org/2000/svg"/>').digest("hex"));
    expect(row.created_by).toBe(MARCUS);
  });

  it("an attorney can't add one", async () => {
    await expect(
      asUser(db, PRIYA, (tx) =>
        tx.query("insert into public.brand_assets (workspace_id, content_type, bytes) values ($1, 'image/png', $2)", [firm, PNG]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("can't be changed or removed once stored", async () => {
    await expect(
      asUser(db, MARCUS, (tx) => tx.query("update public.brand_assets set width = 32 where id = $1", [ownLogo])),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, MARCUS, (tx) => tx.query("delete from public.brand_assets where id = $1", [ownLogo]))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("refuses another type, an empty file and one over 512 KB", async () => {
    for (const [type, bytes] of [
      ["image/gif", PNG],
      ["image/png", Buffer.alloc(0)],
      ["image/png", Buffer.alloc(524_289, 1)],
    ] as const) {
      await expect(
        db.query("insert into public.brand_assets (workspace_id, content_type, bytes) values ($1, $2, $3)", [firm, type, bytes]),
      ).rejects.toThrow(/violates/);
    }
  });

  it("another firm reads none of them, and an anonymous visitor reads nothing", async () => {
    const theirs = await asUser(db, OWEN, (tx) => tx.query("select id from public.brand_assets where workspace_id = $1", [firm]));
    expect(theirs.rows).toHaveLength(0);
    await expect(asAnon(db, (tx) => tx.query("select id from public.brand_assets"))).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (tx) => tx.query("select workspace_id from public.brand_kits"))).rejects.toThrow(/permission denied/);
  });
});
