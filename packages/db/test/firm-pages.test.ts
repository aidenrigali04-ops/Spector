import { beforeAll, describe, expect, it } from "vitest";
import { publishedProfile } from "../src/repo/directory";
import { firmAdStates, firmLogo, firmPageSlugs, firmRoster, publishedFirm } from "../src/repo/firm-pages";
import type { Queryable, SpectorDb } from "../src/types";
import { asAnon, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

// S11: a firm's public page. Its admins write it, colleagues read it, and the public gets it only while a checked
// lawyer of the firm is in the directory.
const OWNER = "5e4b0000-0000-4000-8000-0000000000c1";
const LAWYER = "5e4b0000-0000-4000-8000-0000000000c2";
const OTHER = "5e4b0000-0000-4000-8000-0000000000c3";
const FIRM = "5e4b0000-0000-4000-8000-00000000f001";
const TWIN = "5e4b0000-0000-4000-8000-00000000f002";

let db: TestPg;
let sdb: SpectorDb;
const as = <T>(who: string, fn: (q: Queryable) => Promise<T>) => sdb.asMember(who, fn);
const add = (who: string, ws: string, headline = "Families") =>
  as(who, (q) => q.query<{ slug: string }>("insert into public.firm_pages (workspace_id, headline) values ($1, $2) returning slug", [ws, headline]));
const set = (who: string, sql: string) => as(who, (q) => q.query(`update public.firm_pages set ${sql} where workspace_id = $1 returning slug`, [FIRM]));

beforeAll(async () => {
  db = await createTestDb();
  sdb = testSpectorDb(db);
  for (const [id, name] of [[OWNER, "Dana Hale"], [LAWYER, "Priya Shah"], [OTHER, "Theo Brandt"]] as const) {
    await createUser(db, id, `${name.split(" ")[0]!.toLowerCase()}@x.example`);
    await db.query("update public.profiles set display_name = $2, title = 'Attorney' where id = $1", [id, name]);
  }
  await db.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Hale & Ortiz', $2), ($3, 'org', 'Hale, Ortiz', $4)", [FIRM, OWNER, TWIN, OTHER]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [FIRM, LAWYER]);
}, 60_000);

describe("writing a firm's page", () => {
  it("is for its owners and admins, and takes its address from the name", async () => {
    await expect(add(LAWYER, FIRM)).rejects.toThrow(/row-level security/);
    await expect(add(OTHER, FIRM)).rejects.toThrow(/row-level security/);
    expect((await add(OWNER, FIRM)).rows[0]!.slug).toBe("hale-ortiz");
    expect((await add(OTHER, TWIN)).rows[0]!.slug).toBe("hale-ortiz-2");
    expect((await set(LAWYER, "headline = 'Mine now'")).rows).toHaveLength(0);
    expect((await set(OWNER, "headline = 'Families and homes'")).rows).toHaveLength(1);
    await expect(set(OWNER, "slug = 'better'")).rejects.toThrow(/permission denied/);
  });

  it("is read inside the firm and by nobody else", async () => {
    const seen = (who: string) => as(who, (q) => q.query("select 1 from public.firm_pages where workspace_id = $1", [FIRM]));
    expect((await seen(LAWYER)).rows).toHaveLength(1);
    expect((await seen(OTHER)).rows).toHaveLength(0);
    await expect(asAnon(db, (q) => q.query("select 1 from public.firm_pages"))).rejects.toThrow(/permission denied/);
  });

  it("refuses an address that isn't a web page", async () => {
    await expect(set(OWNER, "website = 'javascript:alert(1)'")).rejects.toThrow(/website/);
  });

  it("isn't for a personal workspace", async () => {
    const { rows } = await db.query<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [OWNER]);
    if (rows[0]) await expect(add(OWNER, rows[0].id)).rejects.toThrow(/only a firm/);
  });
});

describe("the public page", () => {
  it("waits for a lawyer whose admission is checked", async () => {
    await set(OWNER, "published = true");
    expect(await publishedFirm(sdb, "hale-ortiz")).toBeNull();
    expect((await firmRoster(sdb, FIRM)).map((r) => [r.name, r.state])).toEqual([["Priya Shah", "unpublished"]]);
    await as(LAWYER, (q) => q.query("insert into public.member_profiles (user_id, practicing_lawyer, practice_areas, visibility) values ($1, true, '{family}', 'public')", [LAWYER]));
    await as(LAWYER, (q) => q.query("select public.publish_member_profile($1)", [FIRM]));
    expect(await publishedFirm(sdb, "hale-ortiz")).toBeNull();
    expect((await firmRoster(sdb, FIRM))[0]!.state).toBe("unchecked");
    await db.query("insert into public.bar_admissions (user_id, state, bar_number, status, verified_name, decided_at) values ($1, 'NY', '1', 'verified', 'Priya Shah', now())", [LAWYER]);
    const page = await publishedFirm(sdb, "hale-ortiz");
    expect(page).toMatchObject({ name: "Hale & Ortiz", headline: "Families and homes", logo: null, lawyers: [{ slug: "priya-shah" }] });
    expect(page).not.toHaveProperty("id");
    expect((await firmRoster(sdb, FIRM))[0]!.state).toBe("listed");
    expect(await firmPageSlugs(sdb)).toEqual(["hale-ortiz"]);
    expect((await publishedProfile(sdb, "lawyer", "priya-shah"))!.firmSlug).toBe("hale-ortiz");
    expect(await firmLogo(sdb, "hale-ortiz")).toBeNull();
  });

  it("answers to the states its people are admitted in, or say they are, and to no other firm's (S7)", async () => {
    const admit = (who: string, state: string, status: string) =>
      db.query("insert into public.bar_admissions (user_id, state, bar_number, status, decided_at) values ($1, $2, '2', $3, case when $3 = 'pending' then null else now() end)", [who, state, status]);
    await admit(OWNER, "CT", "pending");
    await admit(OWNER, "NJ", "rejected");
    await admit(OTHER, "FL", "pending");
    expect(await firmAdStates(sdb, FIRM)).toEqual(["CT", "NY"]);
    expect(await firmAdStates(sdb, TWIN)).toEqual(["FL"]);
    await db.query("delete from public.bar_admissions where bar_number = '2'");
  });

  it("comes down when it's taken down, or when the last lawyer leaves", async () => {
    await set(OWNER, "published = false");
    expect(await publishedFirm(sdb, "hale-ortiz")).toBeNull();
    expect((await publishedProfile(sdb, "lawyer", "priya-shah"))!.firmSlug).toBeNull();
    await set(OWNER, "published = true");
    expect(await publishedFirm(sdb, "hale-ortiz")).not.toBeNull();
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [FIRM, LAWYER]);
    expect(await publishedFirm(sdb, "hale-ortiz")).toBeNull();
  });

  it("leaves a record of what the public could read", async () => {
    await set(OWNER, "about = 'New words'");
    const { rows } = await db.query<{ action: string }>("select action from public.audit_events where workspace_id = $1 and action like 'firm.page%' order by at, id", [FIRM]);
    expect(rows.map((r) => r.action)).toEqual(["firm.page_published", "firm.page_taken_down", "firm.page_published", "firm.page_changed"]);
  });
});
