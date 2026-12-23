import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg } from "./harness";

// S1 and S15: "Talk to us" requests and letters from the public site. No firm owns them; only the server reads or writes them.
const MEMBER = "00000000-0000-4000-8000-0000000009a1";

let db: TestPg;

const submit = (email: string, plan = "Practice") =>
  db.query<{ id: string | null }>("select public.submit_site_inquiry($1, 'Robin Vale', $2, 'Vale Law', '2-5', 'We want a demo.') as id", [plan, email]);

const letter = (topic: string, email: string) =>
  db.query<{ id: string | null }>("select public.submit_site_letter($1, 'Sam Lisle', $2, null, null, 'A line or two.') as id", [topic, email]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, MEMBER, "member@valelaw.example");
});

describe("site inquiries", () => {
  it("saves a request through the server, trimmed, with the email lower-cased", async () => {
    const r = await submit("  Robin@ValeLaw.example ");
    expect(r.rows[0]!.id).toBeTruthy();
    const rows = await db.query<{ email: string; firm: string }>("select email, firm from public.site_inquiries_recent(10)");
    expect(rows.rows[0]).toMatchObject({ email: "robin@valelaw.example", firm: "Vale Law" });
  });

  it("refuses a plan, email or team size it doesn't know", async () => {
    await expect(submit("robin@valelaw.example", "Enterprise")).rejects.toThrow();
    await expect(submit("not-an-email")).rejects.toThrow();
    await expect(
      db.query("select public.submit_site_inquiry('Firm', 'Robin', 'r@valelaw.example', null, 'lots', null)"),
    ).rejects.toThrow();
  });

  it("drops a sixth request from one address in a day without saying so", async () => {
    for (let i = 0; i < 4; i++) expect((await submit("ROBIN@valelaw.example")).rows[0]!.id).toBeTruthy();
    expect((await submit("robin@valelaw.example")).rows[0]!.id).toBeNull();
    expect((await submit("someone.else@valelaw.example")).rows[0]!.id).toBeTruthy();
  });

  it("saves a letter by what it's about, in the same list", async () => {
    const r = await letter("problem", "Sam@Lisle.example");
    expect(r.rows[0]!.id).toBeTruthy();
    const rows = await db.query<{ plan: string | null; topic: string | null; email: string }>("select plan, topic, email from public.site_inquiries_recent(50) where email = 'sam@lisle.example'");
    expect(rows.rows).toEqual([{ plan: null, topic: "problem", email: "sam@lisle.example" }]);
    await expect(letter("gossip", "sam@lisle.example")).rejects.toThrow();
    // Someone who came to sign up before it opened is in the list too.
    expect((await letter("access", "sam@lisle.example")).rows[0]!.id).toBeTruthy();
    // Every row is a request about a plan or a letter about something, never both or neither.
    await expect(db.query("insert into public.site_inquiries (plan, topic, name, email) values ('Firm', 'price', 'x', 'x@y.example')")).rejects.toThrow();
    await expect(db.query("insert into public.site_inquiries (name, email) values ('x', 'x@y.example')")).rejects.toThrow();
  });

  it("counts an address's letters and requests together, and refuses a flood from many addresses", async () => {
    for (let i = 0; i < 3; i++) expect((await letter("how", "pat@lisle.example")).rows[0]!.id).toBeTruthy();
    for (let i = 0; i < 2; i++) expect((await submit("pat@lisle.example")).rows[0]!.id).toBeTruthy();
    expect((await letter("how", "pat@lisle.example")).rows[0]!.id).toBeNull();
    await db.query("insert into public.site_inquiries (topic, name, email) select 'other', 'Bot', 'bot' || n || '@flood.example' from generate_series(1, 100) n");
    await expect(letter("how", "one.more@lisle.example")).rejects.toThrow(/too many letters/);
    await expect(submit("one.more@lisle.example")).rejects.toThrow(/too many requests/);
    await db.query("delete from public.site_inquiries where email like '%@flood.example'");
    expect((await letter("how", "one.more@lisle.example")).rows[0]!.id).toBeTruthy();
  });

  it("is invisible to a signed-in person: no rows, no writes, no functions", async () => {
    await asUser(db, MEMBER, async (q) => {
      await expect(q.query("select * from public.site_inquiries")).rejects.toThrow();
      await expect(q.query("insert into public.site_inquiries (plan, name, email) values ('Firm', 'x', 'x@y.example')")).rejects.toThrow();
      await expect(q.query("select * from public.site_inquiries_recent(10)")).rejects.toThrow();
      await expect(q.query("select public.submit_site_inquiry('Firm', 'x', 'x@y.example', null, null, null)")).rejects.toThrow();
      await expect(q.query("select public.submit_site_letter('other', 'x', 'x@y.example', null, null, null)")).rejects.toThrow();
    });
  });
});
