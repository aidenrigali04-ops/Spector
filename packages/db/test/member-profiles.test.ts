import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable, SpectorDb } from "../src/types";
import { asAnon, asUser, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

// S3: profiles inside the firm. The person owns their profile; colleagues read it; strangers don't. Published copies
// are made and decided only through the functions, and a firm can require approval.
const OWNER = "5e3a0000-0000-4000-8000-0000000000c1";
const LAWYER = "5e3a0000-0000-4000-8000-0000000000c2";
const PARALEGAL = "5e3a0000-0000-4000-8000-0000000000c3";
const STRANGER = "5e3a0000-0000-4000-8000-0000000000c4";
const FIRM = "5e3a0000-0000-4000-8000-00000000f001";
const OTHER_FIRM = "5e3a0000-0000-4000-8000-00000000f002";

let db: TestPg;
/** Writes that stay (asUser rolls back): the same RLS, committed. */
let sdb: SpectorDb;
const as = <T>(who: string, fn: (q: Queryable) => Promise<T>) => sdb.asMember(who, fn);

/**
 * Changes the given fields of the person's profile, making it first if needed (as the person, committed). Not an
 * upsert: Postgres checks the would-be insert's constraints before it sees the conflict.
 */
const save = (who: string, fields: Record<string, unknown>) =>
  as(who, async (q) => {
    const cols = Object.keys(fields);
    const vals = Object.values(fields);
    if (cols.length > 0) {
      const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(", ");
      const changed = await q.query<{ slug: string }>(`update public.member_profiles set ${sets} where user_id = $1 returning slug`, [who, ...vals]);
      if (changed.rows.length > 0) return changed;
    }
    const names = cols.map((c) => `, ${c}`).join("");
    const params = cols.map((_, i) => `, $${i + 2}`).join("");
    return q.query<{ slug: string }>(`insert into public.member_profiles (user_id${names}) values ($1${params}) returning slug`, [who, ...vals]);
  });
const publish = (who: string, ws = FIRM) =>
  as(who, (q) => q.query<{ id: string; status: string }>("select * from public.publish_member_profile($1)", [ws]));
const versions = (who: string) =>
  db.query<{ status: string; content: Record<string, unknown> }>(
    "select status, content from public.member_profile_versions where user_id = $1 order by submitted_at, status",
    [who],
  );

beforeAll(async () => {
  db = await createTestDb();
  sdb = testSpectorDb(db);
  await createUser(db, OWNER, "owner@park.example");
  await createUser(db, LAWYER, "lane@park.example");
  await createUser(db, PARALEGAL, "pat@park.example");
  await createUser(db, STRANGER, "stranger@else.example");
  await db.query("update public.profiles set display_name = 'Ari Lane', title = 'Attorney' where id = $1", [LAWYER]);
  await db.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Park & Lane LLP', $2)", [FIRM, OWNER]);
  await db.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLC', $2)", [OTHER_FIRM, STRANGER]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')",
    [FIRM, LAWYER, PARALEGAL],
  );
}, 60_000);

describe("a person's profile", () => {
  it("is made with a slug from their name, and only by them", async () => {
    const r = await save(LAWYER, { practicing_lawyer: true, headline: "Employment lawyer for growing companies", practice_areas: ["employment", "litigation"] });
    expect(r.rows[0]!.slug).toBe("ari-lane");
    await expect(asUser(db, LAWYER, (q) => q.query("insert into public.member_profiles (user_id) values ($1)", [OWNER]))).rejects.toThrow();
  });

  it("gets a different slug when the name is taken", async () => {
    await db.query("update public.profiles set display_name = 'Ari Lane' where id = $1", [STRANGER]);
    expect((await save(STRANGER, { headline: "Another Ari" })).rows[0]!.slug).toBe("ari-lane-2");
  });

  it("is read by colleagues and not by strangers or visitors", async () => {
    const seen = (who: string) => asUser(db, who, (q) => q.query("select headline from public.member_profiles where user_id = $1", [LAWYER]));
    expect((await seen(PARALEGAL)).rows).toHaveLength(1);
    expect((await seen(OWNER)).rows).toHaveLength(1);
    expect((await seen(STRANGER)).rows).toHaveLength(0);
    await expect(asAnon(db, (q) => q.query("select 1 from public.member_profiles"))).rejects.toThrow();
  });

  it("is changed only by its person; the slug and times aren't theirs to set", async () => {
    const r = await asUser(db, OWNER, (q) => q.query("update public.member_profiles set headline = 'Hijacked' where user_id = $1", [LAWYER]));
    expect(r.affectedRows).toBe(0);
    await expect(asUser(db, LAWYER, (q) => q.query("update public.member_profiles set slug = 'better' where user_id = $1", [LAWYER]))).rejects.toThrow();
  });

  it("keeps someone who isn't a practicing lawyer inside the firm", async () => {
    await expect(save(PARALEGAL, { practicing_lawyer: false, visibility: "public" })).rejects.toThrow();
    await expect(save(PARALEGAL, { practicing_lawyer: false, visibility: "link" })).rejects.toThrow();
    expect((await save(PARALEGAL, { practicing_lawyer: false, visibility: "firm" })).rows).toHaveLength(1);
  });

  it("refuses practice areas and hidden fields it doesn't know, and long languages", async () => {
    await expect(save(LAWYER, { practice_areas: ["astrology"] })).rejects.toThrow();
    await expect(save(LAWYER, { hidden: ["salary"] })).rejects.toThrow();
    await expect(save(LAWYER, { languages: ["x".repeat(41)] })).rejects.toThrow();
  });
});

describe("photos", () => {
  const storePhoto = (who: string, owner = who, type = "image/jpeg") =>
    as(who, (q) =>
      q.query<{ id: string }>(
        "insert into public.member_photos (user_id, content_type, bytes, width, height) values ($1, $2, '\\xffd8ffe0'::bytea, 512, 512) returning id",
        [owner, type],
      ),
    );
  let photo = "";

  it("are stored by their person only, as a PNG or a JPEG of at most 1 MB, and never changed", async () => {
    photo = (await storePhoto(PARALEGAL)).rows[0]!.id;
    await expect(storePhoto(LAWYER, PARALEGAL)).rejects.toThrow();
    await expect(storePhoto(PARALEGAL, PARALEGAL, "image/svg+xml")).rejects.toThrow();
    await expect(
      asUser(db, PARALEGAL, (q) =>
        q.query("insert into public.member_photos (user_id, content_type, bytes, width, height) values ($1, 'image/png', decode(repeat('ff', 1048577), 'hex'), 512, 512)", [PARALEGAL]),
      ),
    ).rejects.toThrow();
    await expect(asUser(db, PARALEGAL, (q) => q.query("update public.member_photos set width = 600 where id = $1", [photo]))).rejects.toThrow();
  });

  it("are seen by colleagues and not by strangers or visitors", async () => {
    const seen = (who: string) => asUser(db, who, (q) => q.query("select 1 from public.member_photos where id = $1", [photo]));
    expect((await seen(OWNER)).rows).toHaveLength(1);
    expect((await seen(LAWYER)).rows).toHaveLength(1);
    expect((await seen(STRANGER)).rows).toHaveLength(0);
    await expect(asAnon(db, (q) => q.query("select 1 from public.member_photos"))).rejects.toThrow();
  });

  it("a profile shows only its own person's photo, and a copy names it unless it's hidden", async () => {
    await save(PARALEGAL, { photo });
    const theirs = (await storePhoto(LAWYER)).rows[0]!.id;
    await expect(save(PARALEGAL, { photo: theirs })).rejects.toThrow();
    const copy = () =>
      asUser(db, PARALEGAL, (q) =>
        q.query<{ c: Record<string, unknown> }>("select private.member_profile_copy(m, $1) as c from public.member_profiles m where m.user_id = $2", [FIRM, PARALEGAL]),
      );
    expect((await copy()).rows[0]!.c).toMatchObject({ photo });
    await save(PARALEGAL, { hidden: ["photo", "email"] });
    expect((await copy()).rows[0]!.c).not.toHaveProperty("photo");
    await save(PARALEGAL, { hidden: ["email"] });
  });

  it("deleting a photo takes it off the profile and leaves the rest", async () => {
    await as(PARALEGAL, (q) => q.query("delete from public.member_photos where id = $1", [photo]));
    const left = await db.query<{ user_id: string; photo: string | null }>("select user_id, photo from public.member_profiles where user_id = $1", [PARALEGAL]);
    expect(left.rows[0]).toEqual({ user_id: PARALEGAL, photo: null });
    // Someone else's photo can't be deleted.
    const theirs = (await db.query<{ id: string }>("select id from public.member_photos where user_id = $1", [LAWYER])).rows[0]!.id;
    await as(PARALEGAL, (q) => q.query("delete from public.member_photos where id = $1", [theirs]));
    expect((await db.query("select 1 from public.member_photos where id = $1", [theirs])).rows).toHaveLength(1);
  });
});

describe("publishing", () => {
  it("needs a link or public profile, under a firm the person belongs to", async () => {
    await expect(publish(PARALEGAL)).rejects.toThrow(/firm-only/);
    await save(LAWYER, { visibility: "public", languages: ["English", "Spanish"], city: "Newark", state: "NJ" });
    await expect(publish(LAWYER, OTHER_FIRM)).rejects.toThrow();
  });

  it("goes live at once by default, with the hidden fields and the email left out", async () => {
    const r = await publish(LAWYER);
    expect(r.rows[0]!.status).toBe("published");
    const [copy] = (await versions(LAWYER)).rows;
    expect(copy!.content).toEqual({
      kind: "lawyer",
      name: "Ari Lane",
      title: "Attorney",
      firm: "Park & Lane LLP",
      headline: "Employment lawyer for growing companies",
      practiceAreas: ["employment", "litigation"],
      languages: ["English", "Spanish"],
      city: "Newark",
      state: "NJ",
    });
  });

  it("a newer copy replaces the live one, and every copy is kept", async () => {
    await save(LAWYER, { hidden: ["languages"], bio: "Ten years advising employers." });
    await publish(LAWYER);
    const rows = (await versions(LAWYER)).rows;
    expect(rows.map((v) => v.status)).toEqual(["replaced", "published"]);
    expect(rows[1]!.content).toMatchObject({ bio: "Ten years advising employers." });
    expect(rows[1]!.content).not.toHaveProperty("languages");
  });

  it("waits for an owner or admin when the firm asks for approval; only they decide", async () => {
    await as(OWNER, (q) => q.query("update public.workspaces set profiles_need_approval = true where id = $1", [FIRM]));
    const waiting = await publish(LAWYER);
    expect(waiting.rows[0]!.status).toBe("pending");
    // The live copy stays live while the new one waits.
    expect((await versions(LAWYER)).rows.map((v) => v.status)).toEqual(["replaced", "published", "pending"]);

    const id = waiting.rows[0]!.id;
    await expect(asUser(db, LAWYER, (q) => q.query("select public.decide_member_profile($1, true)", [id]))).rejects.toThrow();
    await expect(asUser(db, PARALEGAL, (q) => q.query("select public.decide_member_profile($1, true)", [id]))).rejects.toThrow();
    // The owner sees the firm's waiting copies; a colleague doesn't.
    expect((await asUser(db, OWNER, (q) => q.query("select 1 from public.member_profile_versions where status = 'pending'"))).rows).toHaveLength(1);
    expect((await asUser(db, PARALEGAL, (q) => q.query("select 1 from public.member_profile_versions"))).rows).toHaveLength(0);

    await as(OWNER, (q) => q.query("select public.decide_member_profile($1, true)", [id]));
    expect((await versions(LAWYER)).rows.map((v) => v.status)).toEqual(["replaced", "replaced", "published"]);
    await expect(asUser(db, OWNER, (q) => q.query("select public.decide_member_profile($1, false)", [id]))).rejects.toThrow(/already decided/);
  });

  it("a turned-down copy keeps its reason, and the live copy stays", async () => {
    const waiting = await publish(LAWYER);
    await as(OWNER, (q) => q.query("select public.decide_member_profile($1, false, 'Add your bar admission first.')", [waiting.rows[0]!.id]));
    const last = await db.query<{ status: string; note: string }>(
      "select status, note from public.member_profile_versions where id = $1",
      [waiting.rows[0]!.id],
    );
    expect(last.rows[0]).toEqual({ status: "rejected", note: "Add your bar admission first." });
    expect((await versions(LAWYER)).rows.filter((v) => v.status === "published")).toHaveLength(1);
  });

  it("copies are never written directly", async () => {
    await expect(
      asUser(db, LAWYER, (q) =>
        q.query("insert into public.member_profile_versions (user_id, workspace_id, slug, visibility, content, status) values ($1, $2, 'x-y-z', 'public', '{}', 'published')", [LAWYER, FIRM]),
      ),
    ).rejects.toThrow();
    await expect(asUser(db, LAWYER, (q) => q.query("update public.member_profile_versions set status = 'published'"))).rejects.toThrow();
    // The copy helper never reads someone else's profile (their email included).
    await expect(
      asUser(db, PARALEGAL, (q) => q.query("select private.member_profile_copy(m, $1) from public.member_profiles m where m.user_id = $2", [FIRM, LAWYER])),
    ).rejects.toThrow(/Only your own profile/);
  });

  it("withdrawing takes the profile off; leaving the firm does too, and the profile stays the person's", async () => {
    await as(LAWYER, (q) => q.query("select public.withdraw_member_profile()"));
    expect((await versions(LAWYER)).rows.some((v) => v.status === "published")).toBe(false);

    await as(OWNER, (q) => q.query("update public.workspaces set profiles_need_approval = false where id = $1", [FIRM]));
    await publish(LAWYER);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [FIRM, LAWYER]);
    expect((await versions(LAWYER)).rows.some((v) => v.status === "published")).toBe(false);
    expect((await db.query("select 1 from public.member_profiles where user_id = $1", [LAWYER])).rows).toHaveLength(1);
  });
});

// S7: what the states' rules on advertising ask of a page (20261224012090_advertising_rules).
describe("a page that answers to the bar", () => {
  const ADVOCATE = "5e3a0000-0000-4000-8000-0000000000c5";
  const cert = { field: "Civil trial law", by: "National Board of Trial Advocacy", year: 2019, approved: "aba" };
  const copies = async () =>
    (
      await db.query<{ status: string; kept: unknown; up: boolean; down: boolean; content: Record<string, unknown> }>(
        `select status, kept, live_from is not null as up, live_until is not null as down, content
         from public.member_profile_versions where user_id = $1 order by submitted_at, status`,
        [ADVOCATE],
      )
    ).rows;
  const publishWith = (kept: unknown) =>
    as(ADVOCATE, (q) => q.query<{ id: string; status: string }>("select * from public.publish_member_profile($1, $2::jsonb)", [FIRM, JSON.stringify(kept)]));

  beforeAll(async () => {
    await createUser(db, ADVOCATE, "noor@park.example");
    await db.query("update public.profiles set display_name = 'Noor Haddad' where id = $1", [ADVOCATE]);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [FIRM, ADVOCATE]);
    await save(ADVOCATE, { practicing_lawyer: true, visibility: "link" });
  });

  it("names who certified the lawyer, and refuses a certificate that doesn't say", async () => {
    await save(ADVOCATE, { certifications: JSON.stringify([cert]) });
    for (const bad of [{ field: "Tax" }, { ...cert, approved: "me" }, { ...cert, year: "2019" }, { ...cert, stars: 5 }, { ...cert, by: "" }, "Tax"])
      await expect(save(ADVOCATE, { certifications: JSON.stringify([bad]) }), JSON.stringify(bad)).rejects.toThrow();
    await expect(save(ADVOCATE, { certifications: JSON.stringify(Array(5).fill(cert)) })).rejects.toThrow();
    await expect(save(ADVOCATE, { certifications: JSON.stringify(cert) })).rejects.toThrow();
  });

  it("says how to reach them and who pays a lost case's costs, on the copy", async () => {
    await expect(save(ADVOCATE, { phone: "call me" })).rejects.toThrow();
    await expect(save(ADVOCATE, { contingency_costs: "maybe" })).rejects.toThrow();
    await save(ADVOCATE, { phone: "(212) 555-0142", street: "400 Madison Avenue", city: "New York", state: "NY", contingency_costs: "client", contingency_base: "before" });
    await publish(ADVOCATE);
    const first = (await copies())[0]!;
    expect(first.content).toMatchObject({ phone: "(212) 555-0142", street: "400 Madison Avenue", certifications: [cert] });
    // Costs belong to a contingent fee, which this page doesn't offer yet.
    expect(first.content).not.toHaveProperty("contingencyCosts");
    await save(ADVOCATE, { fee_models: ["contingency"], hidden: ["location", "email"] });
    await publish(ADVOCATE);
    const second = (await copies())[1]!;
    expect(second.content).toMatchObject({ contingencyCosts: "client", contingencyBase: "before", phone: "(212) 555-0142" });
    expect(second.content).not.toHaveProperty("street");
  });

  it("keeps what the lawyer was asked to look at with the copy, for them and the firm's admins", async () => {
    const kept = [{ id: "comparison", field: "bio", words: "best trial lawyer" }, { id: "amount", field: "experience", entry: 0 }];
    await publishWith(kept);
    expect((await copies()).map((c) => c.kept)).toEqual([[], [], kept]);
    for (const bad of [{ id: "comparison" }, { ...kept[0], says: "long" }, { ...kept[0], words: "x".repeat(201) }, { id: "<b>", field: "bio" }])
      await expect(publishWith([bad]), JSON.stringify(bad)).rejects.toThrow();
    await expect(publishWith({})).rejects.toThrow();
    const read = (who: string) => asUser(db, who, (q) => q.query("select kept from public.member_profile_versions where user_id = $1", [ADVOCATE]));
    expect((await read(OWNER)).rows).toHaveLength(3);
    expect((await read(PARALEGAL)).rows).toHaveLength(0);
  });

  it("knows whether what's saved is already the newest copy, live or waiting", async () => {
    const upToDate = async (who = ADVOCATE) => (await as(who, (q) => q.query<{ same: boolean }>("select public.member_profile_up_to_date($1) as same", [FIRM]))).rows[0]!.same;
    expect(await upToDate()).toBe(true);
    // Another word, another audience or another name on the account: each is something to publish. Put back, it isn't.
    await save(ADVOCATE, { headline: "Civil trials in New York" });
    expect(await upToDate()).toBe(false);
    await save(ADVOCATE, { headline: null });
    expect(await upToDate()).toBe(true);
    await save(ADVOCATE, { visibility: "public" });
    expect(await upToDate()).toBe(false);
    await save(ADVOCATE, { visibility: "link" });
    await db.query("update public.profiles set display_name = 'Noor Haddad-Reyes' where id = $1", [ADVOCATE]);
    expect(await upToDate()).toBe(false);
    await db.query("update public.profiles set display_name = 'Noor Haddad' where id = $1", [ADVOCATE]);
    expect(await upToDate()).toBe(true);
    // Someone with nothing out has everything to publish.
    expect(await upToDate(PARALEGAL)).toBe(false);
    await expect(db.query("select public.member_profile_up_to_date($1)", [FIRM])).resolves.toMatchObject({ rows: [{ member_profile_up_to_date: false }] });
  });

  it("knows the days each copy was up, and that a waiting one never was", async () => {
    expect((await copies()).map((c) => [c.status, c.up, c.down])).toEqual([["replaced", true, true], ["replaced", true, true], ["published", true, false]]);
    await as(OWNER, (q) => q.query("update public.workspaces set profiles_need_approval = true where id = $1", [FIRM]));
    const waiting = (await publishWith([])).rows[0]!;
    expect((await copies())[3]).toMatchObject({ status: "pending", up: false, down: false });
    const same = await as(ADVOCATE, (q) => q.query<{ same: boolean }>("select public.member_profile_up_to_date($1) as same", [FIRM]));
    expect(same.rows[0]!.same).toBe(true);
    await as(OWNER, (q) => q.query("select public.decide_member_profile($1, true)", [waiting.id]));
    expect((await copies()).slice(2).map((c) => [c.status, c.up, c.down])).toEqual([["replaced", true, true], ["published", true, false]]);
    await as(ADVOCATE, (q) => q.query("select public.withdraw_member_profile()"));
    expect((await copies())[3]).toMatchObject({ status: "withdrawn", up: true, down: true });
  });
});
