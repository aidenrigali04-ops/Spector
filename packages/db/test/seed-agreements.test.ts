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
    // Priya asked Dana to approve it before it goes to Jordan.
    expect(await kinds(SEED_AGREEMENTS.engagementDraft)).toEqual(["created", "approval_requested"]);
    expect(await kinds(SEED_AGREEMENTS.flatDeclined)).toEqual(["created", "sent", "viewed", "declined"]);
  });

  it("the completed one is a signed record: each signer's values, sealed by a fingerprint of the text and values", async () => {
    const id = SEED_AGREEMENTS.engagementCompleted;
    const values = await db.query<{ kind: string; value: string; method: string | null }>(
      "select kind, value, method from public.agreement_field_values where agreement_id = $1 order by field_id",
      [id],
    );
    expect(values.rows.filter((v) => v.kind === "signature").map((v) => [v.value, v.method])).toEqual([
      ["Marcus Hale", "typed"],
      ["Dana Okafor", "typed"],
    ]);
    expect(values.rows.find((v) => v.kind === "date")?.value).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
    const sealed = await db.query<{ content_hash: string; sent: string; hash: string; sent_hash: string }>(
      `select a.content_hash, encode(sha256(convert_to(a.sent_content::text, 'UTF8')), 'hex') as sent,
         e.details ->> 'hash' as hash, e.details ->> 'sent_hash' as sent_hash
       from public.agreements a join public.agreement_events e on e.agreement_id = a.id and e.kind = 'completed' where a.id = $1`,
      [id],
    );
    const r = sealed.rows[0]!;
    expect(r.hash).toBe(r.content_hash);
    expect(r.sent_hash).toBe(r.sent);
    expect(r.content_hash).not.toBe(r.sent);
  });

  it("opens no one's link out of turn: whoever's link is open can sign now", async () => {
    const { rows } = await db.query<{ title: string; name: string }>(
      `select a.title, r.name from public.agreements a join public.agreement_recipients r on r.agreement_id = a.id
       where a.status in ('sent', 'viewed') and r.status in ('sent', 'viewed') and not private.agreement_turn(a, r)`,
    );
    expect(rows).toEqual([]);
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
