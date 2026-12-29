import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A firm's published brand on what billing sends (M5, slice 7): the PDFs, the emails and the payment page, against a
 * local Postgres with the real migrations and the seeded firm.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", async (importActual) => ({ ...(await importActual<typeof import("next/server")>()), after: () => {} }));

const { requestRetainer } = await import("@/app/(paper)/(app)/invoices/retainers/actions");
const { sendInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { readLocalEmails } = await import("./email");
const { readInvoiceOn } = await import("./invoice");
const { payLinkToken } = await import("./pay-link");
const { GET: logoOf } = await import("@/app/(paper)/(pay)/pay/[token]/logo/route");
const { readPayPageLetterhead } = await import("./payments");
const { renderInvoicePdf } = await import("./pdf");
const { readRetainerOn } = await import("./retainers");

const { dana, sam } = SEED.people;
const firmId = SEED.firmId;
let dir: string;

/** A blue 120 by 30 PNG with see-through pixels, as a logo has. `broken`, its picture is cut short. */
function png(broken = false): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(120, 0);
  head.writeUInt32BE(30, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: 120 }, (_, x) => Buffer.from([29, 78, 216, x < 60 ? 255 : 128]))]);
  const picture = deflateSync(Buffer.concat(Array.from({ length: 30 }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", broken ? picture.subarray(0, 12) : picture),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="30"><rect width="120" height="30"/></svg>');

/** Saves the firm's kit at one stage, as Settings, Brand does. */
async function brand(stage: "draft" | "published", { logo, replyTo = "" }: { logo?: { type: string; bytes: Buffer }; replyTo?: string } = {}) {
  await db.asMember(dana, async (q) => {
    const id = logo
      ? (await q.query<{ id: string }>("insert into public.brand_assets (workspace_id, content_type, bytes, width, height, created_by) values ($1, $2, $3, 120, 30, $4) returning id", [firmId, logo.type, logo.bytes, dana])).rows[0]!.id
      : null;
    await q.query(
      `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, reply_to, footer_contact, logo_light)
       values ($1, $2, '#0f766e', 'libre_baskerville', 'marrow-lisle', 'Marrow & Lisle Billing', $3, E'400 Elm Street\nSpringfield <main>', $4)
       on conflict (workspace_id, stage) do update set reply_to = excluded.reply_to, logo_light = excluded.logo_light`,
      [firmId, stage, replyTo, id],
    );
  });
}

async function invoice(): Promise<string> {
  return db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: 125000 }]),
    ]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
    return d.id;
  });
}

/** A PDF breaks a line of words where it likes. */
const ADDRESS = /400\s+Elm\s+Street/;

/** What a PDF writes, line by line, and how many pictures it holds. */
function read(pdf: Buffer): { words: string; pictures: number } {
  const words: string[] = [];
  const raw = pdf.toString("latin1");
  for (const m of raw.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)) {
    const from = m.index + m[0].length;
    let page: string;
    try {
      page = inflateSync(pdf.subarray(from, from + Number(m[1]))).toString("latin1");
    } catch {
      continue;
    }
    for (const t of page.matchAll(/\[((?:<[0-9a-f]*>|[\s\d.-]+)*)\]\s*TJ/gi))
      words.push([...t[1]!.matchAll(/<([0-9a-f]*)>/gi)].map((h) => Buffer.from(h[1]!, "hex").toString("latin1")).join(""));
  }
  return { words: words.join("\n"), pictures: (raw.match(/\/Subtype \/Image/g) ?? []).length };
}
const logo = (token: string) => logoOf(new Request("http://spector.test"), { params: Promise.resolve({ token }) });
const drawn = async (id: string) => read(await db.asMember(dana, async (q) => renderInvoicePdf(q, (await readInvoiceOn(q, firmId, id))!)));
const mail = async (id: string) => {
  expect(await sendInvoice(id, "")).toMatchObject({ ok: true, sent: true });
  const number = (await db.asServer((q) => q.query<{ number: string }>("select number from public.invoices where id = $1", [id]))).rows[0]!.number;
  return readLocalEmails().find((m) => m.subject.includes(number))!;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-letterhead-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  member = (await memberOf(db, dana, firmId))!;
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => db.asServer((q) => q.query("delete from public.brand_kits where workspace_id = $1", [firmId])));

describe("a firm's letterhead", () => {
  it("is nowhere before the firm publishes a brand, and a draft of one shows nowhere", async () => {
    await brand("draft", { logo: { type: "image/png", bytes: png() }, replyTo: "office@marrowlisle.example" });
    const id = await invoice();
    expect((await db.asMember(dana, (q) => readInvoiceOn(q, firmId, id)))!.firm.letterhead).toBeNull();
    const pdf = await drawn(id);
    expect(pdf.words).toContain("Marrow & Lisle LLP");
    expect(pdf.words).not.toMatch(ADDRESS);
    expect(pdf.pictures).toBe(0);
    const sent = await mail(id);
    expect(sent.from.name).toBe("Marrow & Lisle LLP");
    expect(sent.replyTo).toBe(member!.email);
    expect(sent.html).toContain("background:#1f4fd8");
    expect(sent.text).not.toContain("400 Elm Street");
    expect(await readPayPageLetterhead(payLinkToken(id))).toBeNull();
    expect((await logo(payLinkToken(id))).status).toBe(404);
  });

  it("puts the logo, color and contact lines on the PDF, the email and the payment page", async () => {
    await brand("published", { logo: { type: "image/png", bytes: png() }, replyTo: "office@marrowlisle.example" });
    const id = await invoice();
    const pdf = await drawn(id);
    expect(pdf.words).toMatch(ADDRESS);
    expect(pdf.pictures).toBeGreaterThan(0);
    const sent = await mail(id);
    expect(sent).toMatchObject({ from: { name: "Marrow & Lisle Billing" }, replyTo: "office@marrowlisle.example" });
    expect(sent.attachments).toMatchObject([{ filename: "logo.png", bytes: png().length, cid: "letterhead@spector" }, { filename: expect.stringMatching(/^Invoice .*\.pdf$/) }]);
    expect(sent.html).toContain('<img src="cid:letterhead@spector" alt="Marrow &amp; Lisle LLP" width="120" height="30"');
    expect(sent.html).toContain("background:#0f766e");
    expect(sent.html).toContain("Marrow &amp; Lisle LLP<br>400 Elm Street<br>Springfield &lt;main&gt;");
    expect(sent.text).toContain("Marrow & Lisle LLP\n400 Elm Street\nSpringfield <main>");
    expect(await readPayPageLetterhead(payLinkToken(id))).toMatchObject({ color: "#0f766e", font: "libre_baskerville", contact: "400 Elm Street\nSpringfield <main>" });
    const served = await logo(payLinkToken(id));
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await served.arrayBuffer()).equals(png())).toBe(true);
    // A link that isn't one has no page, and no logo.
    expect((await logo("x".repeat(43))).status).toBe(404);
    expect((await logo("not-a-link")).status).toBe(404);
  });

  it("is on a retainer request's email and page too", async () => {
    await brand("published", { logo: { type: "image/png", bytes: png() } });
    const asked = await requestRetainer({
      matterId: SEED.matters.contractDispute,
      key: crypto.randomUUID(),
      amountCents: 500_000,
      dueOn: (await db.asServer((q) => q.query<{ d: string }>("select (private.billing_today($1) + 14)::text as d", [firmId]))).rows[0]!.d,
      note: "",
      to: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }],
    });
    expect(asked).toMatchObject({ ok: true, sent: true });
    if (!asked.ok) return;
    const token = asked.path.split("/").pop()!;
    expect((await readPayPageLetterhead(token))?.senderName).toBe("Marrow & Lisle Billing");
    const sent = readLocalEmails().find((m) => m.kind === "retainer")!;
    // With no address of the firm's own, replies go to who asked.
    expect(sent).toMatchObject({ from: { name: "Marrow & Lisle Billing" }, replyTo: member!.email, attachments: [{ cid: "letterhead@spector" }] });
    const id = (await db.asServer((q) => q.query<{ id: string }>("select id::text from public.retainer_requests order by created_at desc limit 1"))).rows[0]!.id;
    expect((await db.asMember(dana, (q) => readRetainerOn(q, firmId, id)))!.letterhead?.contact).toContain("400 Elm Street");
  });

  it("has the firm's name in the firm's color where an SVG logo can't be drawn, and the SVG on the payment page", async () => {
    await brand("published", { logo: { type: "image/svg+xml", bytes: SVG } });
    const id = await invoice();
    const pdf = await drawn(id);
    expect(pdf.words).toMatch(/^Marrow & Lisle LLP$/m);
    expect(pdf.pictures).toBe(0);
    const sent = await mail(id);
    expect(sent.attachments).toHaveLength(1);
    expect(sent.html).toContain('font-weight:bold;color:#0f766e">Marrow &amp; Lisle LLP</p>');
    const served = await logo(payLinkToken(id));
    expect(served.headers.get("content-type")).toBe("image/svg+xml");
    expect(served.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("never stops a bill: a logo that can't be read leaves the firm's name", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    await brand("published", { logo: { type: "image/png", bytes: png(true) } });
    const id = await invoice();
    const pdf = await drawn(id);
    expect(pdf.words).toMatch(/^Marrow & Lisle LLP$/m);
    expect(pdf.pictures).toBe(0);
    expect((await mail(id)).attachments.at(-1)!.bytes).toBeGreaterThan(1000);
    said.mockRestore();
  });

  it("reads the same for a member who can't change the brand", async () => {
    await brand("published");
    const id = await invoice();
    const seen = await db.asMember(sam, (q) => readInvoiceOn(q, firmId, id));
    expect(seen!.firm.letterhead).toMatchObject({ color: "#0f766e", logo: null });
  });
});
