import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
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
import { DOC_SCHEMA } from "@spector/core/docs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A document's lease through its route (/api/docs/[id]/lock), and a save refused while someone else holds it,
 * against a local Postgres with the real migrations and the seeded firm (Marrow & Lisle). Priya is walled off
 * Ridgeway: a document behind that wall answers her as a missing one does.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { POST: LOCK } = await import("@/app/api/docs/[id]/lock/route");
const { POST: SAVE } = await import("@/app/api/docs/[id]/save/route");

const { dana, sam, priya } = SEED.people;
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
        "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Lease spec', $4, $4) returning id",
        [SEED.firmId, client, matter, dana],
      ),
    )
  ).rows[0]!.id;
}

const lock = async (id: string, body: unknown, headers: Record<string, string> = {}) => {
  const res = await LOCK(
    new Request(`${ORIGIN}/api/docs/${id}/lock`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as Record<string, unknown>,
  };
};

const save = async (id: string, revision: number, content: unknown) => {
  const res = await SAVE(
    new (await import("next/server")).NextRequest(`${ORIGIN}/api/docs/${id}/save`, {
      method: "POST",
      body: JSON.stringify({ schema: DOC_SCHEMA, revision, attempt: randomUUID(), content }),
      headers: { "content-type": "application/json", origin: ORIGIN },
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, body: (await res.json()) as unknown };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-locks-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
  vi.restoreAllMocks();
});

describe("the lease route", () => {
  it("Dana takes the lease; Sam reads who holds it, asks, and Dana hands over: the lease and the newest text are Sam's", async () => {
    const id = await newDoc();
    as("dana");
    expect(await lock(id, { op: "acquire" })).toEqual({
      status: 200,
      cache: PRIVATE,
      body: { lock: { kind: "held", asks: [] } },
    });
    expect((await save(id, 0, text("Dana's draft"))).status).toBe(200);

    as("sam");
    expect((await lock(id, { op: "acquire" })).body).toEqual({
      lock: { kind: "other", holder: "Dana Okafor", since: expect.any(String), asking: false },
    });
    // Sam's save is refused while Dana edits, naming her.
    expect(await save(id, 1, text("Sam's words"))).toEqual({
      status: 423,
      body: { locked: { holder_name: "Dana Okafor" } },
    });
    expect((await lock(id, { op: "ask" })).body).toMatchObject({
      lock: { kind: "other", holder: "Dana Okafor", asking: true },
    });

    as("dana");
    const held = (await lock(id, { op: "check" })).body.lock as {
      kind: string;
      asks: { id: string; name: string }[];
    };
    expect(held).toEqual({ kind: "held", asks: [{ id: expect.any(String), name: "Sam Reyes" }] });
    expect(
      (await lock(id, { op: "answer", request: held.asks[0]!.id, handOver: true })).body,
    ).toMatchObject({ lock: { kind: "other", holder: "Sam Reyes", asking: false } });

    as("sam");
    expect((await lock(id, { op: "acquire", text: true })).body).toEqual({
      lock: { kind: "held", asks: [], text: { revision: 1, content: text("Dana's draft") } },
    });
    expect((await save(id, 1, text("Sam's words"))).status).toBe(200);
  });

  it("acquire brings the document's text only when it's newer than the revision the editor shows", async () => {
    const id = await newDoc();
    as("dana");
    await lock(id, { op: "acquire" });
    expect((await save(id, 0, text("Saved once"))).status).toBe(200);
    expect((await lock(id, { op: "acquire", text: true, after: 1 })).body).toEqual({
      lock: { kind: "held", asks: [] },
    });
    // A page kept for Back shows revision 0: taking the lease brings revision 1.
    expect((await lock(id, { op: "acquire", text: true, after: 0 })).body).toEqual({
      lock: { kind: "held", asks: [], text: { revision: 1, content: text("Saved once") } },
    });
    expect((await lock(id, { op: "acquire", text: true, after: -1 })).status).toBe(400);
  });

  it("renew keeps the holder's lease; a lost one answers as acquire does", async () => {
    const id = await newDoc();
    as("dana");
    await lock(id, { op: "acquire" });
    expect((await lock(id, { op: "renew" })).body).toEqual({ lock: { kind: "held", asks: [] } });
    // Dana's other tab lets it go, and Sam takes it.
    expect((await lock(id, { op: "release" })).body).toEqual({ released: true });
    as("sam");
    await lock(id, { op: "acquire" });
    as("dana");
    expect((await lock(id, { op: "renew" })).body).toMatchObject({
      lock: { kind: "other", holder: "Sam Reyes" },
    });
    expect((await lock(id, { op: "release" })).body).toEqual({ released: false });
  });

  it("the holder hears only from people still asking: a reader leaving withdraws theirs, and one quiet for a minute isn't shown", async () => {
    const id = await newDoc();
    as("dana");
    await lock(id, { op: "acquire" });
    as("sam");
    await lock(id, { op: "ask" });
    as("priya");
    await lock(id, { op: "ask" });
    as("dana");
    const asks = async () =>
      ((await lock(id, { op: "check" })).body.lock as { asks: { name: string }[] }).asks.map(
        (a) => a.name,
      );
    expect(await asks()).toEqual(["Sam Reyes", "Priya Natarajan"]);

    // Priya's reader closes: its release withdraws her request.
    as("priya");
    expect((await lock(id, { op: "release" })).body).toEqual({ released: false });
    // Sam's tab went without a word (it crashed): his request goes quiet.
    await db.asServer((q) =>
      q.query(
        "update public.document_edit_requests set asked_at = now() - interval '61 seconds' where document_id = $1 and requester_id = $2",
        [id, sam],
      ),
    );
    as("dana");
    expect(await asks()).toEqual([]);

    // Sam back, polling and asking again: Dana hears him.
    as("sam");
    expect((await lock(id, { op: "acquire", text: true })).body).toMatchObject({
      lock: { kind: "other", asking: false },
    });
    await lock(id, { op: "ask" });
    as("dana");
    expect(await asks()).toEqual(["Sam Reyes"]);
  });

  it("a walled document, a missing one and a request of another document are all not_found", async () => {
    const walled = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    as("dana");
    await lock(walled, { op: "acquire" });
    as("sam");
    await lock(walled, { op: "ask" });
    as("priya");
    for (const op of ["acquire", "renew", "check", "release", "ask"]) {
      const behind = await lock(walled, { op });
      expect(behind, op).toEqual({ status: 404, cache: PRIVATE, body: { error: "not_found" } });
      expect(await lock(MISSING, { op }), op).toEqual(behind);
    }
    // Dana answering, on another document, a request that is this one's.
    const other = await newDoc();
    as("dana");
    const asks = ((await lock(walled, { op: "check" })).body.lock as { asks: { id: string }[] })
      .asks;
    await lock(other, { op: "acquire" });
    expect((await lock(other, { op: "answer", request: asks[0]!.id, handOver: true })).status).toBe(
      404,
    );
  });

  it("a document in the trash is 410; a visitor finds nothing; another site is refused; what isn't a request is 400", async () => {
    const id = await newDoc();
    await db.asServer((q) =>
      q.query("update public.documents set deleted_at = now(), deleted_by = $2 where id = $1", [
        id,
        dana,
      ]),
    );
    as("dana");
    expect(await lock(id, { op: "acquire" })).toEqual({
      status: 410,
      cache: PRIVATE,
      body: { error: "removed" },
    });
    as(null);
    expect(await lock(id, { op: "acquire" })).toEqual({
      status: 404,
      cache: PRIVATE,
      body: { error: "not_found" },
    });
    as("dana");
    expect(
      (await lock(id, { op: "acquire" }, { origin: "https://elsewhere.example" })).status,
    ).toBe(403);
    expect((await lock(id, { op: "acquire" }, { "sec-fetch-site": "cross-site" })).status).toBe(
      403,
    );
    expect((await lock(id, { op: "steal" })).status).toBe(400);
    expect((await lock(id, "not json")).status).toBe(400);
    expect((await lock("nope", { op: "acquire" })).status).toBe(400);
    expect((await lock(id, { op: "acquire", pad: "x".repeat(2000) })).status).toBe(413);
  });

  it("while the database has no lease yet (a deploy waiting for its migration), the editor is told to edit without one", async () => {
    const id = await newDoc();
    const real = db;
    db = {
      ...real,
      asMember: async () =>
        Promise.reject(
          Object.assign(
            new Error("function public.document_lock_acquire(doc => uuid) does not exist"),
            {
              code: "42883",
            },
          ),
        ),
    } as LocalDb;
    try {
      as("dana");
      expect(await lock(id, { op: "acquire" })).toEqual({
        status: 200,
        cache: PRIVATE,
        body: { lock: { kind: "off" } },
      });
    } finally {
      db = real;
    }
  });
});
