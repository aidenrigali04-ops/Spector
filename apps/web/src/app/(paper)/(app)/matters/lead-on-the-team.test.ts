import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Choosing who leads a matter, from every place it's chosen: they can open it afterwards, and the person who chose is
 * told so, or is told why it couldn't be. Against a local Postgres on disk with the seeded firm. The rule itself is
 * proven in packages/db/test/lead-on-the-team.test.ts.
 *
 * Dana owns the firm. Sam is an attorney, Priya a paralegal, Alex an attorney on no matter's team.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [priya]: "paralegal", [ALEX]: "attorney" };
let signedIn: string = dana;

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" } }),
}));

const { createMatter } = await import("../clients/connect-actions");
const { saveProperty } = await import("../clients/property-actions");
const { bulkRevert, bulkUpdate } = await import("../clients/bulk-actions");
const { addLeadToTeam, fillAndMove } = await import("./actions");
const { leadShutOut } = await import("@/server/crm/matter-lead");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let n = 0;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const team = async (m: string) => (await q<{ who: string }>("select user_id::text || ' ' || role as who from public.matter_team where matter_id = $1 order by 1", [m])).map((t) => t.who);
const leadOf = async (m: string) => (await q<{ lead_id: string | null }>("select lead_id from public.matters where id = $1", [m]))[0]!.lead_id;
const opens = async (who: string, m: string) => (await db!.asMember(who, (x) => x.query("select 1 from public.matters where id = $1", [m]))).rows.length === 1;
/** A matter only its team opens, which Dana makes and leads. */
async function make(name: string, leadId: string = dana) {
  signedIn = dana;
  const made = await createMatter({ clientId: SEED.clients.bellhaven, name, number: `T-${++n}`, practiceArea: null, leadId });
  if (!made.ok) throw new Error(made.message);
  return made.id;
}
const setLead = async (m: string, who: string | null) => saveProperty({ object: "matter", id: m, property: "lead_id", expected: await leadOf(m), value: who });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-lead-on-the-team-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await q("insert into public.profiles (id, email, display_name) values ($1, 'alex@example.com', 'Alex Kim') on conflict (id) do update set display_name = 'Alex Kim'", [ALEX]);
  await q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [SEED.firmId, ALEX]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

describe("choosing a matter's lead attorney", () => {
  it("as it's made puts them on its team", async () => {
    const m = await make("Dock lease", ALEX);
    expect(await team(m)).toEqual([`${ALEX} lead`, `${dana} lead`].sort());
    expect(await opens(ALEX, m)).toBe(true);
  });

  it("on its page puts them on its team, and says so once", async () => {
    const m = await make("Crane hire");
    expect(await opens(ALEX, m)).toBe(false);
    expect(await setLead(m, ALEX)).toEqual({ ok: true, value: ALEX, joined: "Alex Kim" });
    expect(await opens(ALEX, m)).toBe(true);
    // Back to Dana, who's on the team already, and to Alex, who still is.
    expect(await setLead(m, dana)).toEqual({ ok: true, value: dana });
    expect(await setLead(m, ALEX)).toEqual({ ok: true, value: ALEX });
    expect(await setLead(m, null)).toEqual({ ok: true, value: null });
  });

  it("says why when the matter is walled, or the person choosing can't add them", async () => {
    // Ridgeway's acquisition is walled to Dana and Sam.
    expect(await setLead(ridgewayAcquisition, ALEX)).toEqual({ ok: false, reason: "invalid", message: "Only this matter's team can open it. Add them to the team first." });
    expect(await leadOf(ridgewayAcquisition)).toBe(dana);
    // Priya works on the lease renewal and doesn't lead its team.
    signedIn = priya;
    expect(await setLead(leaseRenewal, ALEX)).toEqual({ ok: false, reason: "invalid", message: "They can't open this matter. Ask whoever leads its team to add them first." });
    // The whole firm opens the contract dispute, so she can choose anyone there.
    expect(await setLead(contractDispute, ALEX)).toEqual({ ok: true, value: ALEX });
    expect(await team(contractDispute)).not.toContain(`${ALEX} lead`);
  });

  it("where a stage asks for one says so too", async () => {
    const m = await make("Yard survey");
    await q("update public.matters set lead_id = null where id = $1", [m]);
    const [stage] = await q<{ id: string; now: string }>(
      `select s.id, m.intake_stage_id as now from public.matters m join public.pipeline_stages here on here.id = m.intake_stage_id
       join public.pipeline_stages s on s.pipeline_id = here.pipeline_id and s.id <> here.id and s.kind = 'active' where m.id = $1 order by s.position limit 1`,
      [m],
    );
    expect(await fillAndMove({ id: m, stageId: stage!.id, expectedStageId: stage!.now, values: { lead_id: ALEX } })).toEqual({ ok: true, joined: "Alex Kim" });
    expect(await opens(ALEX, m)).toBe(true);
  });

  it("where a stage asks for one says so too when the matter then stays where it was", async () => {
    const m = await make("Slip survey");
    await q("update public.matters set lead_id = null where id = $1", [m]);
    const [stage] = await q<{ now: string }>("select intake_stage_id as now from public.matters where id = $1", [m]);
    const moved = await fillAndMove({ id: m, stageId: "00000000-0000-4000-8000-00000000dead", expectedStageId: stage!.now, values: { lead_id: ALEX } });
    expect(moved).toMatchObject({ ok: false, joined: "Alex Kim" });
    expect(await opens(ALEX, m)).toBe(true);
  });
});

describe("Assign lead on several matters", () => {
  it("says whose teams they joined and which were left out, and Undo takes the places back", async () => {
    const ids = [await make("Berth one"), await make("Berth two"), ridgewayAcquisition];
    const target = { ids };
    const done = await bulkUpdate({ object: "matter", target, property: "lead_id", value: ALEX });
    expect(done).toMatchObject({ ok: true, changed: 2, unchanged: 0, joined: 2, refused: { ids: [ridgewayAcquisition], names: [expect.stringContaining("Ridgeway")] } });
    if (!done.ok) throw new Error(done.message);
    expect(done.undo).toEqual([{ before: dana, ids: expect.arrayContaining(ids.slice(0, 2)), team: "joined" }]);
    for (const m of ids.slice(0, 2)) expect(await opens(ALEX, m)).toBe(true);

    expect(await bulkRevert({ object: "matter", property: "lead_id", value: ALEX, undo: done.undo })).toEqual({ ok: true, count: 2, skipped: 0, kept: 0 });
    for (const m of ids.slice(0, 2)) {
      expect(await leadOf(m)).toBe(dana);
      expect(await opens(ALEX, m)).toBe(false);
    }
  });

  it("leaves everything as it was when none of them can be", async () => {
    signedIn = sam;
    const none = await bulkUpdate({ object: "matter", target: { ids: [ridgewayAcquisition] }, property: "lead_id", value: ALEX });
    expect(none).toMatchObject({ ok: true, changed: 0, unchanged: 0, joined: 0, refused: { ids: [ridgewayAcquisition] }, undo: [] });
  });

  it("lets them into one they lead already and can't open, and Undo takes that back too", async () => {
    const [shut, led] = [await make("Berth three", ALEX), await make("Berth four", ALEX)];
    await q("delete from public.matter_team where matter_id = $1 and user_id = $2", [shut, ALEX]);
    const done = await bulkUpdate({ object: "matter", target: { ids: [shut, led] }, property: "lead_id", value: ALEX });
    expect(done).toMatchObject({ ok: true, changed: 1, unchanged: 1, joined: 1, refused: { ids: [] }, undo: [{ before: ALEX, ids: [shut], team: "joined" }] });
    expect(await opens(ALEX, shut)).toBe(true);
    if (!done.ok) throw new Error(done.message);
    expect(await bulkRevert({ object: "matter", property: "lead_id", value: ALEX, undo: done.undo })).toEqual({ ok: true, count: 1, skipped: 0, kept: 0 });
    expect(await leadOf(shut)).toBe(ALEX);
    expect(await opens(ALEX, shut)).toBe(false);
  });
});

describe("a lead who can't open the matter", () => {
  it("is said on its page, where whoever manages the team can add them", async () => {
    const m = await make("Old wharf", ALEX);
    await q("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [m, SEED.firmId, sam, dana]);
    expect(await leadShutOut(m)).toBeNull();
    await q("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, ALEX]);
    expect(await leadShutOut(m)).toBe("add");

    signedIn = sam;
    expect(await leadShutOut(m)).toBe("ask");
    expect(await addLeadToTeam({ id: m, leadId: ALEX })).toBe("denied");
    expect(await opens(ALEX, m)).toBe(false);

    signedIn = dana;
    expect(await addLeadToTeam({ id: m, leadId: ALEX })).toBe("added");
    expect(await opens(ALEX, m)).toBe(true);
    expect(await leadShutOut(m)).toBeNull();
    expect(await leadShutOut("not-a-matter")).toBeNull();
    expect(await addLeadToTeam({ id: "not-a-matter", leadId: ALEX })).toBe("failed");
  });

  it("is the only one the page adds: nobody, when somebody else leads it by now", async () => {
    const m = await make("New wharf", ALEX);
    await q("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, ALEX]);
    // Sam opens it through a share, and leads it since the page was read.
    await db!.asMember(dana, (x) => x.query("select public.share_matter($1, $2)", [m, sam]));
    await db!.asServer(async (x) => {
      await x.query("select set_config('spector.lead_put_back', 'on', true)");
      await x.query("update public.matters set lead_id = $2 where id = $1", [m, sam]);
    });
    const before = await team(m);
    expect(await addLeadToTeam({ id: m, leadId: ALEX })).toBe("changed");
    expect(await team(m)).toEqual(before);
    await q("update public.matters set lead_id = null where id = $1", [m]);
    expect(await addLeadToTeam({ id: m, leadId: sam })).toBe("changed");
    expect(await team(m)).toEqual(before);
  });
});
