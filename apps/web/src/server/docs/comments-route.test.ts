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
 * A document's comments through their route (/api/docs/[id]/comments), against a local Postgres with the real
 * migrations and the seeded firm (Marrow & Lisle). Priya is walled off Ridgeway: a document behind that wall
 * answers her as a missing one does. Bellhaven's contract dispute is open to all three.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member };
});

const { GET, POST } = await import("@/app/api/docs/[id]/comments/route");
const { POST: LOCK } = await import("@/app/api/docs/[id]/lock/route");

const { dana } = SEED.people;
const ORIGIN = "http://localhost:3000";
const PRIVATE = "private, no-store";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const ANCHOR = { quote: "pay rent", prefix: "The Tenant shall ", suffix: ".", from: 17, to: 25 };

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

interface Thread {
  id: string;
  authorName: string;
  body: string;
  anchor: typeof ANCHOR;
  resolvedAt: string | null;
  resolvedByName: string | null;
  editedAt: string | null;
  reactions: { emoji: string; count: number; mine: boolean; names: string[] }[];
  replies: { id: string; authorName: string; body: string }[];
}

const read = async (id: string, headers: Record<string, string> = {}) => {
  const res = await GET(
    new Request(`${ORIGIN}/api/docs/${id}/comments`, { headers: { origin: ORIGIN, ...headers } }),
    {
      params: Promise.resolve({ id }),
    } as never,
  );
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as Record<string, unknown>,
  };
};

const change = async (id: string, body: unknown, headers: Record<string, string> = {}) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/docs/${id}/comments`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  return {
    status: res.status,
    body: (await res.json()) as { threads?: Thread[]; made?: string; error?: string },
  };
};

const lock = (id: string, op: string) =>
  LOCK(
    new Request(`${ORIGIN}/api/docs/${id}/lock`, {
      method: "POST",
      body: JSON.stringify({ op }),
      headers: { "content-type": "application/json", origin: ORIGIN },
    }),
    { params: Promise.resolve({ id }) } as never,
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-comments-"));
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
});

describe("the comments route", () => {
  it("reads whom a comment mentions from its text, and Assign to makes the one mentioned its assignee", async () => {
    const id = await newDoc();
    as("dana");
    const added = await change(id, {
      op: "add",
      anchor: ANCHOR,
      body: "@Sam Reyes please check the rent, and @Priya Natarajan the dates.",
      assignee: SEED.people.sam,
    });
    expect(added.status).toBe(200);
    expect(added.body.threads![0]).toMatchObject({ assigneeId: SEED.people.sam, assigneeName: "Sam Reyes" });
    const sent = await db.asServer((q) =>
      q.query<{ user_id: string; kind: string }>(
        `select user_id, kind from public.notifications
         where (kind = 'comment' and document_comment_id = $1)
            or (kind = 'task' and task_id = (select task_id from public.document_comments where id = $1))
         order by kind, user_id`,
        [added.body.made],
      ),
    );
    expect(sent.rows).toEqual([
      { user_id: SEED.people.priya, kind: "comment" },
      { user_id: SEED.people.sam, kind: "task" },
    ]);
    // Only someone it mentions can be its assignee.
    const refused = await change(id, { op: "add", anchor: ANCHOR, body: "No one named.", assignee: SEED.people.sam });
    expect(refused).toMatchObject({ status: 400, body: { error: "invalid" } });

    // Nor anyone who can't open the document: Priya, walled off Ridgeway, is listed as one who can't.
    const walled = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    const listed = await read(walled);
    expect(listed.body.members).toContainEqual({ id: SEED.people.priya, name: "Priya Natarajan", reads: false });
    expect(listed.body.members).toContainEqual({ id: dana, name: "Dana Okafor", reads: true });
    const behindWall = await change(walled, {
      op: "add",
      anchor: ANCHOR,
      body: "@Priya Natarajan please check.",
      assignee: SEED.people.priya,
    });
    expect(behindWall).toMatchObject({ status: 400, body: { error: "invalid" } });
  });

  it("Dana comments, Sam replies and reacts, Priya resolves: each answer is the threads as kept", async () => {
    const id = await newDoc();
    as("dana");
    expect(await read(id)).toEqual({
      status: 200,
      cache: PRIVATE,
      body: {
        threads: [],
        // Whom a comment can @mention: the firm's members, by name.
        members: [
          { id: dana, name: "Dana Okafor", reads: true },
          { id: SEED.people.priya, name: "Priya Natarajan", reads: true },
          { id: SEED.people.sam, name: "Sam Reyes", reads: true },
        ],
      },
    });
    const added = await change(id, { op: "add", anchor: ANCHOR, body: "  Is the rent right?  " });
    expect(added.status).toBe(200);
    const thread = added.body.made!;
    expect(added.body.threads).toEqual([
      expect.objectContaining({
        id: thread,
        authorName: "Dana Okafor",
        body: "Is the rent right?",
        anchor: ANCHOR,
        resolvedAt: null,
        replies: [],
        reactions: [],
      }),
    ]);

    as("sam");
    const replied = await change(id, {
      op: "reply",
      comment: thread,
      body: "Yes, per the schedule.",
    });
    expect(replied.body.threads![0]!.replies).toEqual([
      expect.objectContaining({
        id: replied.body.made,
        authorName: "Sam Reyes",
        body: "Yes, per the schedule.",
      }),
    ]);
    const reacted = await change(id, { op: "react", comment: thread, emoji: "👍", reacted: true });
    expect(reacted.body.made).toBeUndefined();
    expect(reacted.body.threads![0]!.reactions).toEqual([
      { emoji: "👍", count: 1, mine: true, names: ["Sam Reyes"] },
    ]);

    as("priya");
    expect((await read(id)).body.threads).toEqual([
      expect.objectContaining({
        reactions: [{ emoji: "👍", count: 1, mine: false, names: ["Sam Reyes"] }],
      }),
    ]);
    const resolved = await change(id, { op: "resolve", comment: thread, resolved: true });
    expect(resolved.body.threads![0]).toMatchObject({
      resolvedAt: expect.any(String),
      resolvedByName: "Priya Natarajan",
    });

    as("dana");
    const edited = await change(id, {
      op: "edit",
      comment: thread,
      body: "Is the rent right? (Schedule 2)",
    });
    expect(edited.body.threads![0]).toMatchObject({
      body: "Is the rent right? (Schedule 2)",
      editedAt: expect.any(String),
    });
    expect((await change(id, { op: "delete", comment: thread })).body.threads).toEqual([]);
  });

  it("a document behind a wall, a missing one, or nobody signed in: not found; in the trash: removed", async () => {
    const walled = await newDoc(SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway);
    as("dana");
    const thread = (await change(walled, { op: "add", anchor: ANCHOR, body: "Wall test" })).body
      .made!;
    as("priya");
    expect(await read(walled)).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect((await change(walled, { op: "reply", comment: thread, body: "Hi" })).status).toBe(404);
    expect((await read(MISSING)).status).toBe(404);
    expect((await read("not-a-uuid")).status).toBe(404);
    as(null);
    expect((await read(walled)).status).toBe(404);

    // A comment of another document is missing here.
    as("dana");
    const elsewhere = await newDoc();
    expect(
      (await change(elsewhere, { op: "resolve", comment: thread, resolved: true })).status,
    ).toBe(404);

    const trashed = await newDoc();
    await db.asServer((q) =>
      q.query("update public.documents set deleted_at = now() where id = $1", [trashed]),
    );
    expect(await change(trashed, { op: "add", anchor: ANCHOR, body: "Too late" })).toEqual({
      status: 410,
      body: { error: "removed" },
    });
  });

  it("refuses what isn't a change: another site, another content type, a bad op, too much", async () => {
    const id = await newDoc();
    as("dana");
    expect((await read(id, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(
      (
        await change(
          id,
          { op: "add", anchor: ANCHOR, body: "x" },
          { origin: "https://elsewhere.example" },
        )
      ).status,
    ).toBe(403);
    expect((await change(id, "{", {})).status).toBe(400);
    expect(
      (await change(id, { op: "add", anchor: ANCHOR, body: "x" }, { "content-type": "text/plain" }))
        .status,
    ).toBe(415);
    expect((await change(id, { op: "add", anchor: { ...ANCHOR, to: 17 }, body: "x" })).status).toBe(
      400,
    );
    expect((await change(id, { op: "add", anchor: ANCHOR, body: "   " })).status).toBe(400);
    expect(
      (await change(id, { op: "react", comment: MISSING, emoji: "🤡", reacted: true })).status,
    ).toBe(400);
    expect(
      (await change(id, { op: "add", anchor: ANCHOR, body: "x".repeat(1_000_001) })).status,
    ).toBe(413);
  });

  it("only the person editing writes anchors back", async () => {
    const id = await newDoc();
    as("dana");
    const thread = (await change(id, { op: "add", anchor: ANCHOR, body: "Here" })).body.made!;
    as("sam");
    expect((await lock(id, "acquire")).status).toBe(200);
    const moved = { ...ANCHOR, from: 30, to: 38 };
    as("dana");
    expect(await change(id, { op: "reanchor", anchors: [{ id: thread, anchor: moved }] })).toEqual({
      status: 409,
      body: { error: "locked" },
    });
    as("sam");
    const done = await change(id, { op: "reanchor", anchors: [{ id: thread, anchor: moved }] });
    expect(done.body.threads![0]!.anchor).toEqual(moved);
  });
});
