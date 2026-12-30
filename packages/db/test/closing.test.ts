import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { allowSeveralFirms, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Closing a matter (O: Firm operations, slice 5): the checklist reads every product, an exception covers only what
 * was seen, closing reads it all again, and nothing else takes an open matter to Closed. Synthetic firm and people.
 */
const DANA = "00000000-0000-4000-8000-0000000005a1"; // owner
const SAM = "00000000-0000-4000-8000-0000000005a2"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000005a3"; // paralegal
const KIM = "00000000-0000-4000-8000-0000000005a4"; // attorney, stands in for Dana
const LEE = "00000000-0000-4000-8000-0000000005a5"; // attorney, who leaves the firm
const THEIR_EVENT = "A private event of someone who can't open this matter any more";
const THEIR_TIMER = "The timer of someone who can't open this matter any more";

let db: TestPg;
let firm: string;
let client: string;
let matter: string;
let other: string;
let n = 0;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[] = [], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const as = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);
const call = <T>(user: string, sql: string, params: unknown[]) => as(user, (tx) => one<{ r: T }>(`select ${sql} as r`, params, tx)).then((x) => x.r);
async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

type Check = {
  kind: string;
  byHand: boolean;
  state: string;
  open: number | null;
  new: number | null;
  hidden: number | null;
  seen: string;
  items: { id: string | null; label: string; state: string | null; at: string | null; day: string | null; covered: boolean; cents: number | null }[];
  groups: { state: string | null; n: number; cents: number | null; covered: boolean }[];
  answers: { answer: string; note: string | null; by: string | null }[];
  owner: { id: string; name: string } | null;
};
type View = {
  status: string;
  mayClose: boolean;
  closedOn: string | null;
  wasOpen: boolean;
  people: { id: string; name: string }[];
  checks: Check[];
  history: { version: number; state: string; closedBy: string | null; outcome: { kind: string; state: string; open: number | null; left: string[]; answers: { note: string | null }[] }[] | null; reopenReason: string | null; reopenedBy: string | null }[];
};
const view = (who: string, m = matter) => call<View | null>(who, "public.matter_closing($1)", [m]);
const check = async (kind: string, who = DANA, m = matter) => (await view(who, m))!.checks.find((c) => c.kind === kind)!;
const answer = (who: string, kind: string, what: string, why: string | null = null, seen: string | null = null, m = matter) =>
  call<{ saved: boolean; reason?: string }>(who, "public.answer_closing_check($1, $2, $3, $4, $5)", [m, kind, what, why, seen]);
const close = (who: string, m = matter) => call<{ closed: boolean; already?: boolean; reason?: string; left?: string[] }>(who, "public.close_matter($1)", [m]);
const reopen = (who: string, why: string | null, m = matter) =>
  call<{ reopened: boolean; already?: boolean; reason?: string }>(who, "public.reopen_matter($1, $2)", [m, why]);
/** The three checks only a person can answer. */
async function byHand(m = matter) {
  for (const kind of ["held_money", "closing_letter", "originals"]) expect(await answer(DANA, kind, "done", null, null, m)).toEqual({ saved: true });
}
const except = async (kind: string, why = "The client agreed to this", who = DANA, m = matter) => answer(who, kind, "exception", why, (await check(kind, who, m)).seen, m);
const status = (m = matter) => one<{ status: string; closed_on: string | null; work: string | null; stage: string }>(
  `select m.status::text, m.closed_on::text, w.name as work, s.name as stage from public.matters m
   join public.pipeline_stages s on s.id = m.intake_stage_id left join public.pipeline_stages w on w.id = m.work_stage_id where m.id = $1`, [m]);
const task = (m = matter, title = "Send the final letter") =>
  as(DANA, (tx) => id("insert into public.tasks (workspace_id, title, client_id, matter_id) values ($1, $2, $3, $4) returning id", [firm, title, client, m], tx));

/** Whether a matter's channel in Messages is archived. */
const archived = async (m = matter) => (await one<{ v: boolean }>("select archived_at is not null as v from public.channels where matter_id = $1", [m])).v;

async function openMatter(name: string, access = "open") {
  return id(
    `insert into public.matters (workspace_id, client_id, name, created_by, lead_id, access, conflicts_status, conflicts_checked_at, engagement_status, status, practice_area, fee_terms)
     values ($1, $2, $3, $4, $4, $5::public.matter_access, 'cleared', now(), 'signed', 'open', 'Litigation', 'hourly') returning id`,
    [firm, client, name, DANA, access],
  );
}
/** A client that only Dana, or whoever leads its one matter, can open. */
async function walledClient(lead = DANA) {
  const wall = await id("insert into public.clients (workspace_id, name, kind, created_by) values ($1, $2, 'organization', $3) returning id", [firm, `Walled Holdings ${n}`, lead]);
  await db.query("insert into public.matters (workspace_id, client_id, name, created_by, lead_id, access) values ($1, $2, 'A sale', $3, $3, 'walled')", [firm, wall, lead]);
  return wall;
}
const join = (who: string) => db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, who]);
const onTeam = (who: string, m: string) => db.query("insert into public.matter_team (matter_id, user_id, added_by) values ($1, $2, $3)", [m, who, DANA]);
const offTeam = (who: string, m: string) => db.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, who]);
/** Someone's timer, on this matter now. */
const runTimer = (who: string, m = matter) =>
  db.query("insert into public.timers (user_id, workspace_id, matter_id, run_started_at) values ($1, $2, $3, now()) on conflict (user_id) do update set matter_id = excluded.matter_id", [who, firm, m]);
/** A meeting nine days off, on somebody's calendar. */
const meeting = (who: string, title: string, visibility = "private", m = matter) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, client_id, organizer_id, created_by, time_zone, visibility, starts_at, ends_at)
     values ($1, 'meeting', $2, $3, $4, $5, $5, 'America/New_York', $6, now() + interval '9 days', now() + interval '9 days 1 hour') returning id`,
    [firm, title, m, client, who, visibility],
  );
const log = async (m = matter) =>
  (await db.query<{ summary: string }>("select summary from public.audit_events where matter_id = $1 and action = 'matter.closing_answered' order by id", [m])).rows.map((r) => r.summary.replace(/^Closing [^:]*: /, ""));

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  await createUser(db, DANA, "dana@example.test");
  await createUser(db, SAM, "sam@example.test");
  await createUser(db, PRIYA, "priya@example.test");
  await createUser(db, KIM, "kim@example.test");
  await createUser(db, LEE, "lee@example.test");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hartwell Test LLP', $1) returning id", [DANA]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal'), ($1, $4, 'attorney')",
    [firm, SAM, PRIYA, KIM],
  );
  client = await id("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Acme Supply', 'organization', $2) returning id", [firm, DANA]);
});
beforeEach(async () => {
  n += 1;
  matter = await openMatter(`Matter ${n}`);
  other = await openMatter(`Other ${n}`);
});

describe("the checklist", () => {
  it("is clear where nothing's open, and asks a person what Spector can't read", async () => {
    const v = (await view(DANA))!;
    expect(v.checks.map((c) => [c.kind, c.state])).toEqual([
      ["tasks", "clear"], ["dates", "clear"], ["agreements", "clear"], ["discovery", "clear"], ["offers", "clear"], ["waiting", "clear"],
      ["releases", "clear"], ["cover", "clear"], ["hold", "clear"], ["billing", "clear"], ["held_money", "open"], ["closing_letter", "open"], ["originals", "open"],
    ]);
    expect(v).toMatchObject({ status: "open", mayClose: true, history: [] });
    expect(v.checks.every((c) => c.owner?.id === DANA)).toBe(true);
    expect(v.people.map((p) => p.id).toSorted()).toEqual([DANA, SAM, PRIYA, KIM]);
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["held_money", "closing_letter", "originals"] });
  });

  it("reads each product", async () => {
    await task();
    await db.query("insert into public.events (workspace_id, kind, title, matter_id, client_id, organizer_id, created_by, time_zone, all_day, start_date, end_date, responsible_id) values ($1, 'deadline', 'Answer due', $2, $3, $4, $4, 'America/New_York', true, '2020-01-02', '2020-01-03', $4)", [firm, matter, client, DANA]);
    await db.query("insert into public.events (workspace_id, kind, title, matter_id, client_id, organizer_id, created_by, time_zone, starts_at, ends_at) values ($1, 'hearing', 'Motion hearing', $2, $3, $4, $4, 'America/New_York', now() + interval '9 days', now() + interval '9 days 1 hour'), ($1, 'meeting', 'Last month', $2, $3, $4, $4, 'America/New_York', now() - interval '30 days', now() - interval '29 days')", [firm, matter, client, DANA]);
    await db.query("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Fee amendment', $4, $4, $4)", [firm, client, matter, DANA]);
    const set = await as(DANA, (tx) => id("insert into public.discovery_sets (workspace_id, matter_id, kind, title, direction, served_on) values ($1, $2, 'interrogatories', 'First set', 'received', current_date) returning id", [firm, matter], tx));
    await as(DANA, (tx) => tx.query("insert into public.discovery_items (workspace_id, matter_id, set_id, number, body) values ($1, $2, $3, 1, 'State your name.'), ($1, $2, $3, 2, 'State your address.')", [firm, matter, set]));
    const deal = await as(DANA, (tx) => id("insert into public.negotiations (workspace_id, matter_id, title) values ($1, $2, 'Settlement') returning id", [firm, matter], tx));
    await as(DANA, (tx) => tx.query("insert into public.offer_events (workspace_id, matter_id, negotiation_id, revision, kind, made_by, amount_cents, source) values ($1, $2, $3, 1, 'offer', 'theirs', 500000, 'Letter')", [firm, matter, deal]));
    await as(DANA, (tx) => tx.query("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, 'Signed lease', 'Acme', current_date)", [firm, matter]));
    await as(DANA, (tx) => tx.query("insert into public.client_promises (workspace_id, client_id, matter_id, words, due_on) values ($1, $2, $3, 'A copy of the order', current_date)", [firm, client, matter]));
    await db.query("insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, rate_cents, created_by) values ($1, $2, $3, $4, current_date, 60, 30000, $4), ($1, $2, $3, $4, current_date, 30, 30000, $4)", [firm, matter, client, SAM]);
    const v = (await view(DANA))!;
    expect(Object.fromEntries(v.checks.filter((c) => !c.byHand).map((c) => [c.kind, c.open]))).toEqual({
      tasks: 1, dates: 2, agreements: 1, discovery: 2, offers: 1, waiting: 2, releases: 0, cover: 0, hold: 0, billing: 2,
    });
    expect((await check("dates")).items.map((i) => i.label)).toEqual(["Answer due", "Motion hearing"]);
    // Work not billed is one line with its total; the page has no list of it.
    expect(await check("billing")).toMatchObject({ groups: [{ state: "unbilled_time", n: 2, cents: 45000, covered: false }], items: [] });
    // The other matter of the same client has none of it.
    expect((await view(DANA, other))!.checks.filter((c) => !c.byHand).every((c) => c.state === "clear")).toBe(true);
  });

  it("counts a court's order nobody has approved, until somebody does", async () => {
    const order = await id("insert into public.schedule_changes (workspace_id, matter_id, order_title, order_date, kind, prepared_by) values ($1, $2, 'Amended scheduling order', current_date, 'adds', $3) returning id", [firm, matter, PRIYA]);
    expect(await check("dates")).toMatchObject({ state: "open", open: 1, items: [{ id: order, label: "Amended scheduling order", state: "order", at: null, day: null }] });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["dates"] });
    await db.query("update public.schedule_changes set state = 'applied', decided_by = $2, decided_at = now() where id = $1", [order, DANA]);
    expect(await close(DANA)).toEqual({ closed: true });
  });

  it("counts a discovery set nobody has added the requests of", async () => {
    const set = await as(DANA, (tx) => id("insert into public.discovery_sets (workspace_id, matter_id, kind, title, direction, served_on, response_due_on) values ($1, $2, 'interrogatories', 'Second set', 'received', '2026-12-01', '2027-01-04') returning id", [firm, matter], tx));
    expect(await check("discovery")).toMatchObject({ state: "open", open: 1, items: [{ id: set, label: "Second set", state: "empty", day: "2027-01-04" }] });
    await as(DANA, (tx) => tx.query("insert into public.discovery_items (workspace_id, matter_id, set_id, number, body) values ($1, $2, $3, 1, 'State your name.')", [firm, matter, set]));
    expect(await check("discovery")).toMatchObject({ open: 1, items: [{ label: "Second set, no. 1", state: "requested" }] });
  });

  it("counts a repeating event once, by when it stops, and nothing of one that was deleted", async () => {
    const weekly = (title: string) =>
      as(DANA, (tx) => id("insert into public.events (workspace_id, kind, title, matter_id, time_zone, starts_at, ends_at, recurrence) values ($1, 'meeting', $2, $3, 'America/New_York', '2026-01-05T15:00:00Z', '2026-01-05T16:00:00Z', 'FREQ=WEEKLY;UNTIL=20991231') returning id", [firm, title, matter], tx));
    const kept = await weekly("Weekly call");
    const gone = await weekly("Old call");
    for (const [series, title] of [[kept, "Weekly call, moved"], [gone, "Old call, moved"]])
      await as(DANA, (tx) => tx.query("insert into public.events (workspace_id, kind, title, matter_id, time_zone, starts_at, ends_at, series_id, occurrence) values ($1, 'meeting', $2, $3, 'America/New_York', now() + interval '9 days', now() + interval '9 days 1 hour', $4, '2027-01-04T15:00:00.000Z')", [firm, title, matter, series]));
    await as(DANA, (tx) => tx.query("update public.events set deleted_at = now() where id = $1", [gone]));
    expect((await check("dates")).items.map((i) => [i.label, i.state, i.at === null, i.day])).toEqual([
      ["Weekly call, moved", "meeting", false, null],
      ["Weekly call", "repeats", true, "2099-12-31"],
    ]);
  });

  it("counts a meeting planned in Meetings alone, until it's over or off", async () => {
    const plan = (title: string, from: string) =>
      as(DANA, (tx) => id("insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone) values ($1, $2, $3, now() + $4::interval, now() + $4::interval + interval '1 hour', 'America/New_York') returning id", [firm, title, matter, from], tx));
    const conference = await plan("Settlement conference", "9 days");
    await plan("Last month's call", "-30 days");
    expect(await check("dates")).toMatchObject({ state: "open", open: 1, items: [{ id: conference, label: "Settlement conference", state: "session", at: expect.any(String), day: null }] });
    // Whoever opens the matter may open it, by its own rule too.
    for (const who of [SAM, PRIYA]) {
      expect(await check("dates", who)).toMatchObject({ open: 1, hidden: 0 });
      expect((await as(who, (tx) => tx.query("select 1 from public.meeting_sessions where id = $1", [conference]))).rows).toHaveLength(1);
    }
    // One made from a calendar event is that event, once.
    const exit = await meeting(DANA, "Exit call", "default");
    await call(DANA, "public.meeting_for_event($1)", [exit]);
    expect((await check("dates")).items.map((i) => i.label).toSorted()).toEqual(["Exit call", "Settlement conference"]);
    await db.query("update public.events set deleted_at = now() where id = $1", [exit]);

    await byHand();
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["dates"] });
    expect(await except("dates")).toEqual({ saved: true });
    await as(DANA, (tx) => tx.query("update public.meeting_sessions set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = $1", [conference]));
    expect((await check("dates")).state).toBe("open");
    await as(DANA, (tx) => tx.query("update public.meeting_sessions set state = 'canceled' where id = $1", [conference]));
    expect((await check("dates")).state).toBe("clear");
    expect(await close(DANA)).toEqual({ closed: true });
  });

  it("counts a meeting filed on the matter whose event is on another one, or on none", async () => {
    const filed = async (who: string, event: string) => {
      const session = await call<string>(who, "public.meeting_for_event($1)", [event]);
      expect((await as(who, (tx) => tx.query("update public.meeting_sessions set matter_id = $2 where id = $1 returning id", [session, matter]))).rows).toHaveLength(1);
      return session;
    };
    const conference = await meeting(DANA, "Settlement conference", "default", other);
    await db.query("update public.events set matter_id = null, client_id = null where id = $1", [conference]);
    const filedConference = await filed(DANA, conference);
    await filed(DANA, await meeting(DANA, "Mediation", "default", other));
    expect((await check("dates")).items.map((i) => [i.label, i.state]).toSorted()).toEqual([["Mediation", "session"], ["Settlement conference", "session"]]);
    expect((await check("dates")).items.map((i) => i.id)).toContain(filedConference);
    // The event itself still counts where it is.
    expect((await check("dates", DANA, other)).items.map((i) => [i.label, i.state])).toEqual([["Mediation", "meeting"]]);

    // Somebody's private one is named to them alone, and counted for everyone else.
    const word = await meeting(KIM, "A word with the other side", "private", other);
    await filed(KIM, word);
    expect(await check("dates", KIM)).toMatchObject({ open: 3, hidden: 0 });
    expect(await check("dates", DANA)).toMatchObject({ open: 3, hidden: 1 });
    expect(JSON.stringify(await view(DANA))).not.toContain("A word with the other side");
    // Off the calendar, it's no date any more.
    await db.query("update public.events set deleted_at = now() where id = any ($1)", [[word, conference]]);
    expect((await check("dates")).items.map((i) => i.label)).toEqual(["Mediation"]);
  });

  it("counts an update the client hasn't had, and a package sent back for changes", async () => {
    const write = (who: string, body: string, state: string) =>
      as(who, (tx) => id("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, 'email', $4, $5) returning id", [firm, client, matter, body, state], tx));
    const held = await write(PRIYA, "The court granted your motion.", "held");
    const bounced = await write(DANA, `The hearing moved to Friday. ${"Bring the signed lease. ".repeat(9)}`, "sent");
    await write(DANA, "Not finished", "draft");
    expect(await check("waiting")).toMatchObject({ open: 1, items: [{ id: held, label: "The court granted your motion.", state: "held", at: null, day: null }] });
    await as(DANA, (tx) => tx.query("update public.client_updates set status = 'failed', failed_reason = 'Mailbox full' where id = $1", [bounced]));
    for (const who of [DANA, PRIYA]) {
      const waiting = await check("waiting", who);
      expect(waiting).toMatchObject({ state: "open", open: 2, hidden: 0 });
      expect(waiting.items.map((i) => [i.id, i.state])).toEqual([[held, "held"], [bounced, "failed"]]);
      expect(waiting.items[1]!.label).toMatch(/^The hearing moved to Friday\. .*…$/);
    }

    const letter = await id("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Advice', $4, $4, $4) returning id", [firm, client, matter, DANA]);
    const release = await call<string>(DANA, "public.create_release($1, 'advice', 'Advice letter', 'Advise on the offer', $2)", [matter, letter]);
    await call(DANA, "public.set_release_recipients($1, $2::jsonb)", [release, JSON.stringify([{ name: "Ada Moss", address: "ada@acme.example" }])]);
    // A draft nobody has asked about isn't on its way out.
    expect((await check("releases")).state).toBe("clear");
    const { fingerprint } = await call<{ fingerprint: string }>(DANA, "public.request_release_approval($1, $2)", [release, SAM]);
    expect((await check("releases")).items).toMatchObject([{ id: release, state: "awaiting_approval" }]);
    await call(SAM, "public.decide_release($1, false, $2, 'Name the deadline')", [release, fingerprint]);
    expect(await check("releases")).toMatchObject({ state: "open", open: 1, items: [{ id: release, label: "Advice letter", state: "changes" }] });

    await byHand();
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["waiting", "releases"] });
    // Approved and sent, sent again, and kept in the firm: there's nothing left.
    await as(SAM, (tx) => tx.query("update public.client_updates set status = 'sent' where id = any ($1::uuid[])", [[held, bounced]]));
    await as(DANA, (tx) => tx.query("select public.update_release($1, p_kind => 'internal')", [release]));
    expect(await close(DANA)).toEqual({ closed: true });
  });

  it("asks about a legal hold, which is released first or stays with a reason", async () => {
    const place = (why: string) => as(DANA, (tx) => tx.query("select public.matter_place_hold($1, $2)", [matter, why]));
    await place("A claim is expected");
    await byHand();
    expect(await check("hold")).toMatchObject({ state: "open", open: 1, hidden: 0, items: [{ label: "A claim is expected", state: null, day: null }] });
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["hold"] });
    expect(await except("hold", "It outlasts the matter")).toEqual({ saved: true });
    expect((await check("hold")).state).toBe("excepted");
    // Another hold is another question.
    await as(DANA, (tx) => tx.query("select public.matter_release_hold($1)", [matter]));
    expect((await check("hold")).state).toBe("clear");
    await place("A second claim");
    expect((await check("hold")).state).toBe("open");
    expect(await except("hold", "So does this one")).toEqual({ saved: true });
    expect(await close(DANA)).toEqual({ closed: true });
    expect((await view(SAM))!.history[0]!.outcome!.find((o) => o.kind === "hold")).toMatchObject({ state: "excepted", open: 1, left: ["A second claim"] });
    // Closed, it's still on hold.
    await expect(as(DANA, (tx) => tx.query("update public.matters set deleted_at = now() where id = $1", [matter]))).rejects.toThrow("on_hold");
  });

  it("lists everything a reason would cover, however long", async () => {
    for (let i = 1; i <= 9; i++) await task(matter, `Step ${i}`);
    expect((await check("tasks")).items.map((i) => i.label)).toEqual(Array.from({ length: 9 }, (_, i) => `Step ${i + 1}`));
  });

  it("counts what the asker can't open, and says nothing of it", async () => {
    await meeting(SAM, "About leaving the firm");
    const dates = await check("dates");
    expect(dates).toMatchObject({ state: "open", open: 1, hidden: 1, items: [] });
    expect(JSON.stringify(await view(DANA))).not.toContain("leaving");
    // Not theirs to let stand, either.
    expect(await answer(DANA, "dates", "exception", "Fine", dates.seen)).toEqual({ saved: false, reason: "changed" });
    // Each lets their own stand, and the two add up.
    await meeting(DANA, "Dana only");
    expect(await except("dates")).toEqual({ saved: true });
    expect(await check("dates")).toMatchObject({ state: "open", open: 2, new: 1, hidden: 1 });
    expect(await except("dates", "Moved to my own calendar", SAM)).toEqual({ saved: true });
    expect((await check("dates")).state).toBe("excepted");
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    // What's kept is for everyone who opens the matter, so neither is named in it.
    expect((await view(DANA))!.history[0]!.outcome!.find((o) => o.kind === "dates")).toMatchObject({ state: "excepted", open: 2, left: [] });
  });

  it("keeps a task or a promise about a contact for whoever can open them", async () => {
    // Pat leaves this client for one that's behind a wall.
    const pat = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Pat', 'Quill', $2, $3) returning id", [firm, client, DANA]);
    await as(DANA, (tx) => tx.query("insert into public.tasks (workspace_id, title, person_id, matter_id) values ($1, 'Ask Pat Quill about the sale', $2, $3)", [firm, pat, matter]));
    await as(DANA, (tx) => tx.query("insert into public.client_promises (workspace_id, client_id, matter_id, words, audience_id, due_on) values ($1, $2, $3, 'Pat Quill gets the drafts', $4, current_date)", [firm, client, matter, pat]));
    expect((await check("tasks", SAM)).items).toHaveLength(1);
    await db.query("update public.people set client_id = $2 where id = $1", [pat, await walledClient()]);
    for (const who of [SAM, PRIYA]) {
      const v = await view(who);
      expect(JSON.stringify(v)).not.toContain("Pat");
      for (const kind of ["tasks", "waiting"]) expect(v!.checks.find((c) => c.kind === kind)).toMatchObject({ state: "open", open: 1, hidden: 1, items: [], groups: [] });
    }
    // Sam can't let stand what Sam can't see. Dana, who can, may.
    expect(await except("tasks", "Fine", SAM)).toEqual({ saved: false, reason: "changed" });
    expect((await check("tasks")).items.map((i) => i.label)).toEqual(["Ask Pat Quill about the sale"]);
    expect(await except("tasks")).toEqual({ saved: true });
    expect(await except("waiting")).toEqual({ saved: true });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect((await view(DANA))!.history[0]!.outcome!.filter((o) => ["tasks", "waiting"].includes(o.kind)).map((o) => [o.state, o.open, o.left])).toEqual([["excepted", 1, []], ["excepted", 1, []]]);
  });

  it("lets a lawyer settle what was private to someone who has left the firm", async () => {
    await join(LEE);
    await meeting(LEE, "A word with the other side");
    await runTimer(LEE);
    // While Lee is here, both are Lee's to settle.
    expect(await check("dates")).toMatchObject({ open: 1, hidden: 1, items: [] });
    expect(await check("billing")).toMatchObject({ open: 1, hidden: 1, groups: [] });
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEE]);

    expect(await check("dates")).toMatchObject({ open: 1, hidden: 0, items: [{ id: null, label: THEIR_EVENT, state: null, at: null, day: null }] });
    expect(await check("billing")).toMatchObject({ open: 1, hidden: 0, items: [{ id: null, label: THEIR_TIMER, state: "former_timer", at: null }] });
    expect(JSON.stringify(await view(DANA))).not.toMatch(/other side/);
    // Someone who doesn't see billing learns nothing of the timer.
    expect(await check("billing", PRIYA)).toMatchObject({ open: null, hidden: null, items: [] });
    expect(await except("dates", "Lee left in November")).toEqual({ saved: true });
    expect(await except("billing", "Lee left in November")).toEqual({ saved: true });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect((await view(PRIYA))!.history[0]!.outcome!.find((o) => o.kind === "dates")).toMatchObject({ state: "excepted", left: [THEIR_EVENT] });
  });

  it("lets a lawyer settle what was private to someone at the firm who can't open the matter now, however they could before", async () => {
    const walled = await openMatter(`Walled ${n}`, "walled");
    const [team, covered, stood, shared] = [await openMatter(`Team ${n}`, "team"), await openMatter(`Covered ${n}`, "team"), await openMatter(`Stood in ${n}`, "team"), await openMatter(`Shared ${n}`, "team")];
    const dana = (sql: string, params: unknown[]) => as(DANA, (tx) => tx.query(sql, params));
    const cover = (m: string) => dana("select public.grant_cover($1, $2, $3::uuid[], now() + interval '5 days')", [DANA, KIM, [m]]);
    const wallOff = (m: string) => db.query("update public.matters set access = 'walled' where id = $1", [m]);
    const ways: [string, string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ["on the team of a walled matter", walled, () => onTeam(KIM, walled), () => offTeam(KIM, walled)],
      ["on the team of a team matter", team, () => onTeam(KIM, team), () => offTeam(KIM, team)],
      ["covering for someone", covered, () => cover(covered), () => dana("select public.end_cover(id) from public.covers where substitute_id = $1 and ended_at is null", [KIM])],
      // This cover runs on, but a walled matter is its team's alone.
      ["covering for someone, until it was walled", stood, () => cover(stood), () => wallOff(stood)],
      ["given a share", shared, () => dana("select public.share_matter($1, $2)", [shared, KIM]), () => dana("select public.revoke_access_grant(id) from public.access_grants where grantee_id = $1 and revoked_at is null", [KIM])],
      ["as everyone was, until it was walled", matter, async () => {}, () => wallOff(matter)],
    ];
    const kims = async (m: string) => (await view(DANA, m))!.checks.filter((c) => ["dates", "billing"].includes(c.kind)).map((c) => [c.open, c.hidden, c.items.map((i) => [i.id, i.label])]);
    const theirs = [[1, 1, []], [1, 1, []]];
    const nobodys = [[1, 0, [[null, THEIR_EVENT]]], [1, 0, [[null, THEIR_TIMER]]]];
    for (const [how, m, letIn, shutOut] of ways) {
      await letIn();
      await meeting(KIM, "A word with the other side", "private", m);
      await runTimer(KIM, m);
      // While Kim can open it, both are Kim's to settle.
      expect([how, await kims(m)]).toEqual([how, theirs]);
      expect(await except("dates", "Fine", DANA, m)).toEqual({ saved: false, reason: "changed" });
      await shutOut();
      expect([how, await kims(m)]).toEqual([how, nobodys]);
      expect(JSON.stringify(await view(DANA, m))).not.toContain("other side");
    }
    // Back on the team, they're Kim's again. Off it, a lawyer lets both stand.
    await runTimer(KIM, walled);
    await onTeam(KIM, walled);
    expect(await kims(walled)).toEqual(theirs);
    await offTeam(KIM, walled);
    expect(await except("dates", "Kim is off the matter", DANA, walled)).toEqual({ saved: true });
    expect(await except("billing", "Kim is off the matter", DANA, walled)).toEqual({ saved: true });
    await byHand(walled);
    expect(await close(DANA, walled)).toEqual({ closed: true });
  });

  it("names a private event to its guests alone, whoever it's left by", async () => {
    await onTeam(KIM, matter);
    const word = await meeting(KIM, "A word with the other side");
    await db.query("insert into public.event_guests (event_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [word, firm, SAM, KIM]);
    await db.query("update public.matters set access = 'team' where id = $1", [matter]);
    await onTeam(SAM, matter);
    await offTeam(KIM, matter);
    // Sam was asked to it. Dana, who can't open it, reads only that it's there, and that nobody will settle it.
    expect((await check("dates", SAM)).items).toMatchObject([{ id: word, label: "A word with the other side" }]);
    expect((await check("dates")).items).toMatchObject([{ id: null, label: THEIR_EVENT }]);
    expect(await except("dates", "It went ahead", SAM)).toEqual({ saved: true });
    await byHand();
    expect(await close(SAM)).toEqual({ closed: true });
    expect((await view(DANA))!.history[0]!.outcome!.find((o) => o.kind === "dates")).toMatchObject({ state: "excepted", open: 1, left: [] });
  });

  it("lets a lawyer settle a task or a promise about a contact nobody left at the firm can open", async () => {
    await join(LEE);
    const contact = (first: string) => id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, $2, 'Quill', $3, $4) returning id", [firm, first, client, LEE]);
    const [pat, ray] = [await contact("Pat"), await contact("Ray")];
    for (const [who, name] of [[pat, "Pat"], [ray, "Ray"]]) {
      await as(LEE, (tx) => tx.query("insert into public.tasks (workspace_id, title, person_id, matter_id, due_at) values ($1, $2, $3, $4, now())", [firm, `Ask ${name} about the sale`, who, matter]));
      await as(LEE, (tx) => tx.query("insert into public.client_promises (workspace_id, client_id, matter_id, words, audience_id, due_on) values ($1, $2, $3, $4, $5, current_date)", [firm, client, matter, `${name} gets the drafts`, who]));
    }
    // Pat moves to a client that only Lee can open. Ray is at none now, and a party to its walled matter.
    const wall = await walledClient(LEE);
    await db.query("update public.people set client_id = case when id = $1 then $2::uuid end where id = any ($3::uuid[])", [pat, wall, [pat, ray]]);
    await db.query("insert into public.matter_parties (workspace_id, matter_id, person_id, role, created_by) select $1, id, $2, 'witness', $3 from public.matters where client_id = $4", [firm, ray, LEE, wall]);
    // While Lee is here, they're Lee's to settle.
    for (const kind of ["tasks", "waiting"]) expect(await check(kind)).toMatchObject({ open: 2, hidden: 2, items: [] });
    expect((await check("tasks", LEE)).items).toHaveLength(2);
    await call(DANA, "public.remove_firm_member($1, $2)", [firm, LEE]);
    const labels = { tasks: "A task nobody left at the firm can open", waiting: "A promise nobody left at the firm can open" };
    for (const who of [DANA, SAM, PRIYA])
      for (const kind of ["tasks", "waiting"] as const) {
        const nobodys = { id: null, label: labels[kind], state: null, at: null, day: null };
        expect(await check(kind, who)).toMatchObject({ state: "open", open: 2, hidden: 0, items: [nobodys, nobodys] });
      }
    expect(JSON.stringify(await view(DANA))).not.toMatch(/Pat|Ray|Quill|Walled/);
    expect(await except("tasks", "Lee's old steps")).toEqual({ saved: true });
    expect(await except("waiting", "Lee's old steps")).toEqual({ saved: true });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    const kept = (await view(PRIYA))!.history[0]!.outcome!;
    expect(["tasks", "waiting"].map((kind) => kept.find((o) => o.kind === kind)!.left)).toEqual([[labels.tasks, labels.tasks], [labels.waiting, labels.waiting]]);
    expect(JSON.stringify([kept, await log()])).not.toMatch(/Pat|Ray|Quill|Walled/);
  });

  it("counts whoever can open both the matter and the contact as somebody left, however they can", async () => {
    // Kim alone can open the contact. The matter is its team's, and Kim isn't on it.
    const team = await openMatter(`Team ${n}`, "team");
    const pat = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Pat', 'Quill', $2, $3) returning id", [firm, await walledClient(KIM), KIM]);
    await db.query("insert into public.tasks (workspace_id, title, person_id, matter_id, assignee_id, created_by) values ($1, 'Ask Pat', $2, $3, $4, $4)", [firm, pat, team, KIM]);
    const nobodys = { open: 1, hidden: 0, items: [{ id: null, label: "A task nobody left at the firm can open" }] };
    const somebodys = { open: 1, hidden: 1, items: [] };
    expect(await check("tasks", DANA, team)).toMatchObject(nobodys);
    await onTeam(KIM, team);
    expect(await check("tasks", DANA, team)).toMatchObject(somebodys);
    await offTeam(KIM, team);
    await as(DANA, (tx) => tx.query("select public.grant_cover($1, $2, $3::uuid[], now() + interval '5 days')", [DANA, KIM, [team]]));
    expect(await check("tasks", DANA, team)).toMatchObject(somebodys);
    await as(DANA, (tx) => tx.query("select public.end_cover(id) from public.covers where substitute_id = $1 and ended_at is null", [KIM]));
    expect(await check("tasks", DANA, team)).toMatchObject(nobodys);
    await as(DANA, (tx) => tx.query("select public.share_matter($1, $2)", [team, KIM]));
    expect(await check("tasks", DANA, team)).toMatchObject(somebodys);
    // What isn't walled is open to the owner at least, so it's always somebody's.
    await db.query("update public.matters set access = 'team' where client_id = (select client_id from public.people where id = $1)", [pat]);
    await as(DANA, (tx) => tx.query("select public.revoke_access_grant(id) from public.access_grants where grantee_id = $1 and revoked_at is null", [KIM]));
    await onTeam(SAM, team);
    expect(await check("tasks", SAM, team)).toMatchObject(somebodys);
    expect((await check("tasks", DANA, team)).items).toMatchObject([{ label: "Ask Pat" }]);
  });

  it("lists the client's credit left on the matter until it is used or refunded", async () => {
    // Paid by check, and $400.00 of it kept as the client's credit, as credit_note_issue leaves it.
    await db.query("insert into public.billing_settings (workspace_id) values ($1) on conflict do nothing", [firm]);
    const lead = async <T,>(sql: string, params: unknown[]) => as(DANA, (tx) => one<T>(sql, params, tx));
    const draft = await lead<{ id: string; version: number }>("select id::text, version from public.invoice_create_draft($1)", [matter]);
    const saved = await lead<{ version: number }>("select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      draft.id, draft.version, JSON.stringify({ terms: "net_30", recipients: [] }), JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: 100000, description: "Agreed fee" }]),
    ]);
    const issued = await lead<{ number: string }>("select number from public.invoice_finalize($1, gen_random_uuid(), $2)", [draft.id, saved.version]);
    const paid = await lead<{ id: string }>("select id::text from public.payment_record($1, gen_random_uuid(), $2::jsonb)", [draft.id, JSON.stringify({ method: "check", amount_cents: 100000, destination: "operating" })]);
    expect(await check("billing")).toMatchObject({ state: "clear", open: 0 });
    await lead("select public.credit_note_issue($1, gen_random_uuid(), $2::jsonb)", [
      draft.id, JSON.stringify({ reason: "billing_error", lines: [{ description: "Too much", amount_cents: 40000 }], keeps: [{ payment_id: paid.id, amount_cents: 40000 }] }),
    ]);
    const credit = await one<{ id: string }>("select id::text from public.client_credits where invoice_id = $1", [draft.id]);
    expect(await check("billing")).toMatchObject({
      state: "open", open: 1, hidden: 0,
      groups: [{ state: "client_credit", n: 1, cents: 40000, covered: false }],
      items: [{ id: credit.id, label: `Credit from ${issued.number}`, state: "client_credit", cents: 40000 }],
    });
    // Whoever doesn't see the firm's money learns that something is there, and not what or how much.
    const seen = await check("billing", PRIYA);
    expect(seen).toMatchObject({ state: "open", open: null, hidden: null, items: [], groups: [] });
    expect(JSON.stringify(await view(PRIYA))).not.toMatch(/client_credit|40000/);
    // A reason covers it as it stood: with some of it refunded, the check is open again. With none left, it is clear.
    expect(await except("billing", "They have a new matter coming")).toEqual({ saved: true });
    expect(await check("billing")).toMatchObject({ state: "excepted" });
    const refund = (cents: number) => lead("select public.client_credit_refund($1, gen_random_uuid(), $2::jsonb)", [credit.id, JSON.stringify({ amount_cents: cents, reason: "They asked for it" })]);
    await refund(10000);
    expect(await check("billing")).toMatchObject({ state: "open", new: 1, groups: [{ cents: 30000 }] });
    await refund(30000);
    expect(await check("billing")).toMatchObject({ state: "clear", open: 0, items: [] });
  });

  it("tells a paralegal nothing about money but that it isn't settled", async () => {
    await db.query("insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, rate_cents, created_by) values ($1, $2, $3, $4, current_date, 60, 30000, $4)", [firm, matter, client, SAM]);
    expect(await except("billing", "Written off by agreement")).toEqual({ saved: true });
    const seen = await check("billing", PRIYA);
    expect(seen).toMatchObject({ state: "excepted", open: null, new: null, hidden: null, items: [], groups: [] });
    // Not how much was left open either, there or on the log.
    expect(seen.answers).toEqual([{ answer: "exception", note: null, by: "dana", at: expect.any(String) }]);
    expect(await log()).toEqual(["left billing open"]);
    expect((await as(PRIYA, (tx) => tx.query("select 1 from public.matter_closing_answers a join public.matter_closings c on c.id = a.closing_id where c.matter_id = $1", [matter]))).rows).toHaveLength(0);
    expect((await view(PRIYA))!.mayClose).toBe(false);
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect(JSON.stringify(await view(PRIYA))).not.toMatch(/Written off|30000/);
  });
});

describe("answers", () => {
  it("an exception covers what was seen: a task added since is open", async () => {
    await task();
    const seen = (await check("tasks")).seen;
    await task(matter, "Return the binder");
    expect(await answer(DANA, "tasks", "exception", "The client does these", seen)).toEqual({ saved: false, reason: "changed" });
    expect(await except("tasks", "The client does these")).toEqual({ saved: true });
    expect(await check("tasks")).toMatchObject({ state: "excepted", open: 2, new: 0, answers: [{ note: "The client does these" }] });
    await task(matter, "One more");
    expect(await check("tasks")).toMatchObject({ state: "open", open: 3, new: 1 });
    expect((await check("tasks")).items[0]).toMatchObject({ label: "One more", covered: false });
  });

  it("covers something as it read then: with other words, another day or other terms it's open again", async () => {
    const t = await task(matter, "Destroy the file");
    const wait = await as(DANA, (tx) => id("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, 'A thank-you note', 'Acme', '2027-01-04') returning id", [firm, matter], tx));
    const promise = await as(DANA, (tx) => id("insert into public.client_promises (workspace_id, client_id, matter_id, words, due_on) values ($1, $2, $3, 'A copy of the order', '2027-01-04') returning id", [firm, client, matter], tx));
    const agreement = await id("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Fee amendment', $4, $4, $4) returning id", [firm, client, matter, DANA]);
    const e = await meeting(DANA, "Exit call", "default");
    for (const kind of ["tasks", "waiting", "agreements", "dates"]) expect(await except(kind)).toEqual({ saved: true });
    const state = async (kind: string) => (await check(kind)).state;
    for (const [kind, change, row] of [
      ["tasks", "update public.tasks set title = 'File the notice of appeal' where id = $1", t],
      ["tasks", "update public.tasks set due_at = now() + interval '3 days' where id = $1", t],
      ["waiting", "update public.waiting_items set expected_result = 'The signed settlement' where id = $1", wait],
      ["waiting", "update public.waiting_items set review_on = '2027-01-05' where id = $1", wait],
      ["waiting", "update public.client_promises set words = 'We will file your appeal' where id = $1", promise],
      ["waiting", "update public.client_promises set due_on = '2027-01-05' where id = $1", promise],
      ["agreements", "update public.agreements set title = 'New engagement' where id = $1", agreement],
      ["dates", "update public.events set title = 'Argument on appeal' where id = $1", e],
    ] as const) {
      expect([change, await state(kind)]).toEqual([change, "excepted"]);
      await db.query(change, [row]);
      expect([change, await state(kind)]).toEqual([change, "open"]);
      expect(await except(kind)).toEqual({ saved: true });
    }
    // Nothing in what's kept says which it was, or when.
    const kept = await db.query<{ covers: string[] }>("select a.covers from public.matter_closing_answers a join public.matter_closings c on c.id = a.closing_id where c.matter_id = $1", [matter]);
    expect(kept.rows.flatMap((r) => r.covers).every((k) => /^[0-9a-f]{32}$/.test(k))).toBe(true);
  });

  it("still covers something that only came nearer: opened by its signer, or partly here", async () => {
    const agreement = await id("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, status, sent_at) values ($1, $2, $3, 'Fee amendment', $4, $4, $4, 'sent', now()) returning id", [firm, client, matter, DANA]);
    await except("agreements");
    await db.query("update public.agreements set status = 'viewed' where id = $1", [agreement]);
    expect((await check("agreements")).state).toBe("excepted");
  });

  it("a moved date is open again, and so is an answer taken back", async () => {
    const e = await id("insert into public.events (workspace_id, kind, title, matter_id, client_id, organizer_id, created_by, time_zone, starts_at, ends_at) values ($1, 'hearing', 'Motion hearing', $2, $3, $4, $4, 'America/New_York', now() + interval '9 days', now() + interval '9 days 1 hour') returning id", [firm, matter, client, DANA]);
    await except("dates");
    expect((await check("dates")).state).toBe("excepted");
    await db.query("update public.events set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = $1", [e]);
    expect((await check("dates")).state).toBe("open");
    await except("dates");
    expect(await answer(DANA, "dates", "taken_back")).toEqual({ saved: true });
    expect(await check("dates")).toMatchObject({ state: "open", answers: [] });
  });

  it("wants a lawyer and a reason; whoever has a check may say it's done", async () => {
    await task();
    expect(await except("tasks", "Not mine to say", PRIYA)).toEqual({ saved: false, reason: "not_yours" });
    expect(await except("tasks", "  ")).toEqual({ saved: false, reason: "say_why" });
    expect(await answer(DANA, "originals", "not_needed")).toEqual({ saved: false, reason: "say_why" });
    expect(await answer(PRIYA, "closing_letter", "done")).toEqual({ saved: false, reason: "not_yours" });
    expect(await call(DANA, "public.give_closing_check($1, 'closing_letter', $2)", [matter, PRIYA])).toEqual({ saved: true });
    expect((await check("closing_letter")).owner).toEqual({ id: PRIYA, name: "priya" });
    expect(await answer(PRIYA, "closing_letter", "not_needed", "They asked for none")).toEqual({ saved: false, reason: "not_yours" });
    expect(await answer(PRIYA, "closing_letter", "done")).toEqual({ saved: true });
    expect((await check("closing_letter")).state).toBe("done");
    expect((await refused(answer(DANA, "tasks", "done"))).code).toBe("23514");
    expect((await refused(answer(DANA, "originals", "exception", "x", "y"))).code).toBe("23514");
  });

  it("leaves what only a person knows to the lead, until a lawyer gives it to someone", async () => {
    await db.query("insert into public.matter_team (matter_id, user_id, added_by) values ($1, $2, $3) on conflict do nothing", [matter, PRIYA, DANA]);
    await db.query("update public.matters set lead_id = $2 where id = $1", [matter, PRIYA]);
    expect((await check("closing_letter")).owner?.id).toBe(PRIYA);
    expect(await answer(PRIYA, "closing_letter", "done")).toEqual({ saved: true });
    expect(await answer(PRIYA, "originals", "not_needed", "None came")).toEqual({ saved: false, reason: "not_yours" });
    expect(await call(DANA, "public.give_closing_check($1, 'originals', $2)", [matter, SAM])).toEqual({ saved: true });
    expect(await answer(PRIYA, "originals", "done")).toEqual({ saved: false, reason: "not_yours" });
    // A matter nobody leads: the check is nobody's, so it isn't everybody's.
    await db.query("update public.matters set lead_id = null where id = $1", [other]);
    expect((await check("originals", PRIYA, other)).owner).toBeNull();
    expect(await answer(PRIYA, "originals", "done", null, null, other)).toEqual({ saved: false, reason: "not_yours" });
  });

  it("says on the log what was answered, and of money only whether any is held", async () => {
    await answer(DANA, "held_money", "not_needed", "A refund of $400 goes out on Monday");
    await answer(DANA, "held_money", "taken_back");
    await answer(DANA, "held_money", "done");
    await answer(DANA, "originals", "not_needed", "They only sent copies");
    await answer(DANA, "closing_letter", "done");
    expect(await log()).toEqual(["money is held", "took back what was said about held money", "no money is held", "originals not needed: They only sent copies", "closing letter done"]);
  });

  it("isn't for someone standing in", async () => {
    const team = await openMatter(`Team ${n}`, "team");
    expect(await view(KIM, team)).toBeNull();
    await as(DANA, (tx) => tx.query("select public.grant_cover($1, $2, $3::uuid[], now() + interval '5 days')", [DANA, KIM, [team]]));
    // Kim opens it while standing in for Dana, and is a lawyer; it's still not Kim's to close.
    expect(await view(KIM, team)).toMatchObject({ status: "open", mayClose: false, people: [] });
    expect(await answer(KIM, "originals", "done", null, null, team)).toEqual({ saved: false, reason: "not_yours" });
    expect(await close(KIM, team)).toEqual({ closed: false, reason: "not_yours" });
    // The cover is itself something open; it isn't once it's ended.
    expect(await check("cover", DANA, team)).toMatchObject({ state: "open", open: 1, items: [{ label: "kim for dana" }] });
    await as(DANA, (tx) => tx.query("select public.end_cover(id) from public.covers where substitute_id = $1 and ended_at is null", [KIM]));
    expect((await check("cover", DANA, team)).state).toBe("clear");
  });
});

describe("closing", () => {
  it("closes one of the client's matters and leaves the rest", async () => {
    const t = await task(other, "On the other matter");
    await byHand();
    const before = await one("select to_jsonb(m) as m, (select to_jsonb(c) from public.clients c where c.id = m.client_id) as c from public.matters m where m.id = $1", [other]);
    expect(await close(DANA)).toEqual({ closed: true });
    expect(await status()).toMatchObject({ status: "closed", stage: "Closed", work: null });
    expect((await status()).closed_on).not.toBeNull();
    // Its channel in Messages goes with it, and the other matter's stays.
    expect([await archived(), await archived(other)]).toEqual([true, false]);
    expect(await one("select to_jsonb(m) as m, (select to_jsonb(c) from public.clients c where c.id = m.client_id) as c from public.matters m where m.id = $1", [other])).toEqual(before);
    expect(await one("select completed_at, deleted_at from public.tasks where id = $1", [t])).toEqual({ completed_at: null, deleted_at: null });
  });

  it("is stopped by a task added after the page was read", async () => {
    await byHand();
    expect((await view(DANA))!.checks.every((c) => c.state !== "open")).toBe(true);
    await task();
    expect(await close(DANA)).toEqual({ closed: false, reason: "unsettled", left: ["tasks"] });
    expect((await status()).status).toBe("open");
  });

  it("holds a planned meeting and an update to the client while it reads them", async () => {
    const meets = await as(DANA, (tx) => id("insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone) values ($1, 'Old call', $2, now() - interval '2 days', now() - interval '1 day', 'America/New_York') returning id", [firm, matter], tx));
    const update = await as(DANA, (tx) => id("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, 'email', 'Not finished', 'draft') returning id", [firm, client, matter], tx));
    await byHand();
    // Neither is open, but either could be a moment later. A row that's held carries the transaction holding it.
    const held = await as(DANA, async (tx) => {
      await tx.query("select public.close_matter($1)", [matter]);
      return one("select (select xmax::text::bigint from public.meeting_sessions where id = $1) >= me.id as meeting, (select xmax::text::bigint from public.client_updates where id = $2) >= me.id as update from (select pg_current_xact_id()::text::bigint as id) me", [meets, update], tx);
    });
    expect(held).toEqual({ meeting: true, update: true });
  });

  it("a second press changes nothing", async () => {
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect(await close(DANA)).toEqual({ closed: true, already: true });
    expect(await one("select count(*)::int as n from public.matter_closings where matter_id = $1", [matter])).toEqual({ n: 1 });
    expect(await one("select count(*)::int as n from public.property_changes where record_id = $1 and property = 'status'", [matter])).toEqual({ n: 1 });
    expect(await one("select count(*)::int as n from public.audit_events where matter_id = $1 and action = 'matter.closed'", [matter])).toEqual({ n: 1 });
  });

  it("keeps what was let stand, and cancels none of it", async () => {
    await task(matter, "Destroy the file in 2033");
    const e = await id("insert into public.events (workspace_id, kind, title, matter_id, client_id, organizer_id, created_by, time_zone, starts_at, ends_at) values ($1, 'meeting', 'Exit call', $2, $3, $4, $4, 'America/New_York', now() + interval '2 days', now() + interval '2 days 1 hour') returning id", [firm, matter, client, DANA]);
    await except("tasks", "A reminder for later");
    await except("dates", "They want to talk it over");
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    const [last] = (await view(PRIYA))!.history;
    expect(last).toMatchObject({ version: 1, state: "closed", closedBy: expect.any(String) });
    expect(last!.outcome!.find((o) => o.kind === "tasks")).toMatchObject({ state: "excepted", open: 1, left: ["Destroy the file in 2033"], answers: [{ note: "A reminder for later" }] });
    expect(await one("select count(*)::int as n from public.tasks where matter_id = $1 and completed_at is null and deleted_at is null", [matter])).toEqual({ n: 1 });
    expect(await one("select deleted_at from public.events where id = $1", [e])).toEqual({ deleted_at: null });
  });

  it("has no other way in", async () => {
    const ends = async (kind: string) => id("select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.kind = $2::public.stage_kind order by s.position limit 1", [firm, kind]);
    const move = async (to: string) =>
      call<{ moved: boolean; reason?: string }>(DANA, "public.move_matter($1, $2, (select intake_stage_id from public.matters where id = $1))", [matter, await ends(to)]);
    expect(await move("closed")).toEqual({ moved: false, reason: "closing" });
    expect(await refused(as(DANA, (tx) => tx.query("update public.matters set status = 'closed' where id = $1", [matter])))).toMatchObject({ code: "23514", hint: "matter_closing" });
    // Nor through intake and out the other side.
    expect(await move("active")).toEqual({ moved: true });
    expect(await move("closed")).toEqual({ moved: false, reason: "closing" });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect(await move("open")).toEqual({ moved: false, reason: "reopening" });
    expect(await refused(as(DANA, (tx) => tx.query("update public.matters set status = 'open' where id = $1", [matter])))).toMatchObject({ code: "23514", hint: "matter_reopening" });
    // A lead is still declined by its stage, and never says it was open.
    const lead = await id("insert into public.matters (workspace_id, client_id, name, lead_id, created_by) values ($1, $2, 'Lead', $3, $3) returning id", [firm, client, DANA]);
    expect(await call(DANA, "public.move_matter($1, $2, (select intake_stage_id from public.matters where id = $1))", [lead, await ends("closed")])).toEqual({ moved: true });
    expect(await reopen(DANA, "Changed their mind", lead)).toEqual({ reopened: false, reason: "never_open" });
    expect(await view(DANA, lead)).toMatchObject({ status: "closed", wasOpen: false });
    expect((await view(DANA))!.wasOpen).toBe(true);
  });

  it("nor by saying it was never open", async () => {
    const day = (who: string, m: string, to: string | null) => as(who, (tx) => tx.query("update public.matters set opened_on = $2 where id = $1", [m, to]));
    const intake = async (kind: string) => id("select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.kind = $2::public.stage_kind order by s.position limit 1", [firm, kind]);
    const move = async (m: string, to: string) =>
      call<{ moved: boolean; reason?: string }>(DANA, "public.move_matter($1, $2, (select intake_stage_id from public.matters where id = $1))", [m, await intake(to)]);
    const refusal = { code: "42501", message: "The day a matter opened can't be changed." };
    // Open, back in intake, and closed: the day stays, whoever asks and whatever else they write with it.
    expect(await refused(day(DANA, matter, "2020-01-02"))).toMatchObject(refusal);
    expect(await move(matter, "active")).toEqual({ moved: true });
    expect(await refused(day(PRIYA, matter, null))).toMatchObject(refusal);
    const closed = await intake("closed");
    expect(await refused(as(DANA, (tx) => tx.query("update public.matters set opened_on = null, intake_stage_id = $2 where id = $1", [matter, closed])))).toMatchObject(refusal);
    expect(await move(matter, "closed")).toEqual({ moved: false, reason: "closing" });
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect(await refused(day(DANA, matter, null))).toMatchObject(refusal);
    expect(await move(matter, "open")).toEqual({ moved: false, reason: "reopening" });

    // One that never opened can't be made to look as if it had, and gets its day when it opens.
    const lead = await id("insert into public.matters (workspace_id, client_id, name, lead_id, created_by, access, practice_area, fee_terms, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, 'Lead', $3, $3, 'open', 'Litigation', 'hourly', 'cleared', now(), 'signed') returning id", [firm, client, DANA]);
    await day(DANA, lead, "2020-01-02");
    const opened = () => one<{ opened_on: string | null }>("select opened_on::text from public.matters where id = $1", [lead]);
    expect(await opened()).toEqual({ opened_on: null });
    expect(await move(lead, "closed")).toEqual({ moved: true });
    expect(await refused(day(DANA, lead, "2020-01-02"))).toMatchObject(refusal);
    expect(await move(lead, "open")).toEqual({ moved: true });
    expect((await opened()).opened_on).toMatch(/^202[6-9]-/);
    // The server may put a day right.
    await db.query("update public.matters set opened_on = '2020-01-02' where id = $1", [lead]);
    expect(await opened()).toEqual({ opened_on: "2020-01-02" });
  });
});

describe("a stage that's removed", () => {
  // A firm of its own: nobody else's matters are in its stages. Dana owns it, and Kim works there.
  const firmWithMatters = async () => {
    const theirs = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Weir Test LLP', $1) returning id", [DANA]);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [theirs, KIM]);
    const c = await id("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Mill Lane', 'organization', $2) returning id", [theirs, DANA]);
    const pipeline = await one<{ id: string; at: string }>("select id, to_jsonb(updated_at) #>> '{}' as at from public.pipelines where workspace_id = $1 and kind = 'intake'", [theirs]);
    const stages = (await db.query<{ id: string; name: string; kind: string }>("select id, name, kind::text, required, stalled_after_days from public.pipeline_stages where pipeline_id = $1 order by position", [pipeline.id])).rows;
    const at = (name: string) => stages.find((s) => s.name === name)!.id;
    return {
      theirs,
      consultation: at("Consultation"),
      /** A matter in Consultation: new to the firm, or open once and back there. */
      consulting: async (name: string, lead: string, access: string, was: "intake" | "open") => {
        const m = await id("insert into public.matters (workspace_id, client_id, name, lead_id, created_by, access, conflicts_status, conflicts_checked_at, engagement_status, status) values ($1, $2, $3, $4, $4, $5::public.matter_access, 'cleared', now(), 'signed', $6::public.matter_status) returning id", [theirs, c, name, lead, access, was]);
        await db.query("update public.matters set intake_stage_id = $2 where id = $1", [m, at("Consultation")]);
        return m;
      },
      /** Dana saves the stages without Consultation, whose matters go to another. */
      save: (to: string) =>
        call(DANA, "public.save_pipeline($1, $2, $3::jsonb, $4::jsonb)", [
          pipeline.id,
          pipeline.at,
          JSON.stringify(stages.filter((s) => s.name !== "Consultation")),
          JSON.stringify({ [at("Consultation")]: at(to) }),
        ]),
      now: async (matters: string[]) => {
        const all = [];
        for (const m of matters) all.push(await status(m).then((s) => `${s.stage}, ${s.status}`));
        return all;
      },
    };
  };

  it("sends Closed only what never opened, and counts only what the admin can open", async () => {
    const { theirs, consultation, consulting, save, now } = await firmWithMatters();
    const lead = await consulting("An old lead", DANA, "open", "intake");
    const back = await consulting("Back in intake", DANA, "open", "open");
    const walled = await consulting("Kim's own", KIM, "walled", "open");
    const all = [lead, back, walled];
    expect(await call(DANA, "(select jsonb_agg(m.name order by m.name) from public.matters m where m.workspace_id = $1)", [theirs])).toEqual(["An old lead", "Back in intake"]);
    expect(await save("Closed")).toEqual({ saved: false, reason: "was_open", id: consultation, stage: "Consultation", matters: 1 });
    expect(await now(all)).toEqual(["Consultation, intake", "Consultation, intake", "Consultation, intake"]);
    // Deleted, that one isn't counted either: it goes to the first stage without a word, as Kim's does.
    await db.query("update public.matters set deleted_at = now() where id = $1", [back]);
    expect(await save("Closed")).toEqual({ saved: true });
    expect(await now(all)).toEqual(["Closed, closed", "New lead, intake", "New lead, intake"]);
  });

  it("sends Open none that's on hold for a conflicts review", async () => {
    const { consultation, consulting, save, now } = await firmWithMatters();
    const ready = await consulting("Ready", DANA, "open", "intake");
    const held = await consulting("On hold", DANA, "open", "intake");
    const walled = await consulting("Kim's own", KIM, "walled", "intake");
    const all = [ready, held, walled];
    await db.query("update public.matters set conflicts_on_hold = true where id = any ($1)", [[held, walled]]);
    // Open asks for more than this firm's matters have: only the hold is asked about here.
    await db.query("update public.matters set practice_area = 'Litigation', fee_terms = 'hourly' where id = any ($1)", [all]);
    expect(await save("Open")).toEqual({ saved: false, reason: "not_ready", id: consultation, stage: "Consultation", matters: 1 });
    await db.query("update public.matters set conflicts_on_hold = false where id = $1", [held]);
    expect(await save("Open")).toEqual({ saved: true });
    expect(await now(all)).toEqual(["Open, open", "Open, open", "New lead, intake"]);
  });
});

describe("reopening", () => {
  it("takes a reason, goes back to its work stage and starts a new version", async () => {
    const stage = await one<{ id: string; name: string }>("select s.id, s.name from public.matters m join public.pipeline_stages s on s.pipeline_id = (select w.pipeline_id from public.pipeline_stages w where w.id = m.work_stage_id) where m.id = $1 order by s.position offset 1 limit 1", [matter]);
    await as(DANA, (tx) => tx.query("update public.matters set work_stage_id = $2 where id = $1", [matter, stage.id]));
    await byHand();
    await close(DANA);
    expect(await reopen(DANA, " ")).toEqual({ reopened: false, reason: "say_why" });
    expect(await reopen(PRIYA, "The appeal")).toEqual({ reopened: false, reason: "not_yours" });
    expect(await reopen(SAM, "The appeal")).toEqual({ reopened: true });
    expect(await reopen(SAM, "The appeal")).toEqual({ reopened: true, already: true });
    expect(await status()).toEqual({ status: "open", closed_on: null, stage: "Open", work: stage.name });
    expect(await archived()).toBe(false);
    const v = (await view(DANA))!;
    expect(v.history).toMatchObject([{ version: 1, state: "reopened", reopenReason: "The appeal" }]);
    // The next one asks again.
    expect(v.checks.filter((c) => c.byHand).map((c) => c.state)).toEqual(["open", "open", "open"]);
    await byHand();
    expect(await close(DANA)).toEqual({ closed: true });
    expect((await view(DANA))!.history.map((h) => [h.version, h.state])).toEqual([[2, "closed"], [1, "reopened"]]);
  });

  it("asks for what Open asks for, and changes nothing until it's there", async () => {
    await byHand();
    await close(DANA);
    await db.query("update public.matters set fee_terms = null where id = $1", [matter]);
    expect(await reopen(DANA, "The appeal")).toEqual({ reopened: false, reason: "required", missing: ["fee_terms"] });
    expect((await view(DANA))!).toMatchObject({ status: "closed", history: [{ version: 1, state: "closed" }] });
    await db.query("update public.matters set conflicts_status = 'not_started' where id = $1", [matter]);
    expect(await reopen(DANA, "The appeal")).toMatchObject({ reopened: false, reason: "not_ready" });
  });

  it("works for a matter closed before there was a checklist", async () => {
    await db.query("update public.matters set status = 'closed' where id = $1", [matter]);
    expect((await view(DANA))!.history).toEqual([]);
    expect(await reopen(DANA, "More to do")).toEqual({ reopened: true });
    expect((await view(DANA))!.history).toMatchObject([{ version: 1, state: "reopened", closedBy: null, outcome: null }]);
  });
});

describe("the wall", () => {
  it("shows nothing of a walled matter to someone outside it", async () => {
    const walled = await openMatter(`Walled ${n}`, "walled");
    expect(await view(SAM, walled)).toBeNull();
    expect(await close(SAM, walled)).toEqual({ closed: false, reason: "missing" });
    expect(await answer(SAM, "originals", "done", null, null, walled)).toEqual({ saved: false, reason: "missing" });
    expect(await reopen(SAM, "x", walled)).toEqual({ reopened: false, reason: "missing" });
    await byHand(walled);
    expect(await close(DANA, walled)).toEqual({ closed: true });
    for (const t of ["matter_closings", "matter_closing_answers", "matter_closing_owners"])
      expect((await as(SAM, (tx) => tx.query(`select 1 from public.${t} where workspace_id = $1 and ${t === "matter_closings" ? "matter_id = $2" : "closing_id in (select id from public.matter_closings where matter_id = $2)"}`, [firm, walled]))).rows).toHaveLength(0);
  });

  it("lets nobody write a closing by hand", async () => {
    for (const t of ["matter_closings", "matter_closing_answers", "matter_closing_owners"])
      expect((await refused(as(DANA, (tx) => tx.query(`delete from public.${t}`)))).code).toBe("42501");
    expect((await refused(as(DANA, (tx) => tx.query("insert into public.matter_closings (workspace_id, matter_id, version, state, closed_at) values ($1, $2, 9, 'closed', now())", [firm, matter])))).code).toBe("42501");
  });

  it("gives a member who calls its inner functions only what they may read, and nothing to write", async () => {
    const walled = await openMatter(`Inner ${n}`, "walled");
    await task(walled, "Privileged step");
    await db.query("insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, rate_cents, created_by) values ($1, $2, $3, $4, current_date, 60, 30000, $4)", [firm, matter, client, SAM]);
    await answer(DANA, "held_money", "not_needed", "Nothing was ever held", null, walled);
    const items = (who: string, m: string) => as(who, (tx) => tx.query<{ kind: string }>("select kind, label, cents from private.closing_items($1)", [m])).then((r) => r.rows);
    expect((await items(DANA, walled)).map((i) => i.kind)).toEqual(["tasks"]);
    expect(await items(SAM, walled)).toEqual([]);
    // Priya opens this one, and doesn't see billing. What only Kim may open isn't there, nor that it's Kim's.
    const pat = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Pat', 'Quill', $2, $3) returning id", [firm, client, KIM]);
    await db.query("insert into public.tasks (workspace_id, title, person_id, matter_id, assignee_id, created_by) values ($1, 'Ask Pat', $2, $3, $4, $4)", [firm, pat, matter, KIM]);
    await db.query("insert into public.client_promises (workspace_id, client_id, matter_id, words, audience_id, due_on, owner_id, created_by) values ($1, $2, $3, 'Pat gets the drafts', $4, current_date, $5, $5)", [firm, client, matter, pat, KIM]);
    await db.query("update public.people set client_id = $2 where id = $1", [pat, await walledClient(KIM)]);
    await meeting(KIM, "A word with the other side");
    await runTimer(KIM);
    expect(await items(PRIYA, matter)).toEqual([]);
    expect((await items(KIM, matter)).map((i) => i.kind).toSorted()).toEqual(["billing", "billing", "dates", "tasks", "waiting"]);
    expect((await refused(as(PRIYA, (tx) => tx.query("select private.nobody_opens($1, $2, $3)", [firm, matter, pat])))).code).toBe("42501");
    expect((await as(SAM, (tx) => tx.query("select 1 from private.closing_answers($1)", [walled]))).rows).toEqual([]);
    expect((await refused(as(DANA, (tx) => tx.query("select private.closing_under_way($1, $2)", [matter, firm])))).code).toBe("42501");
  });
});
