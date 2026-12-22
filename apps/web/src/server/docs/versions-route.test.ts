import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DOC_SCHEMA } from "@spector/core/docs";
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
 * A document's version history through its routes (/api/docs/[id]/versions and /versions/[version]), against a
 * local Postgres with the real migrations and the seeded firm (Marrow & Lisle). Priya is walled off Ridgeway: a
 * document behind that wall, and its versions, answer her as missing ones do.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { GET, POST } = await import("@/app/api/docs/[id]/versions/route");
const { GET: ONE } = await import("@/app/api/docs/[id]/versions/[version]/route");
const { saveDocumentText } = await import("./save");

const { dana } = SEED.people;
const ORIGIN = "http://localhost:3000";
const PRIVATE = "private, no-store";
const MISSING = "0badc0de-0000-4000-8000-000000000000";

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};

const text = (t: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
});

async function newDoc(
  matter: string = SEED.matters.contractDispute,
  client: string = SEED.clients.bellhaven,
) {
  return (
    await db.asServer((q) =>
      q.query<{ id: string }>(
        "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Lease', $4, $4) returning id",
        [SEED.firmId, client, matter, dana],
      ),
    )
  ).rows[0]!.id;
}

let revisions = new Map<string, number>();
async function save(id: string, words: string) {
  const revision = revisions.get(id) ?? 0;
  const answer = await saveDocumentText(
    id,
    { schema: DOC_SCHEMA, revision, attempt: randomUUID(), content: text(words) },
    member!,
  );
  expect(answer).toEqual({ revision: revision + 1 });
  revisions.set(id, revision + 1);
}

interface Version {
  id: string;
  name: string | null;
  authorName: string | null;
  title: string;
  content?: unknown;
}

const list = async (id: string, headers: Record<string, string> = {}) => {
  const res = await GET(
    new Request(`${ORIGIN}/api/docs/${id}/versions`, { headers: { origin: ORIGIN, ...headers } }),
    {
      params: Promise.resolve({ id }),
    } as never,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as { versions?: Version[]; error?: string },
  };
};

const one = async (id: string, version: string) => {
  const res = await ONE(
    new Request(`${ORIGIN}/api/docs/${id}/versions/${version}`, { headers: { origin: ORIGIN } }),
    {
      params: Promise.resolve({ id, version }),
    } as never,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as { version?: Version; error?: string },
  };
};

const change = async (id: string, body: unknown, headers: Record<string, string> = {}) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/docs/${id}/versions`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  return {
    status: res.status,
    body: (await res.json()) as { versions?: Version[]; named?: string; error?: string },
  };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-versions-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, SEED.people.sam, SEED.firmId))!,
    priya: (await memberOf(db, SEED.people.priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
  revisions = new Map();
});

describe("the versions route", () => {
  it("lists each stretch of editing newest first, names the current text, and reads one version's text", async () => {
    const id = await newDoc();
    as("dana");
    await save(id, "Dana's draft.");
    await save(id, "Dana's second draft.");
    as("sam");
    await save(id, "Sam's edits.");
    const listed = await list(id);
    expect(listed.status).toBe(200);
    expect(listed.cache).toBe(PRIVATE);
    expect(listed.body.versions!.map((v) => [v.authorName, v.name])).toEqual([
      ["Sam Reyes", null],
      ["Dana Okafor", null],
      [null, null],
    ]);

    const named = await change(id, { op: "name_current", name: "  Sent to client " });
    expect(named.status).toBe(200);
    expect(named.body.named).toBe(listed.body.versions![0]!.id);
    expect(named.body.versions![0]!.name).toBe("Sent to client");

    const dana2 = listed.body.versions![1]!.id;
    const read = await one(id, dana2);
    expect(read).toMatchObject({
      status: 200,
      cache: PRIVATE,
      body: {
        version: { id: dana2, authorName: "Dana Okafor", content: text("Dana's second draft.") },
      },
    });

    // Renaming, then taking the name off.
    expect(
      (await change(id, { op: "name", version: dana2, name: "First pass" })).body.versions![1]!
        .name,
    ).toBe("First pass");
    expect(
      (await change(id, { op: "name", version: dana2, name: "" })).body.versions![1]!.name,
    ).toBeNull();
  });

  it("seals the newest version before a restore, so the restore is a version of its own", async () => {
    const id = await newDoc();
    as("dana");
    await save(id, "Before the restore.");
    const [newest] = (await list(id)).body.versions!;
    expect(await change(id, { op: "seal" })).toMatchObject({
      status: 200,
      body: { named: newest!.id },
    });
    await save(id, "Restored text.");
    expect((await list(id)).body.versions!.map((v) => v.authorName)).toEqual([
      "Dana Okafor",
      "Dana Okafor",
      null,
    ]);
  });

  it("answers a walled document, another document's version, or nobody signed in as missing", async () => {
    const secret = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    const open = await newDoc();
    as("dana");
    const [secretVersion] = (await list(secret)).body.versions!;
    as("priya");
    expect(await list(secret)).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect(await one(secret, secretVersion!.id)).toMatchObject({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await change(secret, { op: "name_current", name: "Mine" })).toMatchObject({
      status: 404,
      body: { error: "not_found" },
    });
    // A version of the walled document, named through one she can open, is still missing.
    expect(
      await change(open, { op: "name", version: secretVersion!.id, name: "Mine" }),
    ).toMatchObject({ status: 404 });
    expect(await one(open, secretVersion!.id)).toMatchObject({ status: 404 });
    expect(await list(MISSING)).toMatchObject({ status: 404 });
    expect(await list("not-a-uuid")).toMatchObject({ status: 404 });
    as(null);
    expect(await list(open)).toMatchObject({ status: 404 });
  });

  it("refuses a name too long or empty, another site, or a body that isn't JSON; the trash keeps versions to read", async () => {
    const id = await newDoc();
    as("dana");
    expect(await change(id, { op: "name_current", name: "x".repeat(101) })).toMatchObject({
      status: 400,
      body: { error: "invalid" },
    });
    expect(await change(id, { op: "name_current", name: "   " })).toMatchObject({ status: 400 });
    expect(await change(id, "{not json")).toMatchObject({ status: 400 });
    expect(
      await change(id, { op: "name_current", name: "Ok" }, { origin: "https://elsewhere.example" }),
    ).toMatchObject({ status: 403 });
    expect(await change(id, "x".repeat(20_000))).toMatchObject({ status: 413 });
    const plain = await POST(
      new Request(`${ORIGIN}/api/docs/${id}/versions`, {
        method: "POST",
        body: "{}",
        headers: { "content-type": "text/plain", origin: ORIGIN },
      }),
      { params: Promise.resolve({ id }) } as never,
    );
    expect(plain.status).toBe(415);

    await db.asServer((q) =>
      q.query("update public.documents set deleted_at = now(), deleted_by = $2 where id = $1", [
        id,
        dana,
      ]),
    );
    expect((await list(id)).body.versions).toHaveLength(1);
    expect(await change(id, { op: "name_current", name: "Late" })).toMatchObject({
      status: 410,
      body: { error: "removed" },
    });
  });
});
