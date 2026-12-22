import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg } from "./harness";

// S1: "Talk to us" requests from the public site. No firm owns them; only the server reads or writes them.
const MEMBER = "00000000-0000-4000-8000-0000000009a1";

let db: TestPg;

const submit = (email: string, plan = "Practice") =>
  db.query<{ id: string | null }>("select public.submit_site_inquiry($1, 'Robin Vale', $2, 'Vale Law', '2-5', 'We want a demo.') as id", [plan, email]);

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

  it("is invisible to a signed-in person: no rows, no writes, no functions", async () => {
    await asUser(db, MEMBER, async (q) => {
      await expect(q.query("select * from public.site_inquiries")).rejects.toThrow();
      await expect(q.query("insert into public.site_inquiries (plan, name, email) values ('Firm', 'x', 'x@y.example')")).rejects.toThrow();
      await expect(q.query("select * from public.site_inquiries_recent(10)")).rejects.toThrow();
      await expect(q.query("select public.submit_site_inquiry('Firm', 'x', 'x@y.example', null, null, null)")).rejects.toThrow();
    });
  });
});
