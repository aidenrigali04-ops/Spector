import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_PAGE_SETUP, numberDocument, type DocJSON } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { exportModel } from "./word/model";
import { SAMPLE } from "./word/sample";
import { writeDocx } from "./word/write-docx";

/**
 * Open > Upload through its route (/api/docs/import), against a local Postgres with the real migrations and the
 * seeded firm (Marrow & Lisle). Priya is walled off Ridgeway: she can't file a new document there.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { POST } = await import("@/app/api/docs/import/route");

const ORIGIN = "http://localhost:3000";
const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};

let sample: Uint8Array;

async function upload(
  file: { name: string; bytes: Uint8Array } | null,
  filing: { clientId?: string; matterId?: string } = { clientId: SEED.clients.bellhaven, matterId: SEED.matters.contractDispute },
  headers: Record<string, string> = { origin: ORIGIN },
) {
  const form = new FormData();
  if (file) form.set("file", new File([file.bytes as BlobPart], file.name, { type: WORD }));
  if (filing.clientId) form.set("clientId", filing.clientId);
  if (filing.matterId) form.set("matterId", filing.matterId);
  const res = await POST(new Request(`${ORIGIN}/api/docs/import`, { method: "POST", body: form, headers }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Record<string, unknown> };
}

const stored = async (id: string) =>
  (
    await db.asServer((q) =>
      q.query<{ title: string; content: DocJSON; revision: number; page_setup: unknown; body_text: string; matter_id: string }>(
        "select title, content, revision, page_setup, body_text, matter_id from public.documents where id = $1",
        [id],
      ),
    )
  ).rows[0];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-import-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, SEED.people.dana, SEED.firmId))!,
    priya: (await memberOf(db, SEED.people.priya, SEED.firmId))!,
  };
  const setup = { ...DEFAULT_PAGE_SETUP, size: "a4" as const, margins: { top: 1, right: 1.25, bottom: 1, left: 1.25 } };
  sample = await writeDocx(exportModel({ title: "Sample", content: SAMPLE, pageSetup: setup }), () => undefined);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the upload route", () => {
  it("makes a new document from a Word file: named after it, filed where chosen, its text and paper kept", async () => {
    as("dana");
    const res = await upload({ name: "Master services agreement.docx", bytes: sample });
    expect(res.status).toBe(200);
    expect(res.cache).toBe("private, no-store");
    expect(res.body.left).toEqual([]);
    const doc = await stored(res.body.id as string);
    expect(doc).toMatchObject({ title: "Master services agreement", revision: 1, matter_id: SEED.matters.contractDispute });
    expect(doc!.page_setup).toEqual({ size: "a4", orientation: "portrait", margins: { top: 1, right: 1.25, bottom: 1, left: 1.25 }, pageless: false });
    expect(numberDocument(doc!.content).map((b) => b.label)).toEqual(numberDocument(SAMPLE).map((b) => b.label));
    expect(doc!.body_text).toContain("Services means the work in Schedule A.");
  });

  it("refuses a filing the person can't make, as File > New does", async () => {
    as("priya");
    const res = await upload({ name: "Lease.docx", bytes: sample }, { clientId: SEED.clients.ridgeway, matterId: SEED.matters.ridgewayAcquisition });
    expect(res).toMatchObject({ status: 400, body: { error: "invalid_filing" } });
    expect((await upload({ name: "Lease.docx", bytes: sample }, {})).body).toEqual({ error: "invalid_filing" });
  });

  it("says why it refuses a file that isn't a Word file Docs can read", async () => {
    as("dana");
    expect((await upload({ name: "Old.doc", bytes: sample })).body).toEqual({
      error: "invalid_file",
      message: "That's an older Word file (.doc). Save it as .docx in Word, then upload it.",
    });
    expect((await upload(null)).status).toBe(400);
    const broken = await upload({ name: "Broken.docx", bytes: new TextEncoder().encode("not a zip") });
    expect(broken.status).toBe(422);
    expect(broken.body.message).toMatch(/couldn't be opened as a Word document/);
  });

  it("answers nobody signed in, another site and a body that isn't a form", async () => {
    as(null);
    expect((await upload({ name: "Lease.docx", bytes: sample })).status).toBe(404);
    as("dana");
    expect((await upload({ name: "Lease.docx", bytes: sample }, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    const res = await POST(
      new Request(`${ORIGIN}/api/docs/import`, { method: "POST", body: "{}", headers: { origin: ORIGIN, "content-type": "application/json" } }),
    );
    expect(res.status).toBe(415);
  });
});
