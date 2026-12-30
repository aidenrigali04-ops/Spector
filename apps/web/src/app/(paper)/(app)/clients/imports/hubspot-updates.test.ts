import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubspotImportPart } from "@/server/crm/hubspot-import";

/**
 * Keep up to date, against the real local database and a stand-in for HubSpot: what a change there does here, that nothing
 * somebody did in Spector is written over, and that it's one person's, once an hour, all or nothing, there or away.
 */
const { dana, sam } = SEED.people;
let db: SpectorDb | null = null;
let signedIn: string = dana;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: "attorney", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

/** HubSpot: each record's values, the connection, and something to do while it's being read. */
const hubspot = {
  account: "1",
  trouble: null as null | "expired" | "not_connected" | "failed",
  /** A member whose own connection isn't the one above. */
  theirs: new Map<string, { account?: string; trouble?: "failed" }>(),
  companies: new Map<string, Record<string, string>>(),
  contacts: new Map<string, Record<string, string>>(),
  asked: [] as { kind: string; properties: string[]; ids: string[]; since: string }[],
  /** When a record last changed there. One that isn't here is always among what's changed. */
  changedAt: new Map<string, number>(),
  meanwhile: null as null | (() => Promise<unknown>),
  /** Those made there lately, in every stage, and how each time they were asked for. */
  made: { companies: [] as string[], contacts: [] as string[], more: false },
  askedNew: [] as { kind: string; stages: string[]; since: string }[],
  newFails: null as Error | null,
};
const property = (name: string, p: object = {}) => ({ name, label: name, type: "string", fieldType: "text", options: [], own: false, calculated: false, readOnly: false, money: false, ...p });
vi.mock("@/lib/integrations/hubspot-reader", () => ({
  withHubspotOf: async ({ userId }: { userId: string }, read: (deps: unknown) => Promise<unknown>) => {
    const why = hubspot.theirs.get(userId)?.trouble ?? hubspot.trouble;
    return why ? { ok: false, why } : { ok: true, data: await read({ userId }) };
  },
}));
vi.mock("@/lib/integrations/hubspot", async (original) => ({
  ...(await original<typeof import("@/lib/integrations/hubspot")>()),
  readAccount: async ({ userId }: { userId: string }) => ({ id: hubspot.theirs.get(userId)?.account ?? hubspot.account, host: "app.hubspot.com" }),
  readProperties: async (_: unknown, kind: string) =>
    kind === "companies" ? [property("name"), property("phone"), property("industry"), property("lifecyclestage", { type: "enumeration" })] : [property("firstname"), property("lastname"), property("email"), property("phone")],
  readNew: async (_: unknown, kind: "companies" | "contacts", stages: string[], since: Date) => {
    hubspot.askedNew.push({ kind, stages: [...stages].sort(), since: since.toISOString() });
    if (hubspot.newFails) throw hubspot.newFails;
    return { ids: hubspot.made[kind], more: hubspot.made.more };
  },
  readChanged: async (_: unknown, kind: "companies" | "contacts", properties: string[], ids: string[], since: Date) => {
    hubspot.asked.push({ kind, properties, ids: [...ids].sort(), since: since.toISOString() });
    await hubspot.meanwhile?.();
    return ids.flatMap((id) => (hubspot[kind].has(id) && (hubspot.changedAt.get(id) ?? Infinity) >= since.getTime() ? [{ id, values: hubspot[kind].get(id)! }] : []));
  },
}));
process.env.WORKOS_API_KEY = "sk_test_stand_in";
process.env.SPECTOR_INTEGRATIONS = "hubspot";

const { importFromHubspot } = await import("@/server/crm/hubspot-import");
const { checkHubspot, checkHubspotForAll, readUpdates, setUpdates } = await import("@/server/crm/hubspot-updates");
const { alreadyHere } = await import("@/server/crm/hubspot-setup");
const { importHistory } = await import("@/server/crm/imports");
const { inbox } = await import("@/server/notifications");
const { HubspotError } = await import("@/lib/integrations/hubspot");
const { undoImport } = await import("../import-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let n = 0;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const one = async <T,>(sql: string, params: unknown[] = []) => (await q<{ v: T }>(sql, params))[0]?.v as T;
const who = (userId = signedIn, imports = true) => ({ userId, firmId: SEED.firmId, timeZone: "America/New_York", imports });

const COLUMNS = { companies: { name: "name", phone: "phone", industry: "industry", lifecyclestage: "status" }, contacts: { firstname: "first_name", lastname: "last_name", email: "email", phone: "phone" } };
/** Brings in HubSpot's records of a kind as they are now, as the import page sends them. */
async function bring(kind: "companies" | "contacts", ids: string[], onMatch: "fill" | "skip" | "update" = "fill", readFrom = new Date(), stages: HubspotImportPart["stages"] = { lead: "lead", customer: "client" }, dry = false) {
  const headers = Object.keys(COLUMNS[kind]);
  const status: Record<string, string> = { lead: "Lead", customer: "Client" };
  const part: HubspotImportPart = {
    from: kind,
    object: kind === "companies" ? "client" : "person",
    headers,
    mapping: COLUMNS[kind],
    make: [],
    restore: [],
    rows: ids.map((id, i) => ({ n: i + 2, cells: headers.map((h) => (h === "lifecyclestage" ? (status[hubspot[kind].get(id)![h] ?? ""] ?? "") : (hubspot[kind].get(id)![h] ?? ""))) })),
    ids,
    companies: null,
    sources: headers,
    stages,
  };
  const done = await importFromHubspot({ account: { id: hubspot.account, host: "app.hubspot.com" }, readFrom: readFrom.toISOString(), parts: [part], onMatch, dry }, { userId: signedIn, firmId: SEED.firmId });
  if (!done.ok) throw new Error(done.message);
  return done.result.parts[0]!;
}
/** An hour goes by. */
const later = () => q("update public.integration_updates set tried_at = tried_at - interval '61 minutes'");
const look = async (member = who()) => {
  await later();
  return checkHubspot(member);
};
const client = (name: string) => q<{ id: string; phone: string | null; industry: string | null; status: string }>("select id, phone, industry, status from public.clients where name = $1 and deleted_at is null", [name]).then((r) => r[0]!);
const edit = (id: string, set: string, value: string | null) => q(`update public.clients set ${set} = $2 where id = $1`, [id, value]);
const runs = () => one<number>("select count(*)::int as v from public.import_runs");
const row = (user = signedIn) => one<{ is_on: boolean; stopped: string | null; changed: number; checked: boolean }>("select jsonb_build_object('is_on', is_on, 'stopped', stopped, 'changed', changed, 'checked', checked_at is not null) as v from public.integration_updates where user_id = $1", [user]);

/** A phone number of the last company's: nobody is matched to another test's by it. */
const tel = (last: string) => `617-${200 + n}-${last}`;
/** A company in HubSpot that came in, with updates on. */
async function company(but: Record<string, string> = {}) {
  const id = `c${++n}`;
  const values = { phone: tel("0100"), industry: "Boats", lifecyclestage: "lead", ...but };
  const name = `Tern ${n} Marine`;
  hubspot.companies.set(id, { name, ...values });
  await bring("companies", [id]);
  expect(await setUpdates(who(), true)).toMatchObject({ ok: true, now: { on: true } });
  return { id, name, there: (change: Record<string, string>) => hubspot.companies.set(id, { ...hubspot.companies.get(id)!, ...change }), here: () => client(name) };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-hubspot-updates-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  signedIn = dana;
  await q("delete from public.integration_updates");
  Object.assign(hubspot, { account: String(Number(hubspot.account) + 1), trouble: null, asked: [], meanwhile: null, made: { companies: [], contacts: [], more: false }, askedNew: [], newFails: null });
  hubspot.companies.clear();
  hubspot.contacts.clear();
  hubspot.changedAt.clear();
  hubspot.theirs.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a change in HubSpot", () => {
  it("comes to the client it came in as, in Import history, and once", async () => {
    const c = await company();
    c.there({ phone: tel("0199"), lifecyclestage: "customer" });
    expect(await look()).toEqual({ changed: 1 });
    expect(await c.here()).toMatchObject({ phone: tel("0199"), industry: "Boats", status: "client" });
    const [run] = await importHistory();
    expect(run).toMatchObject({ fileName: "HubSpot company changes", counts: { created: 0, updated: 1, skipped: 0, refused: 0 } });
    expect(await readUpdates(who())).toMatchObject({ on: true, stopped: null, changed: 1 });
    // Nothing new: nothing in Import history.
    const before = await runs();
    expect(await look()).toEqual({ changed: 0 });
    expect(await runs()).toBe(before);
    expect(await readUpdates(who())).toMatchObject({ changed: 0 });
  });

  it("leaves what somebody changed or cleared in Spector, and brings the rest", async () => {
    const c = await company();
    const { id } = await c.here();
    await edit(id, "phone", tel("0777"));
    await edit(id, "industry", null);
    c.there({ phone: tel("0199"), industry: "Ferries", lifecyclestage: "customer" });
    expect(await look()).toEqual({ changed: 1 });
    expect(await c.here()).toMatchObject({ phone: tel("0777"), industry: null, status: "client" });
    // And at the next change too.
    c.there({ phone: tel("0200"), industry: "Tugs" });
    expect(await look()).toEqual({ changed: 0 });
    expect(await c.here()).toMatchObject({ phone: tel("0777"), industry: null });
  });

  it("still comes to one whose formatting was tidied, and what somebody changed is theirs to choose", async () => {
    const c = await company();
    const { id } = await c.here();
    const differing = async () => (await readUpdates(who(), { differing: true }))!.differing?.n ?? 0;
    const before = await differing();
    // As accepting Data quality's fix leaves it.
    await edit(id, "phone", `(617) ${200 + n}-0100`);
    expect(await differing()).toBe(before);
    c.there({ phone: tel("0199") });
    expect(await look()).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));
    // Another number is somebody's own: it's counted, and HubSpot's next change leaves it.
    await edit(id, "phone", tel("0777"));
    expect(await differing()).toBe(before + 1);
    c.there({ phone: tel("0200") });
    expect(await look()).toEqual({ changed: 0 });
    // Taking HubSpot's, its changes come in again.
    await edit(id, "phone", tel("0200"));
    expect(await differing()).toBe(before);
    c.there({ phone: tel("0201") });
    expect(await look()).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0201"));
    // Only the switch counts them: it reads every record that came in.
    expect((await readUpdates(who()))!.differing).toBeNull();
  });

  it("isn't put back after an Undo, until it changes there again", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    expect(await look()).toEqual({ changed: 1 });
    const run = await one<string>("select id as v from public.import_runs order by created_at desc limit 1");
    expect(await undoImport(run)).toMatchObject({ ok: true, undone: { reverted: 1 } });
    expect((await c.here()).phone).toBe(tel("0100"));
    expect(await look()).toEqual({ changed: 0 });
    expect((await c.here()).phone).toBe(tel("0100"));
  });

  it("fills in what HubSpot didn't have, empties nothing, and never renames", async () => {
    const c = await company({ industry: "" });
    hubspot.companies.set(c.id, { name: "Another name", industry: "Boats" });
    expect(await look()).toEqual({ changed: 1 });
    expect(await c.here()).toMatchObject({ phone: tel("0100"), industry: "Boats" });
  });

  it("comes to a value an import left as it was, unless it was somebody's own", async () => {
    const c = await company();
    // HubSpot changed one, and a second import that skips what's there didn't take it. Spector's is still HubSpot's first.
    c.there({ phone: tel("0199") });
    await bring("companies", [c.id], "skip");
    expect((await c.here()).phone).toBe(tel("0100"));
    expect(await look()).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));
    // This one Spector had before HubSpot did, with a phone of its own.
    const name = `Gannet ${n} Freight`;
    await q("insert into public.clients (workspace_id, kind, name, status, phone, created_by) values ($1, 'organization', $2, 'client', $4, $3)", [SEED.firmId, name, dana, tel("0888")]);
    hubspot.companies.set("own", { name, phone: tel("0300") });
    await bring("companies", ["own"]);
    hubspot.companies.set("own", { name, phone: tel("0301") });
    expect(await look()).toEqual({ changed: 0 });
    expect((await client(name)).phone).toBe(tel("0888"));
  });

  it("is held against what the one before it left, where two companies are one client", async () => {
    const c = await company();
    hubspot.companies.set("twin", { name: c.name, phone: tel("0100"), industry: "Boats" });
    await bring("companies", ["twin"]);
    const { id } = await c.here();
    expect(await one<number>("select count(*)::int as v from public.integration_links where client_id = $1", [id])).toBe(2);
    c.there({ phone: tel("0111") });
    hubspot.companies.set("twin", { name: c.name, phone: tel("0222"), industry: "Ferries" });
    expect(await look()).toEqual({ changed: 1 });
    expect(await c.here()).toMatchObject({ phone: tel("0111"), industry: "Ferries" });
    expect(await look()).toEqual({ changed: 0 });
  });

  it("comes to a person as well, and not to a client that was deleted", async () => {
    const c = await company();
    hubspot.contacts.set("p1", { firstname: "Ada", lastname: `Tern ${n}`, email: `ada${n}@tern.example` });
    await bring("contacts", ["p1"]);
    hubspot.contacts.set("p1", { ...hubspot.contacts.get("p1")!, phone: tel("0400") });
    c.there({ phone: tel("0199") });
    await q("update public.clients set deleted_at = now() where id = $1", [(await c.here()).id]);
    expect(await look()).toEqual({ changed: 1 });
    expect(await one("select phone as v from public.people where email = $1", [`ada${n}@tern.example`])).toBe(tel("0400"));
    expect(hubspot.asked.map((a) => [a.kind, a.ids])).toEqual([["companies", []], ["contacts", ["p1"]]]);
  });
});

describe("when it looks", () => {
  it("is while it's on, at most once an hour, from where it got to", async () => {
    const c = await company();
    await setUpdates(who(), false);
    expect(await checkHubspot(who())).toBe("not_now");
    await setUpdates(who(), true);
    expect(await checkHubspot(who())).toEqual({ changed: 0 });
    c.there({ phone: tel("0199") });
    expect(await checkHubspot(who())).toBe("not_now");
    // Nor when they ask twice in half a minute.
    expect(await checkHubspot(who(), true)).toBe("not_now");
    await q("update public.integration_updates set tried_at = now() - interval '1 minute'");
    expect(await checkHubspot(who(), true)).toEqual({ changed: 1 });
    const [first, second] = hubspot.asked.map((a) => Date.parse(a.since));
    expect(second!).toBeGreaterThan(first!);
    expect(Date.now() - second!).toBeGreaterThan(5 * 60_000);
    expect(hubspot.asked[0]!.properties).toEqual(["name", "phone", "industry", "lifecyclestage"]);
  });

  it("goes back to the same moment when HubSpot didn't answer, and says nothing", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    const since = await one("select since as v from public.integration_updates");
    hubspot.trouble = "failed";
    expect(await look()).toBe("failed");
    expect(await row()).toMatchObject({ is_on: true, stopped: null, checked: false });
    expect(await one("select since as v from public.integration_updates")).toEqual(since);
    hubspot.trouble = null;
    expect(await look()).toEqual({ changed: 1 });
  });

  it("looks again from when an import's records were read, though a check has been past that since", async () => {
    const c = await company();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await q("update public.integration_updates set since = jsonb_build_object('companies', now() - interval '2 hours', 'contacts', now() - interval '3 hours')");
    // The import page read HubSpot an hour ago. It changed half an hour ago, and a check brought that.
    const old = hubspot.companies.get(c.id)!;
    c.there({ phone: tel("0199") });
    hubspot.changedAt.set(c.id, ago(30).getTime());
    expect(await look()).toEqual({ changed: 1 });
    // What the page read is brought in now, over the newer value.
    const now = hubspot.companies.get(c.id)!;
    hubspot.companies.set(c.id, old);
    await bring("companies", [c.id], "update", ago(60));
    hubspot.companies.set(c.id, now);
    expect((await c.here()).phone).toBe(tel("0100"));
    expect(await one("select (since ->> 'contacts')::timestamptz < now() - interval '2 hours' as v from public.integration_updates")).toBe(true);
    expect(await look()).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));
    // An import read since then doesn't move it on: only a check does.
    const since = await one("select since as v from public.integration_updates");
    await bring("companies", [c.id]);
    expect(await one("select since as v from public.integration_updates")).toEqual(since);
  });

  it("says why it has stopped, and carries on once they've connected again", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    for (const why of ["expired", "not_connected"] as const) {
      hubspot.trouble = why;
      expect(await look()).toBe("stopped");
      expect(await readUpdates(who())).toMatchObject({ on: true, stopped: why });
    }
    hubspot.trouble = null;
    const mine = hubspot.account;
    hubspot.account = "999999";
    expect(await look()).toBe("stopped");
    expect(await readUpdates(who())).toMatchObject({ stopped: "other_account" });
    hubspot.account = mine;
    // Connected again a moment later: it carries on at once when they're there, and by itself within the hour.
    expect(await checkHubspot(who())).toBe("not_now");
    expect(await checkHubspot(who(), true)).toEqual({ changed: 1 });
    expect(await readUpdates(who())).toMatchObject({ on: true, stopped: null });
    // Going again, it leaves HubSpot alone for half a minute as before.
    expect(await checkHubspot(who(), true)).toBe("not_now");
  });

  it("turns itself off for somebody who may no longer import", async () => {
    signedIn = sam;
    await company();
    await q("update public.workspace_members set role = 'paralegal' where user_id = $1", [sam]);
    try {
      expect(await look(who(sam, false))).toBe("not_now");
      expect(await row()).toMatchObject({ is_on: false, stopped: "not_allowed" });
      expect(hubspot.asked).toEqual([]);
    } finally {
      await q("update public.workspace_members set role = 'attorney' where user_id = $1", [sam]);
    }
  });

  it("asks nobody anything where HubSpot is off", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    process.env.SPECTOR_INTEGRATIONS = "";
    try {
      expect([await look(), await readUpdates(who()), await setUpdates(who(), true)]).toEqual(["not_now", null, { ok: false, keeper: null }]);
    } finally {
      process.env.SPECTOR_INTEGRATIONS = "hubspot";
    }
    expect(hubspot.asked).toEqual([]);
  });
});

describe("while nobody has Spector open", () => {
  const NONE = { checked: 0, changed: 0, stopped: 0, failed: 0, waiting: 0 };
  /** A run of the schedule: nobody is signed in. */
  const run = async (time = 60_000) => {
    const was = signedIn;
    signedIn = "nobody";
    try {
      return await checkHubspotForAll(Date.now() + time);
    } finally {
      signedIn = was;
    }
  };

  it("comes in as the member who turned it on, once an hour, whoever the schedule runs for", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));
    expect(await one("select created_by as v from public.import_runs order by created_at desc limit 1")).toBe(dana);
    // Looked at a moment ago, by this or by their own page.
    c.there({ phone: tel("0200") });
    expect(await run()).toEqual(NONE);
    await later();
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1 });
    await setUpdates(who(), false);
    await later();
    expect(await run()).toEqual(NONE);
  });

  it("tries one that has stopped once a day, and it carries on", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    hubspot.trouble = "expired";
    expect(await run()).toEqual({ ...NONE, stopped: 1 });
    hubspot.trouble = null;
    await later();
    expect(await run()).toEqual(NONE);
    await q("update public.integration_updates set tried_at = now() - interval '25 hours'");
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1 });
    expect(await row()).toMatchObject({ is_on: true, stopped: null });
  });

  /** Dana's and Sam's, each of an account of their own, Sam's left the longest. */
  async function two() {
    const danas = await company();
    hubspot.theirs.set(dana, { account: hubspot.account });
    signedIn = sam;
    hubspot.account = `${hubspot.account}00`;
    const sams = await company();
    hubspot.theirs.set(sam, { account: hubspot.account });
    for (const c of [danas, sams]) c.there({ industry: "Ferries" });
    await q("update public.integration_updates set tried_at = now() - case when user_id = $1 then interval '3 hours' else interval '2 hours' end", [sam]);
    return { danas, sams };
  }

  it("goes on to the next when one can't be read", async () => {
    const { danas, sams } = await two();
    hubspot.theirs.get(sam)!.trouble = "failed";
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1, failed: 1 });
    expect([(await danas.here()).industry, (await sams.here()).industry]).toEqual(["Ferries", "Boats"]);
    // Nothing is lost by it: the next one brings it.
    delete hubspot.theirs.get(sam)!.trouble;
    await later();
    expect(await run()).toEqual({ ...NONE, checked: 2, changed: 1 });
    expect((await sams.here()).industry).toBe("Ferries");
  });

  it("leaves those it has no time for to the next run, which takes the one left longest first", async () => {
    const { danas, sams } = await two();
    expect(await run(-1)).toEqual({ ...NONE, waiting: 2 });
    expect(hubspot.asked).toEqual([]);
    // Time runs out while the first is being read: that one is finished.
    const now = vi.spyOn(Date, "now");
    hubspot.meanwhile = async () => void now.mockReturnValue(new Date().getTime() + 3_600_000);
    try {
      expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1, waiting: 1 });
    } finally {
      now.mockRestore();
      hubspot.meanwhile = null;
    }
    expect([(await danas.here()).industry, (await sams.here()).industry]).toEqual(["Boats", "Ferries"]);
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1 });
    expect((await danas.here()).industry).toBe("Ferries");
  });

  it("checks a member once when two run together", async () => {
    await two();
    const both = await Promise.all([run(), run()]);
    expect([both[0]!.checked + both[1]!.checked, both[0]!.changed + both[1]!.changed]).toEqual([2, 2]);
    expect(hubspot.asked.filter((a) => a.kind === "companies")).toHaveLength(2);
  });

  it("touches nothing the member can't open", async () => {
    signedIn = sam;
    const [open, walled] = [await company(), await company()];
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Tern inquiry', 'walled', $3, $3)", [SEED.firmId, (await walled.here()).id, dana]);
    for (const c of [open, walled]) c.there({ industry: "Ferries" });
    expect(await run()).toEqual({ ...NONE, checked: 1, changed: 1 });
    expect([(await open.here()).industry, (await walled.here()).industry]).toEqual(["Ferries", "Boats"]);
    // HubSpot isn't asked about it either.
    expect(hubspot.asked.flatMap((a) => a.ids)).toEqual([open.id]);
  });

  it("is over for somebody who has left the firm, even while HubSpot is being read", async () => {
    const [kit, lee] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of [kit, lee]) {
      await q("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);
      await q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [SEED.firmId, id]);
    }
    const leaves = (id: string) => q("delete from public.workspace_members where user_id = $1", [id]);
    signedIn = kit;
    const kits = await company();
    kits.there({ industry: "Ferries" });
    await leaves(kit);
    expect(await run()).toEqual(NONE);
    expect(hubspot.asked).toEqual([]);
    signedIn = lee;
    hubspot.account = `${hubspot.account}00`;
    const lees = await company();
    lees.there({ industry: "Ferries" });
    hubspot.meanwhile = () => leaves(lee);
    expect(await run()).toEqual(NONE);
    expect(hubspot.asked).not.toEqual([]);
    expect([(await kits.here()).industry, (await lees.here()).industry]).toEqual(["Boats", "Boats"]);
  });

  it("turns off the one of somebody who may no longer import, by the role they have now", async () => {
    signedIn = sam;
    await company();
    await q("update public.workspace_members set role = 'paralegal' where user_id = $1", [sam]);
    try {
      expect(await run()).toEqual(NONE);
      expect(await row(sam)).toMatchObject({ is_on: false, stopped: "not_allowed" });
      expect(hubspot.asked).toEqual([]);
    } finally {
      await q("update public.workspace_members set role = 'attorney' where user_id = $1", [sam]);
    }
  });

  it("asks nobody anything where HubSpot is off", async () => {
    await company();
    process.env.SPECTOR_INTEGRATIONS = "";
    try {
      expect(await run()).toEqual(NONE);
    } finally {
      process.env.SPECTOR_INTEGRATIONS = "hubspot";
    }
    expect(hubspot.asked).toEqual([]);
  });
});

describe("whose it is", () => {
  it("is one person's in a firm, and a colleague is told who's", async () => {
    const c = await company();
    signedIn = sam;
    await bring("companies", [c.id]);
    const name = await one<string>("select display_name as v from public.profiles where id = $1", [dana]);
    expect(await setUpdates(who(sam), true)).toEqual({ ok: false, keeper: name });
    expect(await row(sam)).toMatchObject({ is_on: false });
  });

  it("saves nothing once a colleague has taken over while HubSpot was being read, or it was turned off", async () => {
    const c = await company();
    signedIn = sam;
    await bring("companies", [c.id]);
    c.there({ phone: tel("0199") });
    const [before, seen] = [await runs(), await one("select jsonb_agg(seen order by id) as v from public.integration_links")];
    hubspot.meanwhile = async () => {
      hubspot.meanwhile = null;
      // Dana's has checked nothing for a week, so Sam's takes over.
      await q("update public.integration_updates set on_at = now() - interval '8 days', checked_at = null where user_id = $1", [dana]);
      expect(await setUpdates(who(sam), true)).toMatchObject({ ok: true, now: { on: true } });
    };
    expect(await look(who(dana))).toBe("not_now");
    expect((await c.here()).phone).toBe(tel("0100"));
    expect([await runs(), await one("select jsonb_agg(seen order by id) as v from public.integration_links")]).toEqual([before, seen]);
    expect(await row(dana)).toMatchObject({ is_on: false, stopped: "colleague", checked: false });
    // Sam's brings it.
    expect(await look(who(sam))).toEqual({ changed: 1 });
    c.there({ phone: tel("0200") });
    hubspot.meanwhile = () => setUpdates(who(sam), false);
    expect(await look(who(sam))).toBe("not_now");
    expect((await c.here()).phone).toBe(tel("0199"));
  });

  it("looks again from when a colleague's import was read, and at what one brought in meanwhile", async () => {
    const c = await company();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    // Dana's check has brought a change that Sam's page, read before it, then writes over.
    const old = hubspot.companies.get(c.id)!;
    c.there({ phone: tel("0199") });
    hubspot.changedAt.set(c.id, ago(30).getTime());
    await q("update public.integration_updates set since = jsonb_build_object('companies', now() - interval '2 hours')");
    expect(await look(who(dana))).toEqual({ changed: 1 });
    const now = hubspot.companies.get(c.id)!;
    hubspot.companies.set(c.id, old);
    signedIn = sam;
    await bring("companies", [c.id], "update", ago(60));
    hubspot.companies.set(c.id, now);
    expect((await c.here()).phone).toBe(tel("0100"));
    expect(await look(who(dana))).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));

    // Sam brings one in while Dana's is asking HubSpot, which has changed since Sam's page read it.
    const late = `late${n}`;
    hubspot.companies.set(late, { name: `Petrel ${n} Cargo`, phone: tel("0500") });
    hubspot.meanwhile = async () => {
      hubspot.meanwhile = null;
      await bring("companies", [late], "fill", ago(1));
      hubspot.companies.set(late, { name: `Petrel ${n} Cargo`, phone: tel("0501") });
      hubspot.changedAt.set(late, Date.now());
    };
    await q("update public.integration_updates set since = jsonb_build_object('companies', now() - interval '20 minutes') where user_id = $1", [dana]);
    expect(await look(who(dana))).toEqual({ changed: 0 });
    expect(await one("select (since ->> 'companies')::timestamptz < now() - interval '19 minutes' as v from public.integration_updates where user_id = $1", [dana])).toBe(true);
    expect(await look(who(dana))).toEqual({ changed: 1 });
    expect((await client(`Petrel ${n} Cargo`)).phone).toBe(tel("0501"));
  });

  it("saves the values, what HubSpot gave and how far it looked together, or none of them", async () => {
    const c = await company();
    c.there({ phone: tel("0199") });
    const before = await runs();
    await q("create function public.no_seen() returns trigger language plpgsql as $$ begin raise exception 'no' using errcode = 'P0001'; end $$");
    await q("create trigger no_seen before update on public.integration_links for each row execute function public.no_seen()");
    try {
      expect(await look()).toBe("failed");
    } finally {
      await q("drop function public.no_seen() cascade");
    }
    expect([(await c.here()).phone, await runs(), (await row()).checked]).toEqual([tel("0100"), before, false]);
    expect(await look()).toEqual({ changed: 1 });
    expect((await c.here()).phone).toBe(tel("0199"));
  });

  it("is of the account they bring in from: another one's takes its place", async () => {
    await company();
    const first = hubspot.account;
    hubspot.account = "777777";
    await company();
    expect(await q("select account from public.integration_updates")).toEqual([{ account: "777777" }]);
    expect(first).not.toBe("777777");
  });
});

describe("what's new in HubSpot", () => {
  const waiting = async (member = who()) => (await readUpdates(member))?.waiting;
  const at = (kind = "companies") => one<string>("select chosen -> $1 ->> 'at' as v from public.integration_updates where user_id = $2", [kind, signedIn]);

  it("is counted by each look, less what has come in, and is nothing once they've brought some in", async () => {
    const c = await company();
    expect(await waiting()).toBeNull();
    hubspot.made.companies = [c.id, "new1", "new2"];
    expect(await look()).toEqual({ changed: 0 });
    expect(await waiting()).toBe("2 companies");
    expect(hubspot.askedNew).toEqual([{ kind: "companies", stages: ["customer", "lead"], since: new Date(await at()).toISOString() }]);
    hubspot.companies.set("new1", { name: `Newly ${n} Made`, phone: tel("0301"), lifecyclestage: "lead" });
    await bring("companies", ["new1"]);
    expect(await waiting()).toBeNull();
    expect(await look()).toEqual({ changed: 0 });
    expect(await waiting()).toBe("1 company");
  });

  it("is said in words, for both kinds", async () => {
    await company();
    hubspot.contacts.set("p1", { firstname: "Ada", lastname: `Quill ${n}`, email: `ada${n}@tern.example` });
    await bring("contacts", ["p1"]);
    Object.assign(hubspot.made, { companies: ["x1"], contacts: ["x2", "x3"] });
    await look();
    expect(await waiting()).toBe("1 company and 2 contacts");
    hubspot.made.more = true;
    await look();
    expect(await waiting()).toBe("more than 1 company and more than 2 contacts");
  });

  it("goes back to what they last saw of a stage they left out this time", async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    const c = await company();
    await bring("companies", [c.id], "fill", ago(5));
    const first = await at();
    await bring("companies", [c.id], "fill", ago(3), { lead: "lead" });
    expect(await at()).toBe(first);
    await bring("companies", [c.id], "fill", ago(1), { lead: "lead", customer: "client" });
    expect(Date.parse(await at())).toBeGreaterThan(Date.parse(first));
  });

  it("isn't written over by a look that began before they brought some in", async () => {
    const c = await company();
    hubspot.made.companies = ["new9"];
    hubspot.meanwhile = () => bring("companies", [c.id]);
    expect(await look()).toEqual({ changed: 0 });
    expect(await waiting()).toBeNull();
  });

  it("stays as it was when HubSpot won't say, and what has changed comes in all the same", async () => {
    const c = await company();
    hubspot.made.companies = ["new9"];
    await look();
    hubspot.newFails = new HubspotError("search", 400);
    c.there({ phone: tel("0199") });
    expect(await look()).toEqual({ changed: 1 });
    expect(await waiting()).toBe("1 company");
  });

  it("isn't said while nothing is being looked at", async () => {
    await company();
    hubspot.made.companies = ["new9"];
    await look();
    hubspot.trouble = "expired";
    await look();
    expect(await waiting()).toBeNull();
    hubspot.trouble = null;
    await look();
    expect(await waiting()).toBe("1 company");
    await setUpdates(who(), false);
    expect(await waiting()).toBeNull();
  });
});

describe("a notice that it has stopped", () => {
  const told = async () => (await inbox({ unread: true })).filter((x) => x.kind === "tool_stopped");

  it("comes once, opens the tool's page, and is settled when it's going again", async () => {
    await q("delete from public.notifications where kind = 'tool_stopped'");
    await company();
    expect(await told()).toEqual([]);
    for (const why of ["expired", "expired", "not_connected"] as const) {
      hubspot.trouble = why;
      expect(await look()).toBe("stopped");
    }
    expect(await told()).toMatchObject([{ count: 1, object: null, recordName: null, tool: { id: "hubspot", name: "HubSpot" }, href: "/dashboard?integration=hubspot" }]);
    signedIn = sam;
    expect(await told()).toEqual([]);
    signedIn = dana;
    hubspot.trouble = null;
    expect(await look()).toEqual({ changed: 0 });
    expect(await told()).toEqual([]);
    // It stops again another day: that's another notice.
    hubspot.trouble = "expired";
    await look();
    expect(await told()).toHaveLength(1);
    await setUpdates(who(), false);
    expect(await told()).toEqual([]);
  });

  it("doesn't come when HubSpot only didn't answer", async () => {
    await company();
    hubspot.trouble = "failed";
    expect(await look()).toBe("failed");
    expect(await told()).toEqual([]);
  });
});

// Reading every client again for each link, these took over a minute each among 1,200, and longer than the database allows
// among more. Last here: its clients stay.
describe("a firm that brought in a thousand", () => {
  it("is looked at, counted and compared without going through its clients for each of them", async () => {
    const c = await company();
    await q(
      `with made as (
         insert into public.clients (workspace_id, kind, name, status, phone, created_by)
         select $1, 'organization', 'Heron ' || i || ' Quay', 'client', '617-900-' || lpad(i::text, 4, '0'), $2 from generate_series(1, 1000) i returning id, name, phone)
       insert into public.integration_links (workspace_id, client_id, tool, account, host, kind, outside_id, made, seen, created_by)
       select $1, id, 'hubspot', $3, 'app.hubspot.com', 'company', 'h' || split_part(name, ' ', 2), true, jsonb_build_object('phone', phone), $2 from made`,
      [SEED.firmId, dana, hubspot.account],
    );
    await q("update public.clients set phone = '617-901-0007' where name = 'Heron 7 Quay'");
    c.there({ phone: tel("0199") });
    const started = performance.now();
    expect(await look()).toEqual({ changed: 1 });
    expect(await db!.asMember(dana, (x) => alreadyHere(x, SEED.firmId, { id: hubspot.account, host: "app.hubspot.com" }))).toEqual({ companies: 1001, contacts: 0 });
    expect((await readUpdates(who(), { differing: true }))!.differing!.n).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(15_000);

    // Checked and brought in again with twenty more, as when somebody left after the first go.
    const quick = async <T,>(work: () => Promise<T>) => {
      const from = performance.now();
      const result = await work();
      expect(performance.now() - from).toBeLessThan(30_000);
      return result;
    };
    const phone = (code: number, i: number) => `617-${code}-${String(i + 1).padStart(4, "0")}`;
    const herons = Array.from({ length: 1000 }, (_, i) => `h${i + 1}`);
    const fresh = Array.from({ length: 20 }, (_, i) => `f${i + 1}`);
    herons.forEach((id, i) => hubspot.companies.set(id, { name: `Heron ${i + 1} Quay`, phone: phone(900, i), industry: "", lifecyclestage: "customer" }));
    fresh.forEach((id, i) => hubspot.companies.set(id, { name: `Dunlin ${i + 1} Wharf`, phone: phone(903, i), industry: "", lifecyclestage: "customer" }));
    const counts = { created: 20, updated: 0, skipped: 1000, refused: 0 };
    expect((await quick(() => bring("companies", [...herons, ...fresh], "fill", new Date(), undefined, true))).counts).toEqual(counts);
    expect((await quick(() => bring("companies", [...herons, ...fresh]))).counts).toEqual(counts);

    // All of them changed in HubSpot at once. The one somebody changed here stays theirs.
    herons.forEach((id, i) => hubspot.companies.set(id, { ...hubspot.companies.get(id)!, phone: phone(902, i) }));
    expect(await quick(() => look())).toEqual({ changed: 999 });
    expect([(await client("Heron 8 Quay")).phone, (await client("Heron 7 Quay")).phone]).toEqual([phone(902, 7), "617-901-0007"]);
  }, 300_000);
});
