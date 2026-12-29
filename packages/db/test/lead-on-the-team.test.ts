import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createTestDbBefore, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Whoever leads a matter can open it. Choosing a lead attorney gives them their place on its team when whoever chooses
 * could give it to them by hand, and is refused when they couldn't and the lead can't open the matter without it.
 */
const { dana, sam, priya } = SEED.people; // The owner, an attorney and a paralegal.
const firm = SEED.firmId;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, on no matter's team
const MORGAN = "5eed0000-0000-4000-8000-00000000a6a0"; // admin
const GONE = "5eed0000-0000-4000-8000-00000000901e"; // attorney, who leaves the firm

let pg: TestPg;
let db: SpectorDb;
let n = 0;

type Access = "open" | "team" | "walled";
const one = async <T>(sql: string, params: unknown[] = [], on: TestPg = pg) => (await on.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
/** What came of a write: "ok", or the refusal's code and hint. */
const outcome = async (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string; hint?: string }) => `${e.code} ${e.hint ?? e.message}`);

const client = (on: TestPg = pg) =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, `Marlowe Freight ${++n}`, dana], on);
/** A matter made by `by`, as they'd make it. */
const make = async (by: string, lead: string | null, access: Access = "team") => {
  const c = await client();
  const id = crypto.randomUUID();
  await db.asMember(by, (q) => q.query("insert into public.matters (id, workspace_id, client_id, name, access, lead_id) values ($1, $2, $3, $4, $5, $6)", [id, firm, c, `Matter ${++n}`, access, lead]));
  return id;
};
/** A matter Dana made and leads. */
const matter = (access: Access = "team") => make(dana, dana, access);
const join = (m: string, who: string, role = "member") =>
  pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, $4, $5)", [m, firm, who, role, dana]);
const lead = (by: string, m: string, who: string | null) =>
  db.asMember(by, (q) => q.query("select public.update_property('matter', $1, 'lead_id', to_jsonb(m.lead_id), to_jsonb($2::uuid)) from public.matters m where m.id = $1", [m, who]));
const leadOf = (m: string) => one<string | null>("select lead_id as v from public.matters where id = $1", [m]);
const NAMES: Record<string, string> = { [dana]: "dana", [sam]: "sam", [priya]: "priya", [ALEX]: "alex", [MORGAN]: "morgan", [GONE]: "gone" };
/** The team as "dana lead, sam member", by name. */
const team = async (m: string, on: TestPg = pg) =>
  (await on.query<{ user_id: string; role: string }>("select user_id, role from public.matter_team where matter_id = $1", [m])).rows
    .map((t) => `${NAMES[t.user_id]} ${t.role}`)
    .sort()
    .join(", ");
const opens = async (who: string, m: string) => (await as<number>(who, "select count(*)::int as v from public.matters where id = $1", [m])) === 1;
const told = async (who: string, m: string) =>
  (await pg.query<{ kind: string }>("select kind from public.notifications where user_id = $1 and record_id = $2 order by kind", [who, m])).rows.map((r) => r.kind);
const shutOut = (who: string, m: string) => as<string | null>(who, "select public.matter_lead_shut_out($1) as v", [m]);

interface Bulk {
  changed: { id: string; before: string | null; team?: string }[];
  unchanged: number;
  refused: string[];
}
const assign = (who: string, ids: string[], to: string | null) => as<Bulk>(who, "select public.bulk_update('matter', $1::uuid[], 'lead_id', $2::jsonb) as v", [ids, JSON.stringify(to)]);
const undo = (who: string, to: string | null, changes: unknown) =>
  as<{ reverted: number; skipped: number; kept: number }>(who, "select public.bulk_revert('matter', 'lead_id', $1::jsonb, $2::jsonb) as v", [JSON.stringify(to), JSON.stringify(changes)]);

async function people(on: TestPg) {
  for (const [id, email] of [[ALEX, "alex"], [MORGAN, "morgan"], [GONE, "gone"]] as const) await createUser(on, id, `${email}@example.com`);
  await on.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'admin'), ($1, $4, 'attorney')", [firm, ALEX, MORGAN, GONE]);
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await people(pg);
}, 120_000);

describe("a new matter", () => {
  it("has its lead attorney on the team, beside whoever made it", async () => {
    for (const access of ["open", "team", "walled"] as const) {
      const m = await make(sam, ALEX, access);
      expect(await team(m)).toBe("alex lead, sam lead");
      expect(await opens(ALEX, m)).toBe(true);
      expect(await opens(priya, m)).toBe(access === "open");
    }
    expect(await team(await make(sam, sam))).toBe("sam lead");
    expect(await team(await make(sam, null))).toBe("sam lead");
  });

  it("tells them once, and keeps who added them", async () => {
    const m = await make(sam, ALEX);
    expect(await told(ALEX, m)).toEqual(["assigned"]);
    expect(await told(sam, m)).toEqual([]);
    expect(
      (await pg.query("select actor_id, subject_user_id, detail from public.audit_events where matter_id = $1 and action = 'matter_team_added' order by id", [m])).rows,
    ).toEqual([
      { actor_id: sam, subject_user_id: sam, detail: { role: "lead" } },
      { actor_id: sam, subject_user_id: ALEX, detail: { role: "lead" } },
    ]);
  });
});

describe("a new lead on a matter", () => {
  it("joins the team when whoever chooses them could add them there", async () => {
    for (const access of ["open", "team"] as const) {
      const m = await matter(access);
      expect(await outcome(lead(dana, m, ALEX))).toBe("ok");
      expect(await leadOf(m)).toBe(ALEX);
      expect(await team(m)).toBe("alex lead, dana lead");
      expect(await opens(ALEX, m)).toBe(true);
      expect(await told(ALEX, m)).toEqual(["assigned"]);
    }
  });

  it("becomes a lead of a team they're already on", async () => {
    for (const access of ["open", "team", "walled"] as const) {
      const m = await matter(access);
      await join(m, ALEX);
      expect(await outcome(lead(dana, m, ALEX))).toBe("ok");
      expect(await team(m)).toBe("alex lead, dana lead");
    }
  });

  it("isn't put behind a wall by the way: they join its team first", async () => {
    const m = await matter("walled");
    expect(await outcome(lead(dana, m, ALEX))).toBe("42501 lead_not_on_team");
    expect(await outcome(lead(dana, m, MORGAN))).toBe("42501 lead_not_on_team");
    expect(await leadOf(m)).toBe(dana);
    expect(await team(m)).toBe("dana lead");
    await join(m, ALEX);
    expect(await outcome(lead(dana, m, ALEX))).toBe("ok");
    expect(await opens(ALEX, m)).toBe(true);
  });

  it("is chosen by someone who can't change the team only when they can open the matter as it is", async () => {
    const m = await matter();
    await join(m, sam);
    expect(await outcome(lead(sam, m, ALEX))).toBe("42501 lead_cant_open");
    expect(await leadOf(m)).toBe(dana);

    // An admin opens every matter that isn't walled; Sam opens this one as a member of its team. Neither gains a place.
    expect(await outcome(lead(sam, m, MORGAN))).toBe("ok");
    expect(await outcome(lead(sam, m, sam))).toBe("ok");
    expect(await leadOf(m)).toBe(sam);
    expect(await team(m)).toBe("dana lead, sam member");

    const open = await matter("open");
    expect(await outcome(lead(sam, open, ALEX))).toBe("ok");
    expect(await team(open)).toBe("dana lead");

    const wall = await matter("walled");
    await join(wall, sam);
    expect(await outcome(lead(sam, wall, MORGAN))).toBe("42501 lead_cant_open");
    expect(await outcome(lead(sam, wall, null))).toBe("ok");
  });

  it("can open it through a cover or a share", async () => {
    const m = await matter();
    await join(m, sam);
    await pg.query("insert into public.access_grants (workspace_id, grantee_id, matter_id, granted_by) values ($1, $2, $3, $4)", [firm, ALEX, m, dana]);
    expect(await outcome(lead(sam, m, ALEX))).toBe("ok");
    expect(await team(m)).toBe("dana lead, sam member");
    expect(await shutOut(dana, m)).toBeNull();
    await pg.query("update public.access_grants set revoked_at = now(), revoked_by = $2 where matter_id = $1", [m, dana]);
    expect(await shutOut(dana, m)).toBe("add");
  });

  it("is put on the team by the server too, though never behind a wall", async () => {
    const m = await matter();
    await pg.query("update public.matters set lead_id = $2 where id = $1", [m, ALEX]);
    expect(await team(m)).toBe("alex lead, dana lead");
    const wall = await matter("walled");
    await pg.query("update public.matters set lead_id = $2 where id = $1", [wall, ALEX]);
    expect(await leadOf(wall)).toBe(ALEX);
    expect(await team(wall)).toBe("dana lead");
  });

  it("leaves the team as it is when nobody leads, or the lead stays the same", async () => {
    const m = await matter();
    expect(await outcome(lead(dana, m, null))).toBe("ok");
    expect(await team(m)).toBe("dana lead");
    await pg.query("update public.matters set lead_id = null where id = $1", [m]);
    await lead(sam, m, sam).catch(() => null);
    expect(await team(m)).toBe("dana lead");
  });
});

describe("a matter that's kept to its team", () => {
  it("takes its lead attorney along, and a walled one doesn't", async () => {
    const m = await matter("open");
    await join(m, sam);
    await lead(sam, m, ALEX);
    expect(await team(m)).toBe("dana lead, sam member");
    await db.asMember(dana, (q) => q.query("update public.matters set access = 'team' where id = $1", [m]));
    expect(await team(m)).toBe("alex lead, dana lead, sam member");
    // Nobody made Alex the lead just now, so this is told as the place on the team it is.
    expect(await told(ALEX, m)).toEqual(["assigned", "team"]);

    const wall = await matter("open");
    await join(wall, sam);
    await lead(sam, wall, ALEX);
    await db.asMember(dana, (q) => q.query("update public.matters set access = 'walled' where id = $1", [wall]));
    expect(await team(wall)).toBe("dana lead, sam member");
    expect(await opens(ALEX, wall)).toBe(false);
    expect(await shutOut(dana, wall)).toBe("add");
    expect(await shutOut(sam, wall)).toBe("ask");
    expect(await shutOut(ALEX, wall)).toBeNull();

    // Kept to its team after that, whoever was outside the wall stays out until somebody adds them.
    await db.asMember(dana, (q) => q.query("update public.matters set access = 'team' where id = $1", [wall]));
    expect(await team(wall)).toBe("dana lead, sam member");
    expect(await opens(ALEX, wall)).toBe(false);
  });

  it("is kept to it all the same when its lead has left the firm", async () => {
    const m = await make(dana, GONE, "open");
    await pg.query("delete from public.workspace_members where user_id = $1", [GONE]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, GONE]);
    expect(await outcome(db.asMember(dana, (q) => q.query("update public.matters set access = 'team' where id = $1", [m])))).toBe("ok");
    expect(await one("select access as v from public.matters where id = $1", [m])).toBe("team");
    expect(await team(m)).toBe("dana lead");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, GONE]);
  });
});

describe("who has the say on who can open a matter", () => {
  const share = (by: string, m: string, who: string, until: string | null = null) => outcome(as(by, "select public.share_matter($1, $2, $3::timestamptz) as v", [m, who, until]));
  const asked = async (m: string, who: string) => {
    await as(who, "select public.request_matter_access($1) as v", [m]);
    return one<string>("select id as v from public.access_requests where matter_id = $1 and requester_id = $2", [m, who]);
  };
  const approve = (by: string, request: string) => outcome(as(by, "select public.decide_access_request($1, true) as v", [request]));

  it("isn't whoever names themselves its lead: behind a wall, or let in for a while", async () => {
    const wall = await matter("walled");
    await join(wall, sam);
    const request = await asked(wall, ALEX);
    expect(await outcome(lead(sam, wall, sam))).toBe("ok");
    expect(await leadOf(wall)).toBe(sam);
    // Nor are they told of a request they can't answer.
    expect(await told(sam, wall)).toEqual([]);
    expect(await approve(sam, request)).toMatch(/^42501 /);
    expect(await team(wall)).toBe("dana lead, sam member");
    expect(await opens(ALEX, wall)).toBe(false);

    const m = await matter();
    expect(await share(dana, m, sam, new Date(Date.now() + 86_400_000).toISOString())).toBe("ok");
    expect(await outcome(lead(sam, m, sam))).toBe("ok");
    expect(await share(sam, m, ALEX)).toMatch(/^42501 /);
    expect(await share(sam, m, sam)).toMatch(/^42501 /);
    expect(await opens(ALEX, m)).toBe(false);
  });

  it("is a lead whom somebody who could put them on its team chose, and they hear who asks", async () => {
    const m = await matter();
    await lead(dana, m, sam);
    const request = await asked(m, ALEX);
    expect(await told(sam, m)).toEqual(["access_request", "assigned"]);
    expect(await approve(sam, request)).toBe("ok");
    expect(await opens(ALEX, m)).toBe(true);
    expect(await share(sam, m, priya)).toBe("ok");
  });
});

describe("Assign lead on many matters", () => {
  it("leaves out the ones where it can't be done, and Undo takes back the places it gave", async () => {
    const plain = await matter();
    const member = await matter("open");
    await join(member, ALEX);
    const leads = await matter();
    await join(leads, ALEX, "lead");
    const already = await make(dana, ALEX);
    const wall = await matter("walled");
    const wallMember = await matter("walled");
    await join(wallMember, ALEX);
    const all = [plain, member, leads, already, wall, wallMember];

    const answer = await assign(dana, all, ALEX);
    expect(answer.changed.map((c) => [c.id, c.before, c.team ?? null]).sort()).toEqual(
      [
        [plain, dana, "joined"],
        [member, dana, "promoted"],
        [leads, dana, null],
        [wallMember, dana, "promoted"],
      ].sort(),
    );
    expect(answer.unchanged).toBe(1);
    expect(answer.refused).toEqual([wall]);
    expect(await leadOf(wall)).toBe(dana);
    expect(await told(ALEX, plain)).toEqual(["assigned"]);

    expect(await undo(dana, ALEX, answer.changed)).toEqual({ reverted: 4, skipped: 0, kept: 0 });
    expect(await team(plain)).toBe("dana lead");
    expect(await team(member)).toBe("alex member, dana lead");
    expect(await team(leads)).toBe("alex lead, dana lead");
    expect(await team(wallMember)).toBe("alex member, dana lead");
    expect(await opens(ALEX, plain)).toBe(false);
    for (const m of [plain, member, leads, wallMember]) expect(await leadOf(m)).toBe(dana);
  });

  it("leaves out the matters whose team whoever assigns can't change, and touches none they can't see", async () => {
    const mine = await make(sam, sam);
    const theirs = await matter();
    await join(theirs, sam);
    const hidden = await matter();
    const answer = await assign(sam, [mine, theirs, hidden], ALEX);
    expect(answer.changed).toEqual([{ id: mine, before: sam, team: "joined" }]);
    expect(answer.refused).toEqual([theirs]);
    expect(answer.unchanged).toBe(1);
    expect(await leadOf(hidden)).toBe(dana);
  });

  it("puts them on the team of a matter they lead already and can't open, where whoever assigns could", async () => {
    const [shut, walled, opened] = [await make(dana, ALEX), await make(dana, ALEX), await make(dana, ALEX)];
    for (const m of [shut, walled]) await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, ALEX]);
    await pg.query("update public.matters set access = 'walled' where id = $1", [walled]);
    const answer = await assign(dana, [shut, walled, opened], ALEX);
    expect(answer).toEqual({ changed: [{ id: shut, before: ALEX, team: "joined" }], unchanged: 1, refused: [walled] });
    expect(await team(shut)).toBe("alex lead, dana lead");
    expect(await undo(dana, ALEX, answer.changed)).toEqual({ reverted: 1, skipped: 0, kept: 0 });
    expect(await team(shut)).toBe("dana lead");
    expect(await leadOf(shut)).toBe(ALEX);
  });

  it("takes a lead away, and refuses someone who isn't at the firm", async () => {
    const m = await matter();
    expect(await assign(dana, [m], null)).toEqual({ changed: [{ id: m, before: dana }], unchanged: 0, refused: [] });
    expect(await undo(dana, null, [{ id: m, before: dana }])).toEqual({ reverted: 1, skipped: 0, kept: 0 });
    expect(await outcome(assign(dana, [m], crypto.randomUUID()))).toMatch(/^23503 /);
  });

  it("is undone where it can be when one old lead has left the firm", async () => {
    const stays = await matter();
    const left = await make(dana, GONE);
    const { changed } = await assign(dana, [stays, left], sam);
    const since = await matter();
    await lead(dana, since, sam);
    await pg.query("delete from public.workspace_members where user_id = $1", [GONE]);
    await lead(dana, since, ALEX);
    expect(await undo(dana, sam, [...changed, { id: since, before: dana }])).toEqual({ reverted: 1, skipped: 1, kept: 1 });
    expect(await leadOf(stays)).toBe(dana);
    expect(await team(stays)).toBe("dana lead");
    expect(await leadOf(left)).toBe(sam);
    expect(await team(left)).toContain("sam lead");
    expect(await leadOf(since)).toBe(ALEX);
    // A lead who has left is shown as that, so the page has nothing to add.
    await pg.query("alter table public.matters disable trigger user");
    await pg.query("update public.matters set lead_id = $2 where id = $1", [left, GONE]);
    await pg.query("alter table public.matters enable trigger user");
    expect(await shutOut(dana, left)).toBeNull();
  });

  it("puts each matter back as it was: Undo gives nobody a place on a team", async () => {
    const off = await make(dana, ALEX); // led by someone who was taken off its team since
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [off, ALEX]);
    const plain = await matter(); // led by a plain member, whom another one named
    for (const who of [sam, priya]) await join(plain, who);
    await lead(sam, plain, priya);
    const wall = await matter("open"); // led from outside its wall
    await join(wall, sam);
    await lead(sam, wall, ALEX);
    await pg.query("update public.matters set access = 'walled' where id = $1", [wall]);
    const before = await Promise.all([off, plain, wall].map((m) => team(m)));

    const { changed } = await assign(dana, [off, plain, wall], dana);
    expect(changed).toHaveLength(3);
    expect(await undo(dana, dana, changed)).toEqual({ reverted: 3, skipped: 0, kept: 0 });
    expect(await Promise.all([off, plain, wall].map((m) => team(m)))).toEqual(before);
    expect(await Promise.all([off, plain, wall].map(leadOf))).toEqual([ALEX, priya, ALEX]);
    expect(await opens(ALEX, off)).toBe(false);
    // Only while it puts them back: a lead chosen after that joins as ever.
    expect(await outcome(lead(dana, off, sam))).toBe("ok");
    expect(await team(off)).toBe("dana lead, sam lead");
  });

  it("never takes the last lead off a team, nor a place somebody else gave", async () => {
    const m = await matter();
    const { changed } = await assign(dana, [m], ALEX);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, dana]);
    expect(await undo(dana, ALEX, changed)).toEqual({ reverted: 1, skipped: 0, kept: 0 });
    // Dana leads it again by name, off the team as they were by then. Alex is all its team has, and stays.
    expect(await leadOf(m)).toBe(dana);
    expect(await team(m)).toBe("alex lead");

    const alone = await matter();
    const second = await assign(dana, [alone], ALEX);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [alone, dana]);
    expect(await undo(dana, ALEX, second.changed.map((c) => ({ ...c, before: null })))).toEqual({ reverted: 1, skipped: 0, kept: 0 });
    expect(await team(alone)).toBe("alex lead");

    const other = await matter();
    const third = await assign(dana, [other], ALEX);
    await pg.query("update public.matter_team set added_by = $2 where matter_id = $1 and user_id = $3", [other, MORGAN, ALEX]);
    await undo(dana, ALEX, third.changed);
    expect(await team(other)).toBe("alex lead, dana lead");
  });
});

describe("what a matter's page is told", () => {
  it("is whether its lead can open it, and what whoever reads it can do", async () => {
    const m = await matter();
    await join(m, sam);
    expect(await shutOut(dana, m)).toBeNull();
    await pg.query("alter table public.matters disable trigger user");
    await pg.query("update public.matters set lead_id = $2 where id = $1", [m, ALEX]);
    await pg.query("alter table public.matters enable trigger user");
    expect(await shutOut(dana, m)).toBe("add");
    expect(await shutOut(MORGAN, m)).toBe("add");
    expect(await shutOut(sam, m)).toBe("ask");
    // Priya can't open it, and is told nothing about it.
    expect(await shutOut(priya, m)).toBeNull();
    expect(await as(priya, "select private.lead_place($1, $2) as v", [m, ALEX])).toBeNull();
    // Its team is where "Add to the team" puts them, as whoever manages it.
    await db.asMember(dana, (q) => q.query("insert into public.matter_team (matter_id, workspace_id, user_id, role) values ($1, $2, $3, 'lead')", [m, firm, ALEX]));
    expect(await shutOut(dana, m)).toBeNull();
    expect(await opens(ALEX, m)).toBe(true);
  });

  it("isn't for someone signed out", async () => {
    await expect(pg.transaction(async (tx) => {
      await tx.query("set local role anon");
      await tx.query("select public.matter_lead_shut_out($1)", [await Promise.resolve(crypto.randomUUID())]);
    })).rejects.toMatchObject({ code: "42501" });
  });
});

describe("matters from before", () => {
  it("get their lead as one of the team's leads where whoever chose them could have made them one", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261228001017_lead_on_the_team.sql");
    await seedTestFirm(old);
    await people(old);
    const c = await client(old);
    const add = (by: string, who: string, access: Access) =>
      one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6) returning id as v", [firm, c, `Matter ${++n}`, access, who, by], old);
    const changedBy = async (by: string, m: string, who: string) => {
      await testSpectorDb(old).asMember(by, (q) => q.query("update public.matters set lead_id = $2 where id = $1", [m, who]));
      return m;
    };

    const made = await add(sam, ALEX, "team"); // chosen by whoever made it
    const chosen = await changedBy(dana, await add(sam, sam, "team"), ALEX); // by the owner, later
    const byMember = await add(sam, sam, "team");
    await old.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [byMember, firm, priya, sam]);
    await changedBy(priya, byMember, ALEX); // by someone who couldn't add them
    const wall = await add(sam, ALEX, "walled");
    const open = await add(sam, ALEX, "open");
    const admin = await add(sam, MORGAN, "team");
    const deleted = await add(sam, ALEX, "team");
    await old.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [deleted, sam]);
    const place = (m: string, who: string, role: string) =>
      old.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, $4, $5)", [m, firm, who, role, sam]);
    const taken = await add(sam, ALEX, "team"); // put on the team, and taken off it
    await place(taken, ALEX, "lead");
    await old.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [taken, ALEX]);
    const plain = await add(sam, ALEX, "team"); // plain members, one of them inside a wall
    const inside = await add(sam, ALEX, "walled");
    for (const m of [plain, inside]) await place(m, ALEX, "member");
    const demoted = await add(sam, ALEX, "team"); // made a plain member since
    await place(demoted, ALEX, "lead");
    await old.query("update public.matter_team set role = 'member' where matter_id = $1 and user_id = $2", [demoted, ALEX]);
    const named = await add(sam, sam, "team"); // a plain member who named themselves, and was told who asks to open it
    await place(named, priya, "member");
    await changedBy(priya, named, priya);
    await testSpectorDb(old).asMember(ALEX, (q) => q.query("select public.request_matter_access($1)", [named]));
    const hears = async () => (await old.query<{ user_id: string }>("select user_id from public.notifications where kind = 'access_request' and record_id = $1", [named])).rows.map((r) => NAMES[r.user_id]).sort();
    expect(await hears()).toEqual(["priya", "sam"]);
    const before = await one<number>("select count(*)::int as v from public.notifications", [], old);

    await applyRest();
    expect(await team(made, old)).toBe("alex lead, sam lead");
    expect(await team(chosen, old)).toBe("alex lead, sam lead");
    // And into the matter's channel in Messages, as with anyone who joins its team.
    const inChannel = (m: string) => one<number>("select count(*)::int as v from public.channel_members x join public.channels c on c.id = x.channel_id where c.matter_id = $1 and x.user_id = $2", [m, ALEX], old);
    for (const m of [made, chosen]) expect(await inChannel(m)).toBe(1);
    expect(await team(byMember, old)).toBe("priya member, sam lead");
    for (const m of [wall, open, admin, deleted, taken]) expect(await team(m, old)).toBe("sam lead");
    for (const m of [plain, inside]) expect(await team(m, old)).toBe("alex lead, sam lead");
    expect(await team(demoted, old)).toBe("alex member, sam lead");
    expect(await team(named, old)).toBe("priya member, sam lead");
    // Who asks is told to whoever can answer now, and to nobody else.
    expect(await hears()).toEqual(["sam"]);
    // The log says that nobody at the firm did it.
    const logged = (m: string) => old.query("select actor_label, action, detail from public.audit_events where matter_id = $1 and subject_user_id = $2 order by id desc limit 1", [m, ALEX]).then((r) => r.rows[0]);
    expect(await logged(made)).toEqual({ actor_label: "Spector", action: "matter_team_added", detail: { role: "lead" } });
    expect(await logged(plain)).toEqual({ actor_label: "Spector", action: "matter_team_role_changed", detail: { from: "member", to: "lead" } });
    expect(await one<string>("select added_by as v from public.matter_team where matter_id = $1 and user_id = $2", [chosen, ALEX], old)).toBe(dana);
    expect(await one<number>("select count(*)::int as v from public.notifications", [], old)).toBe(before - 1);
    await old.close();
  }, 120_000);
});
