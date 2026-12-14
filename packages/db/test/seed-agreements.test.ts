import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src/seed";
import { SEED_AGREEMENTS, seedLocalAgreements } from "../src/seed-agreements";
import { createTestDb, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/* The local firm's sample agreements: one in each state with a story, each with its trail, one behind the wall. */
let db: TestPg;

beforeAll(async () => {
  db = await createTestDb();
  // A real Postgres is emptied before each file, the migration's starters too; the sample agreements need them.
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(db);
  await seedTestFirm(db);
  // The firm's seed carries on past a part that fails; called again here, a failure says why.
  await seedLocalAgreements(testSpectorDb(db));
}, 120_000);

describe("the sample agreements", () => {
  it("cover each state, once each but the two drafts, and seeding again adds nothing", async () => {
    await seedTestFirm(db);
    const { rows } = await db.query<{ status: string; n: number }>(
      "select status, count(*)::int as n from public.agreements group by status order by status",
    );
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({
      completed: 1,
      declined: 1,
      draft: 2,
      expired: 1,
      sent: 1,
      viewed: 1,
    });
  });

  it("each has the trail its state implies", async () => {
    const kinds = async (id: string) =>
      (await db.query<{ kind: string }>("select kind from public.agreement_events where agreement_id = $1 order by at, id", [id])).rows.map((r) => r.kind);
    expect(await kinds(SEED_AGREEMENTS.engagementCompleted)).toEqual(["created", "sent", "viewed", "signed", "viewed", "signed", "completed"]);
    expect(await kinds(SEED_AGREEMENTS.engagementDraft)).toEqual(["created"]);
    expect(await kinds(SEED_AGREEMENTS.flatDeclined)).toEqual(["created", "sent", "viewed", "declined"]);
  });

  it("Priya, off the Ridgeway acquisition, never sees its NDA", async () => {
    const seen = await testSpectorDb(db).asMember(SEED.people.priya, (q) =>
      q.query<{ id: string }>("select id from public.agreement_index where workspace_id = $1", [SEED.firmId]),
    );
    const ids = seen.rows.map((r) => r.id);
    expect(ids).not.toContain(SEED_AGREEMENTS.ndaWalledDraft);
    expect(ids).toContain(SEED_AGREEMENTS.engagementDraft);
  });
});
