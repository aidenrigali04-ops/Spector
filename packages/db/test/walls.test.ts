import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { getClient, getMatter, listActivity, listClients, listMatters, SEED, type SpectorDb } from "../src";
import { asAnon, createTestDb, createUser, seedTestFirm, testSpectorDb } from "./harness";

/**
 * The roadmap's wall test: a walled person gets zero rows from every new table, through raw SQL and
 * through the repo. Priya (paralegal) is walled off from Ridgeway; so is an admin who is not on its team.
 */
const RUN = "3a110000-0000-4000-8000-0000000000e1";
const ADMIN = "3a110000-0000-4000-8000-0000000000ad";
const STRANGER = "3a110000-0000-4000-8000-0000000000e5";
const STRANGER_FIRM = "3a110000-0000-4000-8000-0000000000f5";
const ridgeway = SEED.clients.ridgeway;
const walled = SEED.matters.ridgewayAcquisition;

let pg: PGlite;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, ADMIN, "admin@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')", [SEED.firmId, ADMIN]);
  await createUser(pg, STRANGER, "stranger@example.com");
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [STRANGER_FIRM, STRANGER]);

  // Sam runs a check and files it to the walled matter; it has a citation, a check result and an event.
  const sam = SEED.people.sam;
  await db.asMember(sam, async (q) => {
    await q.query(
      "insert into public.verification_runs (id, workspace_id, task, spector_model, created_by, document_name) values ($1, $2, 'cite_check', 'auto', $3, 'Ridgeway memo.docx')",
      [RUN, SEED.firmId, sam],
    );
    await q.query("update public.verification_runs set matter_id = $1 where id = $2", [walled, RUN]);
  });
  const cite = await pg.query<{ id: string }>(
    "insert into public.citations (run_id, workspace_id, raw_text) values ($1, $2, '1 F.4th 1') returning id",
    [RUN, SEED.firmId],
  );
  await pg.query(
    "insert into public.check_results (citation_id, workspace_id, kind, outcome, performed_by, reason) values ($1, $2, 'existence', 'pass', 'code', 'found')",
    [cite.rows[0]!.id, SEED.firmId],
  );
  await pg.query("insert into public.run_events (run_id, workspace_id, seq, type, payload) values ($1, $2, 0, 'run_started', '{}')", [
    RUN,
    SEED.firmId,
  ]);
}, 60_000);

async function rawCounts(userId: string) {
  return db.asMember(userId, async (q) => {
    const n = async (sql: string, params: unknown[]) => (await q.query(sql, params)).rows.length;
    return {
      clients: await n("select id from public.clients where id = $1", [ridgeway]),
      matters: await n("select id from public.matters where id = $1 or client_id = $2", [walled, ridgeway]),
      matterTeam: await n("select user_id from public.matter_team where matter_id = $1", [walled]),
      audit: await n("select id from public.audit_events where matter_id = $1 or client_id = $2 or run_id = $3", [walled, ridgeway, RUN]),
      runs: await n("select id from public.verification_runs where matter_id = $1 or id = $2", [walled, RUN]),
      citations: await n("select id from public.citations where run_id = $1", [RUN]),
      checkResults: await n(
        "select r.id from public.check_results r where r.citation_id in (select c.id from public.citations c where c.run_id = $1)",
        [RUN],
      ),
      checkResultsDirect: await n("select id from public.check_results", []),
      runEvents: await n("select id from public.run_events where run_id = $1", [RUN]),
    };
  });
}

const ZERO = { clients: 0, matters: 0, matterTeam: 0, audit: 0, runs: 0, citations: 0, checkResults: 0, checkResultsDirect: 0, runEvents: 0 };

describe("the wall", () => {
  it("the team sees the walled matter, its check and its trail", async () => {
    const sam = await rawCounts(SEED.people.sam);
    expect(sam.clients).toBe(1);
    expect(sam.matters).toBe(1);
    expect(sam.matterTeam).toBe(2);
    expect(sam.runs).toBe(1);
    expect(sam.citations).toBe(1);
    expect(sam.checkResults).toBe(1);
    expect(sam.runEvents).toBe(1);
    expect(sam.audit).toBeGreaterThanOrEqual(5);
  });

  it("the owner of another firm gets zero rows from every table", async () => {
    expect(await rawCounts(STRANGER)).toEqual(ZERO);
  });

  it("the anonymous role can read none of the tables", async () => {
    for (const table of ["clients", "matters", "matter_team", "audit_events", "verification_runs", "citations", "check_results", "run_events", "conversations", "messages"]) {
      await expect(asAnon(pg, (tx) => tx.query(`select 1 from public.${table}`))).rejects.toThrow(/permission denied/);
    }
  });

  for (const [who, id] of [
    ["Priya, a paralegal off the team", SEED.people.priya],
    ["an admin off the team", ADMIN],
  ] as const) {
    it(`${who} cannot change, remove or file into anything behind the wall`, async () => {
      const affected = (sql: string, params: unknown[]) => db.asMember(id, async (q) => (await q.query(sql, params)).rows.length);
      expect(await affected("update public.matters set name = 'Renamed' where id = $1 returning id", [walled])).toBe(0);
      expect(await affected("update public.matters set access = 'open' where id = $1 returning id", [walled])).toBe(0);
      expect(await affected("delete from public.matter_team where matter_id = $1 returning user_id", [walled])).toBe(0);
      expect(await affected("update public.verification_runs set document_name = 'x' where id = $1 returning id", [RUN])).toBe(0);
      expect(await affected("delete from public.verification_runs where id = $1 returning id", [RUN])).toBe(0);
      expect(await affected("update public.clients set name = 'x' where id = $1 returning id", [ridgeway])).toBe(0);
      await expect(
        db.asMember(id, (q) => q.query("insert into public.matter_team (matter_id, user_id) values ($1, $2)", [walled, id])),
      ).rejects.toThrow();
      await expect(
        db.asMember(id, (q) =>
          q.query("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Side door', $3)", [
            SEED.firmId,
            ridgeway,
            id,
          ]),
        ),
      ).rejects.toThrow();
      // Filing a check of their own into the walled matter.
      const own = id === ADMIN ? "3a110000-0000-4000-8000-0000000000a1" : "3a110000-0000-4000-8000-0000000000a2";
      await db.asMember(id, (q) =>
        q.query("insert into public.verification_runs (id, workspace_id, task, spector_model, created_by) values ($1, $2, 'cite_check', 'auto', $3)", [
          own,
          SEED.firmId,
          id,
        ]),
      );
      await expect(
        db.asMember(id, (q) => q.query("update public.verification_runs set matter_id = $1 where id = $2", [walled, own])),
      ).rejects.toThrow(/matter not found/);

      const still = await pg.query<{ name: string; access: string; team: number; run: string | null }>(
        `select m.name, m.access::text as access, (select count(*)::int from public.matter_team t where t.matter_id = m.id) as team,
                (select r.document_name from public.verification_runs r where r.id = $2) as run
         from public.matters m where m.id = $1`,
        [walled, RUN],
      );
      expect(still.rows[0]).toEqual({ name: "Ridgeway acquisition review", access: "walled", team: 2, run: "Ridgeway memo.docx" });
      expect((await pg.query("select 1 from public.matters where name = 'Side door'")).rows).toHaveLength(0);
    });

    it(`${who} gets zero rows from every table`, async () => {
      expect(await rawCounts(id)).toEqual(ZERO);
    });

    it(`${who} finds nothing through the repo`, async () => {
      const m = { userId: id, firmId: SEED.firmId };
      expect((await listClients(db, m)).map((c) => c.name)).toEqual(["Bellhaven Marine Supply Inc."]);
      expect((await listMatters(db, m)).some((x) => x.clientId === ridgeway || x.id === walled)).toBe(false);
      expect(await listMatters(db, m, { clientId: ridgeway })).toEqual([]);
      expect(await getMatter(db, m, walled)).toBeNull();
      expect(await getClient(db, m, ridgeway)).toBeNull();
      expect(await listActivity(db, m, walled)).toEqual([]);
    });
  }

  it("Priya still sees her own matters and the firm's open one", async () => {
    const priya = { userId: SEED.people.priya, firmId: SEED.firmId };
    const names = (await listMatters(db, priya)).map((x) => x.name);
    expect(names).toEqual(["Bellhaven contract dispute", "Bellhaven lease renewal"]);
    const bellhaven = await getClient(db, priya, SEED.clients.bellhaven);
    expect(bellhaven).toMatchObject({ name: "Bellhaven Marine Supply Inc.", kind: "organization", matterCount: 2 });
  });
});
