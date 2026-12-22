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
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Sharing a document through its route (/api/docs/[id]/shares), with what a share then stops (the save and the
 * lease's routes), against a local Postgres with the real migrations and the seeded firm. Priya is walled off
 * Ridgeway; Bellhaven's contract dispute is open to all three.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { GET, POST } = await import("@/app/api/docs/[id]/shares/route");
const { POST: SAVE } = await import("@/app/api/docs/[id]/save/route");
const { POST: LOCK } = await import("@/app/api/docs/[id]/lock/route");
const { DOC_SCHEMA } = await import("@spector/core/docs");

const { dana, sam, priya } = SEED.people;
const ORIGIN = "http://localhost:3000";

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};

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

interface Shares {
  owner: { id: string; name: string };
  people: { id: string; name: string; role: string }[];
  general: string;
  you: string;
  candidates: { id: string; name: string }[];
}

const read = async (id: string, headers: Record<string, string> = {}) => {
  const res = await GET(
    new Request(`${ORIGIN}/api/docs/${id}/shares`, { headers: { origin: ORIGIN, ...headers } }),
    {
      params: Promise.resolve({ id }),
    } as never,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as { shares?: Shares; error?: string },
  };
};

const change = async (id: string, body: unknown) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/docs/${id}/shares`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN },
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, body: (await res.json()) as { shares?: Shares; error?: string } };
};

const post = (
  route: (request: never, ctx: never) => Promise<Response>,
  path: string,
  id: string,
  body: unknown,
) =>
  route(
    new Request(`${ORIGIN}/api/docs/${id}/${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN },
    }) as never,
    { params: Promise.resolve({ id }) } as never,
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-shares-"));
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
});

describe("the shares route", () => {
  it("Dana shares with Sam as a viewer: he reads who has access, and can't save, take the lease or share", async () => {
    const id = await newDoc();
    as("dana");
    const first = await read(id);
    expect(first.status).toBe(200);
    expect(first.cache).toBe("private, no-store");
    expect(first.body.shares).toEqual({
      owner: { id: dana, name: "Dana Okafor" },
      people: [],
      general: "editor",
      you: "editor",
      candidates: [
        { id: priya, name: "Priya Natarajan" },
        { id: sam, name: "Sam Reyes" },
      ],
    });

    const shared = await change(id, { op: "share", person: sam, role: "viewer" });
    expect(shared.status).toBe(200);
    expect(shared.body.shares?.people).toEqual([{ id: sam, name: "Sam Reyes", role: "viewer" }]);
    expect(shared.body.shares?.candidates).toEqual([{ id: priya, name: "Priya Natarajan" }]);

    as("sam");
    expect((await read(id)).body.shares?.you).toBe("viewer");
    expect(await change(id, { op: "share", person: priya, role: "viewer" })).toEqual({
      status: 403,
      body: { error: "read_only" },
    });
    const saved = await post(SAVE, "save", id, {
      revision: 0,
      content: { type: "doc", content: [{ type: "paragraph" }] },
      schema: DOC_SCHEMA,
      attempt: crypto.randomUUID(),
    });
    expect(saved.status).toBe(403);
    expect(await saved.json()).toEqual({ error: "read_only" });
    const lease = await post(LOCK, "lock", id, { op: "acquire" });
    expect(lease.status).toBe(403);
    expect(await lease.json()).toEqual({ error: "read_only" });
  });

  it("general access gives everyone without a share its role; taking a share away gives them the general access", async () => {
    const id = await newDoc();
    as("dana");
    await change(id, { op: "share", person: sam, role: "editor" });
    const general = await change(id, { op: "general", role: "commenter" });
    expect(general.body.shares?.general).toBe("commenter");
    as("priya");
    expect((await read(id)).body.shares?.you).toBe("commenter");
    as("sam");
    expect((await read(id)).body.shares?.you).toBe("editor");
    as("dana");
    expect(
      (await change(id, { op: "share", person: sam, role: null })).body.shares?.people,
    ).toEqual([]);
    as("sam");
    expect((await read(id)).body.shares?.you).toBe("commenter");
  });

  it("never past a wall: Priya isn't offered on Ridgeway, can't be shared it, and can't read its sharing", async () => {
    const id = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    as("dana");
    expect((await read(id)).body.shares?.candidates).toEqual([{ id: sam, name: "Sam Reyes" }]);
    expect(await change(id, { op: "share", person: priya, role: "editor" })).toEqual({
      status: 409,
      body: { error: "cant_open" },
    });
    expect(await change(id, { op: "share", person: dana, role: "viewer" })).toEqual({
      status: 409,
      body: { error: "owner" },
    });
    as("priya");
    expect(await read(id)).toMatchObject({ status: 404, body: { error: "not_found" } });
    as(null);
    expect(await read(id)).toMatchObject({ status: 404, body: { error: "not_found" } });
  });

  it("refuses what isn't a change, and another site", async () => {
    const id = await newDoc();
    as("dana");
    expect((await change(id, { op: "share", person: sam, role: "owner" })).status).toBe(400);
    expect((await change(id, { op: "general" })).status).toBe(400);
    expect((await change(id, "{")).status).toBe(400);
    expect((await read(id, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await read("not-a-uuid")).status).toBe(404);
  });
});
