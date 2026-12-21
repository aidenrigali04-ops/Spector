import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Images in documents (Task 19), end to end on this computer: an upload started, its bytes PUT to the local
 * store, checked and served through /api/docs/images/<id>; and another document's image made this one's. Against
 * a local Postgres with the real migrations and the seeded firm (Marrow & Lisle), where Priya is walled off the
 * Ridgeway acquisition.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});

const dir = mkdtempSync(join(tmpdir(), "spector-docs-images-"));
process.env.SPECTOR_DATA_DIR = dir;

const actions = await import("@/app/(paper)/(app)/docs/image-actions");
const docActions = await import("@/app/(paper)/(app)/docs/actions");
const { GET: READ } = await import("@/app/api/docs/images/[id]/route");
const STORAGE = await import("@/app/api/docs/images/storage/[...path]/route");
const { localImageFile } = await import("./image-store");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;

/** A 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const meta = (bytes: Buffer = PNG) => ({
  contentType: "image/png",
  bytes: bytes.byteLength,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  width: 1,
  height: 1,
});

let people: Record<"dana" | "sam" | "priya", MemberRow>;
let open: string; // a document on Bellhaven's open matter
let other: string; // another there
let secret: string; // one on the walled Ridgeway acquisition

const as = (who: keyof typeof people) => {
  member = people[who];
};

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;

/** The local storage route's answer to `method` on a signed link. */
async function storage(method: "GET" | "PUT", link: string, body?: Uint8Array) {
  const url = new URL(link, "http://localhost:3000");
  const path = url.pathname.replace("/api/docs/images/storage/", "").split("/");
  const request = new Request(url, { method, body: body ? new Uint8Array(body) : undefined });
  const ctx = { params: Promise.resolve({ path }) } as Parameters<typeof STORAGE.GET>[1];
  return method === "GET" ? STORAGE.GET(request, ctx) : STORAGE.PUT(request, ctx);
}

/** The read route's answer for image `id`, as the page's own image request (or another site's). */
function read(id: string, site: "same-origin" | "cross-site" = "same-origin") {
  const request = new Request(`http://localhost:3000/api/docs/images/${id}`, {
    headers: { "sec-fetch-site": site },
  });
  return READ(request, { params: Promise.resolve({ id }) } as Parameters<typeof READ>[1]);
}

/** An image uploaded into `doc` by whoever is signed in. */
async function uploaded(doc: string, bytes: Buffer = PNG): Promise<string> {
  const started = await actions.startImageUpload(doc, meta(bytes));
  if (!("id" in started)) throw new Error(`could not start: ${started.error}`);
  expect((await storage("PUT", started.uploadUrl, bytes)).status).toBe(200);
  expect(await actions.finishImageUpload(started.id)).toEqual({ ok: true });
  return started.id;
}

const insertDoc = async (client: string, matter: string, title: string) =>
  (
    await server<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id",
      [SEED.firmId, client, matter, title, dana],
    )
  )[0]!.id;

beforeAll(async () => {
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
  open = await insertDoc(bellhaven, contractDispute, "Bellhaven demand");
  other = await insertDoc(bellhaven, contractDispute, "Bellhaven chronology");
  secret = await insertDoc(ridgeway, ridgewayAcquisition, "Ridgeway SPA markup");
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
  vi.restoreAllMocks();
});

describe("uploading an image", () => {
  it("serves it once its bytes are in and checked, through a short-lived signed link", async () => {
    as("dana");
    const id = await uploaded(open);
    const answer = await read(id);
    expect(answer.status).toBe(302);
    expect(answer.headers.get("cache-control")).toMatch(/^private, max-age=\d+$/);
    const served = await storage("GET", answer.headers.get("location")!);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("isn't served before it's finished", async () => {
    as("dana");
    const started = await actions.startImageUpload(open, meta());
    if (!("id" in started)) throw new Error(started.error);
    expect((await read(started.id)).status).toBe(404);
  });

  it("throws away bytes that aren't what was started, and an upload that never came", async () => {
    as("dana");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const started = await actions.startImageUpload(open, meta());
    if (!("id" in started)) throw new Error(started.error);
    const wrong = Buffer.from(PNG);
    wrong[wrong.length - 1] = 0;
    await storage("PUT", started.uploadUrl, wrong);
    expect(await actions.finishImageUpload(started.id)).toEqual({ error: "invalid" });
    expect(await server("select 1 from public.document_images where id = $1", [started.id])).toEqual([]);
    expect(existsSync(localImageFile(process.env, `${SEED.firmId}/${open}/${started.id}.png`))).toBe(false);

    const never = await actions.startImageUpload(open, meta());
    if (!("id" in never)) throw new Error(never.error);
    expect(await actions.finishImageUpload(never.id)).toEqual({ error: "invalid" });
    expect(await server("select 1 from public.document_images where id = $1", [never.id])).toEqual([]);
  });

  it("takes only a file that is the kind it says, by its bytes", async () => {
    as("dana");
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
    const started = await actions.startImageUpload(open, meta(svg));
    if (!("id" in started)) throw new Error(started.error);
    await storage("PUT", started.uploadUrl, svg);
    expect(await actions.finishImageUpload(started.id)).toEqual({ error: "invalid" });
    expect(await actions.startImageUpload(open, { ...meta(), contentType: "image/svg+xml" })).toEqual({
      error: "invalid",
    });
    expect(await actions.startImageUpload(open, { ...meta(), bytes: 11 * 1024 * 1024 })).toEqual({
      error: "invalid",
    });
  });

  it("writes a file once: its signed link can't replace checked bytes", async () => {
    as("dana");
    const started = await actions.startImageUpload(open, meta());
    if (!("id" in started)) throw new Error(started.error);
    expect((await storage("PUT", started.uploadUrl, PNG)).status).toBe(200);
    expect((await storage("PUT", started.uploadUrl, PNG)).status).toBe(409);
  });

  it("refuses a link for another path, operation or a changed signature", async () => {
    as("dana");
    const started = await actions.startImageUpload(open, meta());
    if (!("id" in started)) throw new Error(started.error);
    const url = new URL(started.uploadUrl, "http://localhost:3000");
    expect((await storage("GET", started.uploadUrl)).status).toBe(404);
    url.searchParams.set("sig", "0".repeat(64));
    expect((await storage("PUT", url.pathname + url.search, PNG)).status).toBe(404);
    const elsewhere = started.uploadUrl.replace(open, other);
    expect((await storage("PUT", elsewhere, PNG)).status).toBe(404);
  });

  it("goes only into a document the person can read", async () => {
    as("priya");
    expect(await actions.startImageUpload(secret, meta())).toEqual({ error: "missing" });
    as("dana");
    expect(await actions.startImageUpload("not-an-id", meta())).toEqual({ error: "invalid" });
  });
});

describe("reading an image", () => {
  it("is for those who can read its document; anyone else, signed out or another site gets nothing", async () => {
    as("dana");
    const hidden = await uploaded(secret);
    expect((await read(hidden)).status).toBe(302);
    as("priya");
    expect((await read(hidden)).status).toBe(404);
    expect((await read("0badc0de-0000-4000-8000-000000000000")).status).toBe(404);
    member = null;
    expect((await read(hidden)).status).toBe(404);
    as("dana");
    expect((await read(hidden, "cross-site")).status).toBe(403);
  });
});

describe("another document's images", () => {
  it("are copied into this one, file and all; its own stay as they are", async () => {
    as("dana");
    const mine = await uploaded(open);
    as("sam");
    const result = await actions.resolveImages(other, [mine, mine]);
    if (!("ids" in result)) throw new Error(result.error);
    const copy = result.ids[mine]!;
    expect(copy).toMatch(/^[0-9a-f-]{36}$/);
    expect(copy).not.toBe(mine);
    const answer = await read(copy);
    expect(answer.status).toBe(302);
    const served = await storage("GET", answer.headers.get("location")!);
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);
    expect(await actions.resolveImages(other, [copy])).toEqual({ ids: { [copy]: copy } });
  });

  it("are left out when the person can't read them", async () => {
    as("dana");
    const hidden = await uploaded(secret);
    as("priya");
    expect(await actions.resolveImages(open, [hidden])).toEqual({ ids: { [hidden]: "missing" } });
    expect(await actions.resolveImages(open, ["nope"])).toEqual({ error: "invalid" });
  });
});

describe("File > Make a copy", () => {
  it("gives the copy its own images, file and all", async () => {
    as("dana");
    const image = await uploaded(other);
    const content = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Seal: " },
            { type: "image", attrs: { imageId: image, alt: "Seal", width: 1, height: 1 } },
          ],
        },
      ],
    };
    await server("update public.documents set content = $2::jsonb where id = $1", [other, JSON.stringify(content)]);
    as("sam");
    const made = await docActions.copyDocument(other);
    if (!("id" in made)) throw new Error(made.error);
    const [copied] = await server<{ content: typeof content }>("select content from public.documents where id = $1", [
      made.id,
    ]);
    const node = copied!.content.content[0]!.content[1] as { attrs: { imageId: string; alt: string } };
    expect(node.attrs.alt).toBe("Seal");
    expect(node.attrs.imageId).not.toBe(image);
    const [row] = await server<{ document_id: string; copied_from: string; ready: boolean }>(
      "select document_id, copied_from, ready_at is not null as ready from public.document_images where id = $1",
      [node.attrs.imageId],
    );
    expect(row).toEqual({ document_id: made.id, copied_from: image, ready: true });
    expect((await read(node.attrs.imageId)).status).toBe(302);
  });
});
