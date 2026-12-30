import { LEFT_OUT_HEADER, leftOutWords } from "@spector/core/docs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SAMPLE } from "./word/sample";

/**
 * File > Download through its route (/api/docs/[id]/download), against a local Postgres with the real migrations
 * and the seeded firm (Marrow & Lisle). Priya is walled off Ridgeway: a document behind that wall answers her as a
 * missing one does.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { GET } = await import("@/app/api/docs/[id]/download/route");

const { dana } = SEED.people;
const ORIGIN = "http://localhost:3000";
const MISSING = "0badc0de-0000-4000-8000-000000000000";

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};

async function newDoc(
  content: unknown,
  {
    title = "Lease",
    matter = SEED.matters.contractDispute as string,
    client = SEED.clients.bellhaven as string,
  }: { title?: string; matter?: string; client?: string } = {},
) {
  return (
    await db.asServer((q) =>
      q.query<{ id: string }>(
        `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, created_by)
         values ($1, $2, $3, $4, $5::jsonb, $6, $6) returning id`,
        [SEED.firmId, client, matter, title, JSON.stringify(content), dana],
      )
    )
  ).rows[0]!.id;
}

const download = async (id: string, format: string, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await GET(new Request(`${ORIGIN}/api/docs/${id}/download?format=${format}`, { headers }), {
    params: Promise.resolve({ id }),
  } as never);
  return res;
};

const documentXml = async (res: Response) =>
  strFromU8(unzipSync(new Uint8Array(await res.arrayBuffer()))["word/document.xml"]!);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-download-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    priya: (await memberOf(db, SEED.people.priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the download route", () => {
  it("answers a Word file named after the document, from its last save", async () => {
    const id = await newDoc(SAMPLE, { title: "Smith v. Jones — draft: 2" });
    as("dana");
    const res = await download(id, "docx");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename=\"Smith v. Jones  draft 2.docx\"; filename*=UTF-8''Smith%20v.%20Jones%20%E2%80%94%20draft%202.docx",
    );
    const xml = await documentXml(res);
    expect(xml).toContain("Definitions");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("<w:footnoteReference");
  });

  it("answers a PDF on the document's paper", async () => {
    const id = await newDoc(SAMPLE);
    as("dana");
    const res = await download(id, "pdf");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain('filename="Lease.pdf"');
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  }, 60_000);

  it("says what a PDF couldn't hold, and says nothing of a Word file that holds it", async () => {
    const id = await newDoc({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Between Dvořák and Bellhaven." }] },
        { type: "paragraph", content: [{ type: "image", attrs: { imageId: MISSING, alt: "Site plan" } }] },
      ],
    });
    as("dana");
    expect(leftOutWords((await download(id, "pdf")).headers.get(LEFT_OUT_HEADER), "pdf")).toBe(
      'The PDF can\'t show these characters, and has "?" in their place: ř. Download it as Word to keep them. One picture isn\'t in the PDF: the description is there instead.',
    );
    expect(leftOutWords((await download(id, "docx")).headers.get(LEFT_OUT_HEADER), "docx")).toBe(
      "One picture isn't in the Word file: the description is there instead.",
    );
    const whole = await newDoc(SAMPLE);
    expect((await download(whole, "pdf")).headers.get(LEFT_OUT_HEADER)).toBeNull();
  });

  it("leaves suggestions out, as if each were rejected", async () => {
    const by = { id: "s1", by: null, name: "Dana" };
    const id = await newDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Kept " },
            { type: "text", text: "inserted ", marks: [{ type: "insertion", attrs: by }] },
            { type: "text", text: "deleted", marks: [{ type: "deletion", attrs: by }] },
          ],
        },
      ],
    });
    as("dana");
    const xml = await documentXml(await download(id, "docx"));
    expect(xml).toContain("Kept ");
    expect(xml).toContain("deleted");
    expect(xml).not.toContain("inserted");
  });

  it("answers a document behind a wall, a missing one and one nobody asked for as not found", async () => {
    const walled = await newDoc(SAMPLE, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    as("priya");
    expect((await download(walled, "docx")).status).toBe(404);
    expect((await download(MISSING, "pdf")).status).toBe(404);
    expect((await download("not-an-id", "docx")).status).toBe(404);
    as("dana");
    expect((await download(walled, "docx")).status).toBe(200);
    as(null);
    const signedOut = await download(walled, "docx");
    expect(signedOut.status).toBe(404);
    expect(await signedOut.json()).toEqual({ error: "not_found" });
  });

  it("reads a document in the trash, until the trash lets it go", async () => {
    const id = await newDoc(SAMPLE);
    await db.asServer((q) =>
      q.query("update public.documents set deleted_at = now() - interval '2 days', deleted_by = $2 where id = $1", [id, dana]),
    );
    as("dana");
    expect((await download(id, "docx")).status).toBe(200);
    await db.asServer((q) =>
      q.query("update public.documents set deleted_at = now() - interval '31 days' where id = $1", [id]),
    );
    expect((await download(id, "docx")).status).toBe(404);
  });

  it("refuses another format, and another site", async () => {
    const id = await newDoc(SAMPLE);
    as("dana");
    const bad = await download(id, "rtf");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "bad_format" });
    expect((await download(id, "docx", { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await download(id, "docx", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
});
