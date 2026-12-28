import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg } from "./harness";

// Phase 3, Slice 2: booking a consultation from the intake form. A synthetic firm; every name is invented.
const OWNER = "00000000-0000-4000-8000-0000000004a1"; // Fenwick & Doyle: owner
const LAWYER = "00000000-0000-4000-8000-0000000004a2"; // attorney who takes consultations
const STAFF = "00000000-0000-4000-8000-0000000004a3"; // paralegal
const RIVAL = "00000000-0000-4000-8000-0000000004a4"; // another firm's owner

let db: TestPg;
let firm: string;

/** Tomorrow (UTC) at hh:mm UTC, ISO. */
function tomorrowAt(hhmm: string): string {
  const d = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return new Date(`${d}T${hhmm}:00.000Z`).toISOString();
}

async function inquire(name: string): Promise<string> {
  const r = await db.query<{ token: string }>("select public.submit_intake('fenwick-doyle', $1, 'person', $2, 'a@example.com', null, 'Help.', '{}') as token", [
    randomUUID(),
    name,
  ]);
  return r.rows[0]!.token;
}

const book = (token: string, at: string) =>
  db.query<{ b: { starts_at: string; ends_at: string; time_zone: string } }>("select public.book_consultation('fenwick-doyle', $1, $2) as b", [token, at]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, OWNER, "owner@fenwickdoyle.example");
  await createUser(db, LAWYER, "lawyer@fenwickdoyle.example");
  await createUser(db, STAFF, "staff@fenwickdoyle.example");
  await createUser(db, RIVAL, "owner@brooklegal.example");
  firm = (
    await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Fenwick & Doyle', $1, 'UTC') returning id", [
      OWNER,
    ])
  ).rows[0]!.id;
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brook Legal', $1)", [RIVAL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')", [firm, LAWYER, STAFF]);
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', 'fenwick-doyle', 'Fenwick & Doyle', $2)`,
    [firm, OWNER],
  );
  // Every day, 9 to 5 UTC, so "tomorrow" always has hours.
  await db.query(
    "insert into public.calendar_settings (workspace_id, user_id, time_zone, work_days, work_start, work_end) values ($1, $2, 'UTC', '{0,1,2,3,4,5,6}', '09:00', '17:00')",
    [firm, LAWYER],
  );
  await db.query("insert into public.intake_settings (workspace_id, consult_with, consult_minutes) values ($1, $2, 30)", [firm, LAWYER]);
  // The attorney is in a meeting tomorrow 11:00 to 12:00.
  await db.query(
    "insert into public.events (workspace_id, kind, title, organizer_id, created_by, starts_at, ends_at, time_zone) values ($1, 'meeting', 'Partners meeting', $2, $2, $3, $4, 'UTC')",
    [firm, LAWYER, tomorrowAt("11:00"), tomorrowAt("12:00")],
  );
}, 120_000);

describe("the booking token", () => {
  it("comes back from the first send only", async () => {
    const id = randomUUID();
    const send = () =>
      db.query<{ t: string | null }>("select public.submit_intake('fenwick-doyle', $1, 'person', 'Ada Park', 'ada@example.com', null, 'Help.', '{}') as t", [id]);
    const first = (await send()).rows[0]!.t;
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect((await send()).rows[0]!.t).toBeNull();
    // Kept only as its hash.
    const stored = await db.query("select 1 from public.intake_inquiries where booking_token_hash = $1", [first]);
    expect(stored.rows).toHaveLength(0);
  });
});

describe("availability", () => {
  it("gives the attorney's hours, length and busy times, and nothing for a bad token or address", async () => {
    const token = await inquire("Bea Long");
    const range = [tomorrowAt("00:00"), tomorrowAt("23:59")];
    const a = (await db.query<{ a: { minutes: number; hours: { work_start: string }; busy: { starts_at: string; title?: string }[] } }>(
      "select public.intake_availability('fenwick-doyle', $1, $2, $3) as a",
      [token, ...range],
    )).rows[0]!.a;
    expect(a.minutes).toBe(30);
    expect(a.hours.work_start).toBe("09:00:00");
    expect(a.busy.map((b) => Date.parse(b.starts_at))).toContain(Date.parse(tomorrowAt("11:00")));
    // Times only: never what the event is.
    expect(JSON.stringify(a.busy)).not.toContain("Partners");
    for (const [address, t] of [["fenwick-doyle", "0".repeat(64)], ["brook-legal", token], ["fenwick-doyle", "nope"]]) {
      const r = await db.query("select public.intake_availability($1, $2, $3, $4) as a", [address, t, ...range]);
      expect(r.rows[0]).toEqual({ a: null });
    }
  });

  it("refuses members: only the server books", async () => {
    const token = await inquire("Cal Dunn");
    await expect(
      asUser(db, STAFF, (tx) => tx.query("select public.intake_availability('fenwick-doyle', $1, now(), now() + interval '1 day')", [token])),
    ).rejects.toThrow(/only the server/);
    await expect(asUser(db, STAFF, (tx) => tx.query("select public.book_consultation('fenwick-doyle', $1, now())", [token]))).rejects.toThrow(
      /only the server/,
    );
    await expect(
      asUser(db, STAFF, (tx) => tx.query("select private.intake_attorney_calendar($1, $2, now(), now() + interval '1 day')", [firm, LAWYER])),
    ).rejects.toThrow(/only the server/);
  });
});

describe("booking", () => {
  it("puts a consultation on the attorney's calendar, on the lead, once", async () => {
    const token = await inquire("Dee Marsh");
    const b = (await book(token, tomorrowAt("09:30"))).rows[0]!.b;
    expect(Date.parse(b.ends_at) - Date.parse(b.starts_at)).toBe(30 * 60_000);
    const ev = await db.query<{ kind: string; organizer_id: string; client_id: string; title: string }>(
      `select e.kind, e.organizer_id, e.client_id, e.title from public.events e
       join public.intake_inquiries i on i.event_id = e.id where i.booking_token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`,
      [token],
    );
    expect(ev.rows[0]).toMatchObject({ kind: "consultation", organizer_id: LAWYER, title: "Consultation: Dee Marsh" });
    await expect(book(token, tomorrowAt("14:00"))).rejects.toThrow(/already booked/);
    // The attorney sees it on their calendar; the paralegal can read the lead and so the event.
    const seen = await asUser(db, LAWYER, (tx) => tx.query("select id from public.events where kind = 'consultation' and title = 'Consultation: Dee Marsh'"));
    expect(seen.rows).toHaveLength(1);
  });

  it("refuses a busy time, one taken a moment ago, and one outside hours or too soon", async () => {
    const token = await inquire("Eli Ford");
    await expect(book(token, tomorrowAt("11:30"))).rejects.toThrow(/not a time/); // the meeting
    await expect(book(token, tomorrowAt("09:30"))).rejects.toThrow(/not a time/); // Dee's consultation
    await expect(book(token, tomorrowAt("16:45"))).rejects.toThrow(/not a time/); // runs past 5
    await expect(book(token, tomorrowAt("08:00"))).rejects.toThrow(/not a time/); // before 9
    await expect(book(token, tomorrowAt("10:10"))).rejects.toThrow(/not a time/); // off the quarter hour
    await expect(book(token, new Date(Date.now() + 3_600_000).toISOString())).rejects.toThrow(/not a time/);
    expect((await book(token, tomorrowAt("12:00"))).rows[0]!.b.time_zone).toBe("UTC");
  });

  it("opens nothing once the token has expired", async () => {
    const token = await inquire("Fay Grant");
    await db.query("begin");
    try {
      await db.query("update public.intake_inquiries set booking_expires_at = now() - interval '1 minute' where booking_token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [
        token,
      ]);
      await expect(book(token, tomorrowAt("15:00"))).rejects.toThrow(/opens nothing/);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("settings", () => {
  it("are read by the firm and changed by owners and admins only", async () => {
    const read = await asUser(db, STAFF, (tx) => tx.query("select consult_minutes from public.intake_settings where workspace_id = $1", [firm]));
    expect(read.rows).toEqual([{ consult_minutes: 30 }]);
    const changed = await asUser(db, STAFF, (tx) => tx.query("update public.intake_settings set consult_minutes = 60 where workspace_id = $1 returning 1", [firm]));
    expect(changed.rows).toHaveLength(0);
    const own = await asUser(db, OWNER, (tx) => tx.query("update public.intake_settings set consult_minutes = 45 where workspace_id = $1 returning updated_by", [firm]));
    expect(own.rows).toEqual([{ updated_by: OWNER }]);
    await expect(asUser(db, OWNER, (tx) => tx.query("update public.intake_settings set consult_with = $2 where workspace_id = $1", [firm, RIVAL]))).rejects.toThrow(
      /someone at the firm/,
    );
  });

  it("falls back to the owner when nobody is named", async () => {
    const r = await db.query<{ attorney: string; minutes: number }>("select * from private.intake_attorney($1)", [randomUUID()]);
    expect(r.rows[0]).toEqual({ attorney: null, minutes: 30 });
    await db.query("begin");
    try {
      await db.query("update public.intake_settings set consult_with = null where workspace_id = $1", [firm]);
      expect((await db.query<{ attorney: string }>("select attorney from private.intake_attorney($1)", [firm])).rows[0]!.attorney).toBe(OWNER);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("telling the firm", () => {
  const notices = async (inquirer: string) =>
    (
      await db.query<{ user_id: string; read: boolean; object: string; opens: boolean }>(
        `select n.user_id, n.read_at is not null as read, n.object, n.record_id = i.client_id as opens
         from public.notifications n join public.intake_inquiries i on i.id = n.inquiry_id
         where n.kind = 'inquiry' and i.name = $1 order by n.user_id`,
        [inquirer],
      )
    ).rows;
  const told = (user_id: string, read = false) => ({ user_id, read, object: "client", opens: true });

  it("tells its owners and admins and whoever takes consultations, and nobody else", async () => {
    await inquire("Gil Hart");
    expect(await notices("Gil Hart")).toEqual([told(OWNER), told(LAWYER)]);
    // Each reads only their own.
    for (const [who, n] of [[OWNER, 1], [LAWYER, 1], [STAFF, 0], [RIVAL, 0]] as const) {
      const seen = await asUser(db, who, (tx) =>
        tx.query("select 1 from public.notifications n join public.intake_inquiries i on i.id = n.inquiry_id where i.name = 'Gil Hart'"),
      );
      expect(seen.rows).toHaveLength(n);
    }
  });

  it("tells the attorney again once a time is booked, in place of the first", async () => {
    const token = await inquire("Hana Ives");
    await db.query("update public.notifications set read_at = now() where kind = 'inquiry'");
    await book(token, tomorrowAt("13:00"));
    expect(await notices("Hana Ives")).toEqual([told(OWNER, true), told(LAWYER)]);
  });

  it("asks nobody to look any more once someone has reviewed the lead", async () => {
    await inquire("Ida Joss");
    await db.query("update public.intake_inquiries set review = 'conflict', reviewed_at = now() where name = 'Ida Joss'");
    expect(await notices("Ida Joss")).toEqual([told(OWNER, true), told(LAWYER, true)]);
  });

  it("says nothing to someone who turned requests off, or about a lead a lawyer added from their own page", async () => {
    await db.query("insert into public.notification_preferences (workspace_id, user_id, requests) values ($1, $2, false)", [firm, OWNER]);
    await inquire("Kay Lund");
    expect(await notices("Kay Lund")).toEqual([told(LAWYER)]);
    await db.query("delete from public.notification_preferences where user_id = $1", [OWNER]);
    await db.query(
      `insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client, source)
       select gen_random_uuid(), workspace_id, client_id, kind, 'Lee Moss', summary, false, false, 'profile' from public.intake_inquiries where name = 'Kay Lund'`,
    );
    expect(await notices("Lee Moss")).toEqual([]);
  });

  it("keeps an inquiry on its own kind of notice, and an inquiry's notice on an inquiry", async () => {
    const add = (kind: string, inquiry: string | null) =>
      db.query("insert into public.notifications (workspace_id, user_id, kind, object, record_id, inquiry_id) select workspace_id, $1, $2, 'client', client_id, $3 from public.intake_inquiries limit 1", [OWNER, kind, inquiry]);
    const id = (await db.query<{ id: string }>("select id from public.intake_inquiries limit 1")).rows[0]!.id;
    await expect(add("inquiry", null)).rejects.toThrow(/notifications_inquiry_pair/);
    await expect(add("team", id)).rejects.toThrow(/notifications_/);
  });
});
