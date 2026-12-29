import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A matter shared with somebody to view, through the pages' own actions: each says so in the same words, a change to
 * many leaves it as it is, and what's their own still works. Against a local Postgres on disk with the seeded firm. The
 * guard itself is proven table by table in packages/db/test/view-only.test.ts. Nothing in the app gives such a share yet,
 * so the tests write it.
 *
 * Dana owns the firm and leads the matter. Alex is an attorney on no matter's team.
 */

let db: SpectorDb | null = null;
const { dana, sam } = SEED.people;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [ALEX]: "attorney" };
let signedIn: string = dana;

const viewer = () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" } });
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({ administers: (role: string) => role === "owner" || role === "admin", getViewer: async () => viewer() }));

const { addPerson, createMatter, unlinkPerson } = await import("../clients/connect-actions");
const { saveProperty } = await import("../clients/property-actions");
const { bulkDelete, bulkUpdate } = await import("../clients/bulk-actions");
const { logActivity, pinNote } = await import("../clients/activity-actions");
const { createTask, editTask, setTaskDone } = await import("../clients/task-actions");
const { createWaitingItem } = await import("../clients/follow-through-actions");
const { deleteRecord, setFollowing } = await import("../clients/record-actions");
const { addParty, checkConflicts, moveMatter } = await import("./actions");
const { viewOnly } = await import("@/server/crm/view-only");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const MATTER = "You can view this matter, not change it.";
const CLIENT = "You can view this client, not change it.";
let dir: string;
let n = 0;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = async <T,>(who: string, run: () => Promise<T>): Promise<T> => {
  signedIn = who;
  try {
    return await run();
  } finally {
    signedIn = dana;
  }
};

/** A client of its own with a matter only its team opens, which Dana leads. */
async function make(): Promise<{ client: string; matter: string }> {
  const client = (await q<{ id: string }>(
    "insert into public.clients (workspace_id, kind, name, status, responsible_id, created_by) values ($1, 'organization', $2, 'client', $3, $3) returning id",
    [SEED.firmId, `Marlowe Freight ${++n}`, dana]))[0]!.id;
  const made = await createMatter({ clientId: client, name: `Lease ${n}`, number: `V-${n}`, practiceArea: null, leadId: dana });
  if (!made.ok) throw new Error(made.message);
  return { client, matter: made.id };
}
const share = (at: { matter?: string; client?: string }, level: "viewer" | "member" = "viewer") =>
  q("insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, level, granted_by, created_at) values ($1, $2, $3, $4, $5, $6, now())", [
    SEED.firmId, ALEX, at.matter ?? null, at.client ?? null, level, dana,
  ]);
const held = async (m: string) => (await q<{ jurisdiction: string | null; gone: boolean }>("select jurisdiction, deleted_at is not null as gone from public.matters where id = $1", [m]))[0];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-view-only-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await q("insert into public.profiles (id, email, display_name) values ($1, 'alex@example.com', 'Alex Kim') on conflict (id) do update set display_name = 'Alex Kim'", [ALEX]);
  await q("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '1 day')", [SEED.firmId, ALEX]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

const task = (matter: string, assigneeId: string, title = "Call the clerk") =>
  ({ title, dueAt: null, reminder: "none" as const, assigneeId, target: { object: "matter" as const, id: matter } });

describe("what the page asks", () => {
  it("says who can only look, and who to ask", async () => {
    const { client, matter } = await make();
    await share({ matter });
    expect(await as(ALEX, () => viewOnly("matter", matter))).toEqual({ ask: "Dana Okafor" });
    expect(await as(ALEX, () => viewOnly("client", client))).toEqual({ ask: "Dana Okafor" });
    expect([await viewOnly("matter", matter), await viewOnly("client", client)]).toEqual([null, null]);
    // Nobody leads it, or is responsible for the client: whoever shared it.
    await q("update public.matters set lead_id = null where id = $1", [matter]);
    await q("update public.clients set responsible_id = null where id = $1", [client]);
    await q("update public.access_grants set granted_by = $2 where matter_id = $1", [matter, sam]);
    expect(await as(ALEX, () => viewOnly("matter", matter))).toEqual({ ask: "Sam Reyes" });
    expect(await as(ALEX, () => viewOnly("client", client))).toEqual({ ask: "Sam Reyes" });
    // Shared to work on as well: it's theirs to change.
    await share({ client }, "member");
    expect(await as(ALEX, () => viewOnly("matter", matter))).toBeNull();
    expect(await viewOnly("matter", "not-an-id")).toBeNull();
  });
});

describe("a matter somebody can view", () => {
  it("is refused in the same words wherever they'd change it", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const made = await createTask(task(matter, dana));
    if (!made.ok) throw new Error(made.message);
    const [t] = await q<{ id: string }>("select id from public.tasks where matter_id = $1", [matter]);
    const [note] = await q<{ id: string }>("insert into public.activities (workspace_id, matter_id, kind, body, created_by) values ($1, $2, 'note', 'Read first', $3) returning id", [SEED.firmId, matter, dana]);
    const [stage] = await q<{ now: string; next: string }>(
      `select m.intake_stage_id as now, (select s.id from public.pipeline_stages s where s.pipeline_id = c.pipeline_id and s.position > c.position order by s.position limit 1) as next
       from public.matters m join public.pipeline_stages c on c.id = m.intake_stage_id where m.id = $1`, [matter]);
    const target = { object: "matter" as const, id: matter };

    await as(ALEX, async () => {
      const said = {
        property: await saveProperty({ ...target, property: "jurisdiction", expected: null, value: "NY" }),
        task: await createTask(task(matter, ALEX)),
        edit: await editTask(t!.id, task(matter, dana, "Mine")),
        done: await setTaskDone(t!.id, true),
        pin: await pinNote(target, note!.id),
        party: await addParty({ matterId: matter, role: "witness", who: { kind: "organization", name: "Tidewater Freight" } }),
        another: await createMatter({ clientId: client, name: "Another", number: `V-${++n}`, practiceArea: null, leadId: ALEX }),
      };
      for (const [what, r] of Object.entries(said)) {
        expect([what, r]).toEqual([what, expect.objectContaining({ ok: false, message: what === "another" ? CLIENT : MATTER })]);
      }
      expect(await moveMatter({ id: matter, stageId: stage!.next, expectedStageId: stage!.now })).toEqual({ ok: false, reason: "view_only" });
      expect(await checkConflicts(matter)).toEqual({ ok: false, reason: "view_only" });
      expect(await deleteRecord(target)).toEqual({ ok: false, reason: "view_only" });
      // Theirs: following it, for what they hear of.
      expect(await setFollowing(target, true)).toEqual({ ok: true });
    });
    expect(await held(matter)).toEqual({ jurisdiction: null, gone: false });
    expect(await q("select title, completed_at from public.tasks where matter_id = $1", [matter])).toEqual([{ title: "Call the clerk", completed_at: null }]);
  });

  it("leaves its client as it is too, and who its contacts are", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const [ines] = await q<{ id: string }>("insert into public.people (workspace_id, client_id, first_name, created_by) values ($1, $2, 'Ines', $3) returning id", [SEED.firmId, client, dana]);
    await as(ALEX, async () => {
      expect(await saveProperty({ object: "client", id: client, property: "industry", expected: null, value: "Freight" })).toEqual({ ok: false, reason: "invalid", message: CLIENT });
      expect(await unlinkPerson({ clientId: client, personId: ines!.id })).toEqual({ ok: false, message: CLIENT });
      expect(await addPerson({ clientId: client, firstName: "Omar", roles: [] })).toEqual({ ok: false, message: CLIENT });
    });
    expect(await q("select first_name from public.people where client_id = $1", [client])).toEqual([{ first_name: "Ines" }]);
  });

  it("isn't given to them to work on, and whoever tries is told what to do first", async () => {
    const { matter } = await make();
    await share({ matter });
    const FIRST = "They can view this matter, not work on it. Share it with them to work on first.";
    expect(await createTask(task(matter, ALEX))).toEqual({ ok: false, message: FIRST });
  });
});

describe("a change to many", () => {
  it("does the ones they work on, leaves the ones they view, and says how many", async () => {
    const [seen, own, other] = [await make(), await make(), await make()];
    await share({ matter: seen.matter });
    await share({ matter: own.matter }, "member");
    const set = (ids: string[]) => as(ALEX, () => bulkUpdate({ object: "matter", target: { ids }, property: "jurisdiction", value: "NY" }));
    expect(await set([seen.matter, own.matter])).toMatchObject({ ok: true, changed: 1, viewed: 1, undo: [{ before: null, ids: [own.matter] }] });
    expect([(await held(seen.matter))!.jurisdiction, (await held(own.matter))!.jurisdiction]).toEqual([null, "NY"]);
    expect(await set([seen.matter])).toMatchObject({ ok: true, changed: 0, unchanged: 0, viewed: 1, undo: [] });
    // Everybody else's changes are as they were.
    expect(await bulkUpdate({ object: "matter", target: { ids: [seen.matter, other.matter] }, property: "jurisdiction", value: "NJ" })).toMatchObject({ ok: true, changed: 2 });

    const gone = await as(ALEX, () => bulkDelete({ object: "matter", target: { ids: [seen.matter, own.matter] } }));
    expect(gone).toMatchObject({ ok: true, deleted: { ids: [own.matter] }, refused: [{ id: seen.matter, reason: "view_only" }] });
    expect([(await held(seen.matter))!.gone, (await held(own.matter))!.gone]).toEqual([false, true]);
  });

  it("does the same for clients", async () => {
    const [seen, own] = [await make(), await make()];
    await share({ client: seen.client });
    await share({ client: own.client }, "member");
    const set = await as(ALEX, () => bulkUpdate({ object: "client", target: { ids: [seen.client, own.client] }, property: "industry", value: "Freight" }));
    expect(set).toMatchObject({ ok: true, changed: 1, viewed: 1 });
    expect(await q("select id from public.clients where industry = 'Freight' and id = any($1::uuid[])", [[seen.client, own.client]])).toEqual([{ id: own.client }]);
  });
});

it("a wait and a note say it too", async () => {
  const { matter } = await make();
  await share({ matter });
  await as(ALEX, async () => {
    const wait = await createWaitingItem({ matterId: matter, expectedResult: "Signed lease", counterparty: "Acme", ownerId: dana, reviewOn: "2027-01-15" });
    const note = await logActivity({ kind: "note", target: { object: "matter", id: matter }, body: "Spoke to them" });
    expect([wait, note]).toEqual([{ ok: false, message: MATTER }, { ok: false, message: MATTER }]);
  });
});
