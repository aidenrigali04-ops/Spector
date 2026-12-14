import { FEE_MODELS, FIRM_SIZES, PRACTICE_AREAS, US_STATES } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asUser, type TestPg, type TestTx, createTestDb, createUser, seedTestFirm } from "./harness";

// Hale & Ortiz LLP, the synthetic firm. Every name and address is invented.
const RACHEL = "00000000-0000-4000-8000-0000000000a1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000a2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000a3"; // attorney

let db: TestPg;
let firm: string;

/** The firm's profile and new-matter lines written in this transaction (asUser rolls its own back). */
async function lines(tx: TestTx, actions: string[] = ["firm.profile_changed", "firm.new_matter_access_changed"]) {
  const r = await tx.query<{ action: string; actor_label: string; summary: string; detail: unknown }>(
    `select action, actor_label, summary, detail from public.audit_events
     where workspace_id = $1 and action = any($2) and at >= now() order by at, id`,
    [firm, actions],
  );
  return r.rows;
}

const PROFILE = "select size, states, practice_areas, fee_models, new_matter_access from public.workspaces where id = $1";

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await db.query("update public.profiles set display_name = 'Marcus Ortiz' where id = $1", [MARCUS]);
  firm = (
    await db.query<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
      [RACHEL],
    )
  ).rows[0]!.id;
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')",
    [firm, MARCUS, PRIYA],
  );
}, 120_000);

describe("the firm profile", () => {
  it("starts empty, with new matters open to the team only", async () => {
    const r = await db.query(PROFILE, [firm]);
    expect(r.rows[0]).toEqual({ size: null, states: [], practice_areas: [], fee_models: [], new_matter_access: "team" });
  });

  it("an admin saves it and reads it back", async () => {
    const row = await asUser(db, MARCUS, async (tx) => {
      await tx.query(
        `update public.workspaces set size = '11_50', states = '{NJ,NY}', practice_areas = '{business,litigation}',
           fee_models = '{hourly}', new_matter_access = 'open' where id = $1`,
        [firm],
      );
      return (await tx.query(PROFILE, [firm])).rows[0];
    });
    expect(row).toEqual({ size: "11_50", states: ["NJ", "NY"], practice_areas: ["business", "litigation"], fee_models: ["hourly"], new_matter_access: "open" });
  });

  it("an attorney's update changes nothing and leaves no line", async () => {
    await db.query("update public.workspaces set practice_areas = '{business,litigation}', new_matter_access = 'open' where id = $1", [firm]);
    const seen = await asUser(db, PRIYA, async (tx) => {
      const r = await tx.query("update public.workspaces set practice_areas = '{tax}', new_matter_access = 'team' where id = $1 returning id", [firm]);
      return { updated: r.rows.length, row: (await tx.query("select practice_areas, new_matter_access from public.workspaces where id = $1", [firm])).rows[0], lines: await lines(tx) };
    });
    expect(seen).toEqual({ updated: 0, row: { practice_areas: ["business", "litigation"], new_matter_access: "open" }, lines: [] });
  });

  it.each([
    ["size", "'huge'"],
    ["states", "'{ZZ}'"],
    ["states", "'{NY,NY}'"],
    ["states", "'{ny}'"],
    ["practice_areas", "'{astrology}'"],
    ["practice_areas", "'{tax,tax}'"],
    ["fee_models", "'{barter}'"],
    ["states", "null"],
    ["new_matter_access", "'walled'"],
  ])("refuses %s = %s", async (column, value) => {
    await expect(
      asUser(db, RACHEL, (tx) => tx.query(`update public.workspaces set ${column} = ${value} where id = $1`, [firm])),
    ).rejects.toThrow(/violates/);
  });

  it("refuses more states than there are", async () => {
    const all = US_STATES.map((s) => s.code);
    await expect(
      asUser(db, RACHEL, (tx) => tx.query("update public.workspaces set states = $2 where id = $1", [firm, [...all, "ZZ"]])),
    ).rejects.toThrow(/violates/);
  });

  it("accepts every value on the app's lists, so the two can't drift", async () => {
    const n = await asUser(db, RACHEL, async (tx) => {
      for (const s of FIRM_SIZES) await tx.query("update public.workspaces set size = $2 where id = $1", [firm, s.id]);
      await tx.query("update public.workspaces set states = $2, practice_areas = $3, fee_models = $4 where id = $1", [
        firm,
        US_STATES.map((s) => s.code),
        PRACTICE_AREAS.map((p) => p.id),
        FEE_MODELS.map((f) => f.id),
      ]);
      const r = await tx.query<{ n: number; size: string }>(
        "select cardinality(states) + cardinality(practice_areas) + cardinality(fee_models) as n, size from public.workspaces where id = $1",
        [firm],
      );
      return r.rows[0];
    });
    expect(n).toEqual({ n: US_STATES.length + PRACTICE_AREAS.length + FEE_MODELS.length, size: FIRM_SIZES.at(-1)!.id });
  });
});

describe("the firm profile in the audit log", () => {
  beforeAll(async () => {
    await db.query(
      `update public.workspaces set size = '11_50', states = '{NY}', practice_areas = '{business}', fee_models = '{hourly}',
         new_matter_access = 'team' where id = $1`,
      [firm],
    );
  });

  it("one save of two fields is one line naming both", async () => {
    const seen = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.workspaces set practice_areas = '{business,tax}', fee_models = '{hourly,flat}' where id = $1", [firm]);
      return lines(tx);
    });
    expect(seen).toEqual([
      {
        action: "firm.profile_changed",
        actor_label: "Marcus Ortiz",
        summary: "Changed the firm's practice areas and fee models",
        detail: { fields: ["practice_areas", "fee_models"] },
      },
    ]);
  });

  it("names size and states, and lists three fields with commas", async () => {
    const seen = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.workspaces set size = 'solo', states = '{NJ,NY}', fee_models = '{flat}' where id = $1", [firm]);
      return lines(tx);
    });
    expect(seen.map((l) => l.summary)).toEqual(["Changed the firm's size, states and fee models"]);
  });

  it("names one field alone", async () => {
    const seen = await asUser(db, MARCUS, async (tx) => {
      await tx.query("update public.workspaces set size = null where id = $1", [firm]);
      return lines(tx);
    });
    expect(seen.map((l) => l.summary)).toEqual(["Changed the firm's size"]);
  });

  it("opening new matters to the firm is its own line, and so is closing them again", async () => {
    const seen = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.workspaces set new_matter_access = 'open' where id = $1", [firm]);
      await tx.query("update public.workspaces set new_matter_access = 'team' where id = $1", [firm]);
      return lines(tx);
    });
    expect(seen.map((l) => [l.action, l.summary, l.detail])).toEqual([
      ["firm.new_matter_access_changed", "New matters are now open to the firm", { from: "team", to: "open" }],
      ["firm.new_matter_access_changed", "New matters are now open to their team only", { from: "open", to: "team" }],
    ]);
  });

  it("a save that changes nothing writes nothing", async () => {
    const seen = await asUser(db, MARCUS, async (tx) => {
      await tx.query(
        "update public.workspaces set name = name, timezone = timezone, size = size, states = states, practice_areas = practice_areas, fee_models = fee_models, new_matter_access = new_matter_access where id = $1",
        [firm],
      );
      return lines(tx, ["firm.profile_changed", "firm.new_matter_access_changed", "firm.renamed", "firm.timezone_changed"]);
    });
    expect(seen).toEqual([]);
  });

  it("a personal workspace has no profile lines", async () => {
    const personal = (
      await db.query<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [RACHEL])
    ).rows[0]!.id;
    await db.query("update public.workspaces set practice_areas = '{tax}' where id = $1", [personal]);
    const r = await db.query("select 1 from public.audit_events where workspace_id = $1", [personal]);
    expect(r.rows).toHaveLength(0);
  });
});

describe("the seeded firm", () => {
  it("comes with its profile, and its log starts with its creation", async () => {
    const seeded = await createTestDb();
    await seedTestFirm(seeded);
    const row = await seeded.query(PROFILE, [SEED.firmId]);
    expect(row.rows[0]).toEqual({
      size: "11_50",
      states: ["NJ", "NY"],
      practice_areas: ["business", "employment", "estate_planning", "litigation"],
      fee_models: ["hourly", "flat", "contingency"],
      new_matter_access: "team",
    });
    const log = await seeded.query<{ action: string }>(
      "select action from public.audit_events where workspace_id = $1 and action like 'firm.%'",
      [SEED.firmId],
    );
    expect(log.rows.map((r) => r.action)).toEqual(["firm.created"]);
  }, 120_000); // builds and seeds its own database
});
