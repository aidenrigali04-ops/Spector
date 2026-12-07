import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { asAnon, createTestDb, createUser, seedTestFirm, testSpectorDb } from "./harness";

/**
 * Fix round 2: a walled matter's id must fail exactly like a missing one (same SQLSTATE, same message),
 * on every table that takes a matter id; and a message's parent must be in its own conversation.
 */
const { dana, sam, priya } = SEED.people;
const walled = SEED.matters.ridgewayAcquisition;
const MISSING = "77a11ed0-0000-4000-8000-00000000dead";
const STRANGER = "77a11ed0-0000-4000-8000-0000000000e5";
const STRANGER_FIRM = "77a11ed0-0000-4000-8000-0000000000f5";
const SAM_ON_DISPUTE = "77a11ed0-0000-4000-8000-0000000000c1";
const SAM_MESSAGE = "77a11ed0-0000-4000-8000-0000000000d1";
const PRIYA_CONVO = "77a11ed0-0000-4000-8000-0000000000c2";

let pg: PGlite;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, STRANGER, "stranger@example.com");
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [STRANGER_FIRM, STRANGER]);
  await db.asMember(sam, async (q) => {
    await q.query("insert into public.conversations (id, workspace_id, matter_id, created_by) values ($1, $2, $3, $4)", [
      SAM_ON_DISPUTE,
      SEED.firmId,
      SEED.matters.contractDispute,
      sam,
    ]);
    await q.query(
      "insert into public.messages (id, conversation_id, workspace_id, role, content, created_by) values ($1, $2, $3, 'user', '{\"text\":\"hi\"}', $4)",
      [SAM_MESSAGE, SAM_ON_DISPUTE, SEED.firmId, sam],
    );
  });
  await db.asMember(priya, (q) =>
    q.query("insert into public.conversations (id, workspace_id, created_by) values ($1, $2, $3)", [PRIYA_CONVO, SEED.firmId, priya]),
  );
}, 60_000);

/** Runs `sql` as Priya and returns "code: message", or "ok". */
async function asPriya(sql: string, params: unknown[]): Promise<string> {
  try {
    await db.asMember(priya, (q) => q.query(sql, params));
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message: string };
    return `${e.code}: ${e.message}`;
  }
}

describe("a walled matter's id fails exactly like a missing one", () => {
  const cases: [table: string, sql: string, params: (matterId: string) => unknown[]][] = [
    [
      "verification_runs",
      "insert into public.verification_runs (workspace_id, task, spector_model, created_by, matter_id) values ($1, 'cite_check', 'auto', $2, $3)",
      (m) => [SEED.firmId, priya, m],
    ],
    ["matter_team", "insert into public.matter_team (matter_id, user_id) values ($1, $2)", (m) => [m, priya]],
    [
      "conversations",
      "insert into public.conversations (workspace_id, matter_id, created_by) values ($1, $2, $3)",
      (m) => [SEED.firmId, m, priya],
    ],
  ];
  for (const [table, sql, params] of cases) {
    it(table, async () => {
      const behindWall = await asPriya(sql, params(walled));
      const missing = await asPriya(sql, params(MISSING));
      expect(behindWall).not.toBe("ok");
      expect(behindWall).toBe(missing);
    });
  }

  it("filing an existing check: walled and missing fail alike", async () => {
    const run = "77a11ed0-0000-4000-8000-0000000000a1";
    await db.asMember(priya, (q) =>
      q.query("insert into public.verification_runs (id, workspace_id, task, spector_model, created_by) values ($1, $2, 'cite_check', 'auto', $3)", [
        run,
        SEED.firmId,
        priya,
      ]),
    );
    const sql = "update public.verification_runs set matter_id = $1 where id = $2";
    const behindWall = await asPriya(sql, [walled, run]);
    expect(behindWall).not.toBe("ok");
    expect(behindWall).toBe(await asPriya(sql, [MISSING, run]));
  });

  it("a member still creates a walled matter and leads it", async () => {
    const id = "77a11ed0-0000-4000-8000-0000000000b1";
    await db.asMember(sam, async (q) => {
      await q.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Walled Co.', 'organization', $3)", [
        id,
        SEED.firmId,
        sam,
      ]);
      await q.query("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Walled work', 'walled', $3)", [
        SEED.firmId,
        id,
        sam,
      ]);
    });
    const lead = await pg.query("select t.role from public.matter_team t join public.matters m on m.id = t.matter_id where m.name = 'Walled work'");
    expect(lead.rows).toEqual([{ role: "lead" }]);
  });
});

describe("a message's parent is in its own conversation", () => {
  it("another member's message and a missing one fail alike", async () => {
    const sql =
      "insert into public.messages (conversation_id, workspace_id, parent_id, role, content, created_by) values ($1, $2, $3, 'user', '{}', $4)";
    const others = await asPriya(sql, [PRIYA_CONVO, SEED.firmId, SAM_MESSAGE, priya]);
    expect(others).not.toBe("ok");
    expect(others).toBe(await asPriya(sql, [PRIYA_CONVO, SEED.firmId, MISSING, priya]));
  });

  it("a parent in the same conversation is fine", async () => {
    await db.asMember(sam, (q) =>
      q.query(
        "insert into public.messages (conversation_id, workspace_id, parent_id, role, content, created_by) values ($1, $2, $3, 'assistant', '{}', $4)",
        [SAM_ON_DISPUTE, SEED.firmId, SAM_MESSAGE, sam],
      ),
    );
  });
});

describe("conversations stay with their member", () => {
  const visible = (who: string) =>
    db.asMember(who, async (q) => ({
      conversations: (await q.query("select id from public.conversations where id = $1", [SAM_ON_DISPUTE])).rows.length,
      messages: (await q.query("select id from public.messages where conversation_id = $1", [SAM_ON_DISPUTE])).rows.length,
    }));

  it("the firm's owner cannot read a team member's conversation on an open matter", async () => {
    expect(await visible(dana)).toEqual({ conversations: 0, messages: 0 });
    expect((await visible(sam)).conversations).toBe(1);
  });

  it("a member of another firm gets nothing", async () => {
    expect(await visible(STRANGER)).toEqual({ conversations: 0, messages: 0 });
    const all = await db.asMember(STRANGER, async (q) => ({
      conversations: (await q.query("select id from public.conversations where workspace_id = $1", [SEED.firmId])).rows.length,
      messages: (await q.query("select id from public.messages where workspace_id = $1", [SEED.firmId])).rows.length,
    }));
    expect(all).toEqual({ conversations: 0, messages: 0 });
  });

  it("the anonymous role can read neither table", async () => {
    for (const table of ["conversations", "messages"]) {
      await expect(asAnon(pg, (tx) => tx.query(`select 1 from public.${table}`))).rejects.toThrow(/permission denied/);
    }
  });
});

describe("team rows don't move", () => {
  it("changing a team row's matter is refused", async () => {
    await expect(
      db.asMember(dana, (q) =>
        q.query("update public.matter_team set matter_id = $1 where matter_id = $2 and user_id = $3", [
          SEED.matters.leaseRenewal,
          SEED.matters.contractDispute,
          sam,
        ]),
      ),
    ).rejects.toThrow(/cannot move/);
  });
});
