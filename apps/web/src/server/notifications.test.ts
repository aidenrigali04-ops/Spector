import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Notice, NoticeKey } from "./notifications";

/**
 * Notifications as the rail reads and marks them: against a local Postgres on disk with the seeded firm
 * (Marrow & Lisle LLP). Sam mentions and assigns; Dana and Priya read. Priya is walled off Ridgeway.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let me: string = dana;
/** A session that has run out: the viewer sends the person to sign in, as requireMember does. */
let signedOut = false;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", async () => {
  const { redirect } = await import("next/navigation");
  return {
    administers: (role: string) => role === "owner" || role === "admin",
    getViewer: async () => {
      if (signedOut) redirect("/sign-in");
      return { id: me, role: me === dana ? "owner" : "attorney", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } };
    },
  };
});

const { cursorOf, inbox, keyOfCursor, NoticeKeySchema, notificationPreferences, unreadCount } = await import("./notifications");
const actions = await import("@/app/(paper)/(app)/notification-actions");
const preferences = await import("@/app/(paper)/(app)/settings/notifications/actions");
const { GET } = await import("@/app/api/notifications/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
let dir: string;

const route = (query: string, headers: Record<string, string> = {}) => GET(new Request(`http://localhost/api/notifications${query}`, { headers }));

/** A note someone logs, as they would from the record. */
const note = (by: string, on: { client?: string; matter?: string }, body: string, mentions: string[]) =>
  db!.asMember(by, (q) =>
    q.query("insert into public.activities (workspace_id, kind, client_id, matter_id, body, mentions) values ($1, 'note', $2, $3, $4, $5::uuid[])", [
      SEED.firmId,
      on.client ?? null,
      on.matter ?? null,
      body,
      mentions,
    ]),
  );
const as = async <T,>(who: string, fn: () => Promise<T>) => {
  me = who;
  try {
    return await fn();
  } finally {
    me = dana;
  }
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-notifications-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

beforeEach(async () => {
  signedOut = false;
  await db!.asServer((q) => q.query("delete from public.notifications"));
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("notifications", () => {
  it("a mention says who, where and what, and opening it reads it", async () => {
    await note(sam, { client: bellhaven, matter: contractDispute }, "@Dana Okafor can you review the draft before Friday?\nThe redline is attached.", [dana]);

    expect(await unreadCount()).toBe(1);
    const [notice, ...rest] = await inbox({ unread: true });
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      kind: "mention",
      count: 1,
      actorName: "Sam Reyes",
      object: "matter",
      recordName: "Bellhaven contract dispute",
      href: `/matters/${contractDispute}`,
      activity: { kind: "note", excerpt: "@Dana Okafor can you review the draft before Friday?" },
      read: false,
    });

    await expect(actions.markRead(notice!.key)).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(0);
    expect(await inbox({ unread: true })).toEqual([]);
    expect(await inbox({ unread: false })).toEqual([expect.objectContaining({ kind: "mention", read: true })]);

    await expect(actions.markUnread(notice!.key)).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(1);
    // Sam's own note tells Sam nothing.
    expect(await as(sam, () => inbox({ unread: false }))).toEqual([]);
  });

  it("a bulk assignment of 3 clients reads as one notice, and reading it reads them all", async () => {
    const calloway = await db!.asServer(async (q) =>
      (
        await q.query<{ id: string }>(
          "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Calloway Freight Co', 'client', $2) returning id",
          [SEED.firmId, dana],
        )
      ).rows[0]!.id,
    );
    await db!.asMember(dana, (q) =>
      q.query("select public.bulk_update('client', $1::uuid[], 'responsible_id', to_jsonb($2::text))", [[bellhaven, ridgeway, calloway], sam]),
    );
    const got = await as(sam, async () => ({ unread: await unreadCount(), notices: await inbox({ unread: false }) }));
    expect(got.unread).toBe(1);
    expect(got.notices).toEqual([
      expect.objectContaining({ kind: "assigned", count: 3, object: "client", recordName: null, actorName: "Dana Okafor", href: "/clients?view=mine" }),
    ]);
    // A notice carries its group's key, not the id of every row it stands for.
    expect(got.notices[0]).not.toHaveProperty("ids");
    await as(sam, () => actions.markRead(got.notices[0]!.key));
    expect(await as(sam, unreadCount)).toBe(0);
    await db!.asServer((q) => q.query("delete from public.clients where id = $1", [calloway]));
  });

  it("one change that gives someone two tasks is one notice, whatever records they're on", async () => {
    await db!.asMember(sam, async (q) => {
      await q.query("insert into public.tasks (workspace_id, title, assignee_id, matter_id) values ($1, 'Draft the answer', $2, $3)", [SEED.firmId, dana, contractDispute]);
      await q.query("insert into public.tasks (workspace_id, title, assignee_id) values ($1, 'Renew the bar card', $2)", [SEED.firmId, dana]);
    });
    expect(await unreadCount()).toBe(1);
    expect(await inbox({ unread: false })).toEqual([expect.objectContaining({ kind: "task", count: 2, object: null, href: "/clients/tasks" })]);
  });

  it("Show older carries on from the last notice shown, even when the next was made at the same moment", async () => {
    // One change, two kinds: a mention and a task, made at one moment.
    await db!.asMember(sam, async (q) => {
      await q.query("insert into public.activities (workspace_id, kind, client_id, body, mentions) values ($1, 'note', $2, '@Dana Okafor see the task.', $3::uuid[])", [
        SEED.firmId,
        bellhaven,
        [dana],
      ]);
      await q.query("insert into public.tasks (workspace_id, title, assignee_id) values ($1, 'Renew the bar card', $2)", [SEED.firmId, dana]);
    });
    const first = await inbox({ unread: false, limit: 1 });
    const second = await inbox({ unread: false, after: first[0]!.key, limit: 1 });
    const third = await inbox({ unread: false, after: second[0]!.key, limit: 1 });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(second[0]!.at).toBe(first[0]!.at);
    expect(new Set([first[0]!.kind, second[0]!.kind])).toEqual(new Set(["mention", "task"]));
    expect(third).toEqual([]);

    // The route pages the same way, by the cursor it hands out.
    const page = (await (await route(`?tab=all&cursor=${encodeURIComponent(cursorOf(first[0]!.key))}`)).json()) as { notices: { kind: string }[]; next: string | null };
    expect(page).toMatchObject({ notices: [{ kind: second[0]!.kind }], next: null });
  });

  it("a bulk change to records someone follows opens the plain list, not the person's own", async () => {
    await db!.asMember(dana, async (q) => {
      await q.query("insert into public.follows (workspace_id, object, record_id) values ($1, 'client', $2), ($1, 'client', $3)", [SEED.firmId, bellhaven, ridgeway]);
    });
    await db!.asMember(sam, async (q) => {
      await q.query("insert into public.activities (workspace_id, kind, client_id, body) values ($1, 'note', $2, 'Sent the renewal.'), ($1, 'note', $3, 'Sent the renewal.')", [
        SEED.firmId,
        bellhaven,
        ridgeway,
      ]);
    });
    expect(await inbox({ unread: false })).toEqual([expect.objectContaining({ kind: "activity", count: 2, object: "client", href: "/clients" })]);
    await db!.asServer((q) => q.query("delete from public.follows where user_id = $1", [dana]));
  });

  it("a walled matter's notices stay out of the inbox of someone off its team", async () => {
    await note(sam, { matter: ridgewayAcquisition }, "@Priya Natarajan the data room opens Monday.", [priya]);
    // The control: the same kind of note on a matter she can see reaches her.
    await note(sam, { matter: contractDispute }, "@Priya Natarajan the deposition moved.", [priya]);
    const got = await as(priya, async () => {
      const response = await route("?tab=all");
      return { unread: await unreadCount(), notices: await inbox({ unread: false }), body: await response.json(), cache: response.headers.get("cache-control") };
    });
    expect(got.unread).toBe(1);
    expect(got.notices).toEqual([expect.objectContaining({ kind: "mention", recordId: contractDispute })]);
    expect(got.body).toMatchObject({ notices: [{ recordId: contractDispute }], unread: 1 });
    expect(got.cache).toBe("private, no-store");
  });

  it("Mark all as read reads what was shown, not what arrived since", async () => {
    await note(sam, { client: bellhaven }, "@Dana Okafor the client called back.", [dana]);
    const response = await route("?tab=unread");
    const shown = (await response.json()) as { notices: Notice[]; next: string | null; unread: number };
    expect(shown.unread).toBe(1);
    await note(sam, { client: bellhaven }, "@Dana Okafor and they signed.", [dana]);

    await expect(actions.markAllRead({ shown: shown.notices.map((n) => n.key), after: shown.next })).resolves.toEqual({ ok: true });
    expect((await inbox({ unread: true })).map((n) => n.activity?.excerpt)).toEqual(["@Dana Okafor and they signed."]);
  });

  it("Mark all as read reads the pages not yet shown too", async () => {
    await note(sam, { client: bellhaven }, "@Dana Okafor first.", [dana]);
    await note(sam, { client: bellhaven }, "@Dana Okafor second.", [dana]);
    await note(sam, { client: bellhaven }, "@Dana Okafor third.", [dana]);
    const shown = await inbox({ unread: true, limit: 1 });
    await expect(actions.markAllRead({ shown: shown.map((n) => n.key), after: cursorOf(shown[0]!.key) })).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(0);
  });

  it("refuses a key that isn't one, and a cursor or a time that isn't one", async () => {
    await expect(actions.markRead({ kind: "nope" } as never)).resolves.toEqual({ ok: false });
    await expect(actions.markRead({ kind: "mention", object: "client", actor: sam, at: "yesterday" })).resolves.toEqual({ ok: false });
    await expect(actions.markAllRead({ shown: [], after: "not-a-cursor" })).resolves.toEqual({ ok: false });
    expect((await route("?tab=all&cursor=1")).status).toBe(400);
    expect((await route(`?tab=all&cursor=${encodeURIComponent(Buffer.from('{"at":"1"}').toString("base64url"))}`)).status).toBe(400);
  });

  it("answers no other site", async () => {
    const response = await route("?tab=all", { "sec-fetch-site": "cross-site" });
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await route("?tab=all", { "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("an expired session goes to sign-in instead of failing quietly", async () => {
    await note(sam, { client: bellhaven }, "@Dana Okafor one more.", [dana]);
    const [notice] = await inbox({ unread: true });
    signedOut = true;
    await expect(actions.markRead(notice!.key)).rejects.toThrow("NEXT_REDIRECT");
    await expect(actions.markAllRead({ shown: [notice!.key], after: null })).rejects.toThrow("NEXT_REDIRECT");
    await expect(preferences.savePreference({ kind: "mentions", on: false })).rejects.toThrow("NEXT_REDIRECT");
  });

  it("a bulk change of more than 1,000 records is one notice, and opening it reads it", async () => {
    const ids = await db!.asServer(async (q) =>
      (
        await q.query<{ id: string }>(
          "insert into public.clients (workspace_id, kind, name, status, created_by) select $1, 'organization', 'Bulk client ' || g, 'client', $2 from generate_series(1, 1001) g returning id",
          [SEED.firmId, dana],
        )
      ).rows.map((r) => r.id),
    );
    await db!.asMember(dana, (q) => q.query("select public.bulk_update('client', $1::uuid[], 'responsible_id', to_jsonb($2::text))", [ids, sam]));
    const [notice, ...rest] = await as(sam, () => inbox({ unread: true }));
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({ kind: "assigned", count: 1001 });
    await expect(as(sam, () => actions.markRead(notice!.key))).resolves.toEqual({ ok: true });
    expect(await as(sam, unreadCount)).toBe(0);
  }, 60_000);
});

describe("deadline reminders", () => {
  /** A deadline Dana is responsible for and Sam backs up, on a matter or on nothing. */
  const deadline = (title: string, due: string, matter: string | null) =>
    db!.asMember(dana, async (q) => {
      const { rows: made } = await q.query<{ id: string }>(
        `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, start_date, end_date, time_zone, responsible_id, backup_id)
         values ($1, 'deadline', $2, $3, $4, true, $5::date, $5::date + 1, 'America/New_York', $6, $7) returning id`,
        [SEED.firmId, title, matter ? bellhaven : null, matter, due, dana, sam],
      );
      return made[0]!.id;
    });

  it("each deadline is its own notice, says how far off it is with its matter, and opens its week with its card", async () => {
    const opposition = await deadline("Opposition due", "2031-03-05", contractDispute);
    const answer = await deadline("Answer due", "2031-03-03", contractDispute);
    const notice = await deadline("Notice of claim due", "2031-03-02", null);
    // 7 AM in New York: one run, one moment, no one who did it, two on one matter. Each still reads as its own notice.
    await db!.asServer((q) => q.query("select public.send_deadline_reminders($1)", ["2031-03-02T12:00:00Z"]));

    const notices = await inbox({ unread: true });
    expect(notices).toHaveLength(3);
    const matter = { object: "matter", recordName: "Bellhaven contract dispute" };
    expect(notices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "deadline", count: 1, deadline: { title: "Opposition due", daysLeft: 3, unconfirmed: false }, ...matter, href: `/calendar?date=2031-03-05&event=${opposition}` }),
        expect.objectContaining({ kind: "deadline", count: 1, deadline: { title: "Answer due", daysLeft: 1, unconfirmed: false }, ...matter, href: `/calendar?date=2031-03-03&event=${answer}` }),
        expect.objectContaining({ kind: "deadline", deadline: { title: "Notice of claim due", daysLeft: 0, unconfirmed: false }, object: null, recordName: null, href: `/calendar?date=2031-03-02&event=${notice}` }),
      ]),
    );
    expect(await unreadCount()).toBe(3);

    // Read one, and only that one is read; its key, the deadline's, goes through a cursor whole.
    const first = notices[0]!;
    expect(keyOfCursor(cursorOf(first.key))).toEqual(first.key);
    await expect(actions.markRead(first.key)).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(2);

    // Sam, the backup, has his own.
    expect(await as(sam, () => inbox({ unread: true }))).toHaveLength(3);
    expect(await as(priya, () => inbox({ unread: false }))).toEqual([]);
  });

  it("a counted deadline is reminded about as not yet confirmed, and a different date tells who answers for it", async () => {
    // 14 days after Feb 18, 2031: Tuesday Mar 4. Dana prepared it, so Sam checks it.
    const reply = await db!.asMember(dana, async (q) => {
      const { rows: made } = await q.query<{ id: string }>(
        `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, start_date, end_date, time_zone, responsible_id, backup_id,
           trigger_event, trigger_date, count_days)
         values ($1, 'deadline', 'Reply due', $2, $3, true, '2031-03-04', '2031-03-05', 'America/New_York', $4, $5, 'Opposition served', '2031-02-18', 14) returning id`,
        [SEED.firmId, bellhaven, contractDispute, dana, sam],
      );
      return made[0]!.id;
    });
    await db!.asServer((q) => q.query("select public.send_deadline_reminders($1)", ["2031-03-02T12:00:00Z"]));
    const reminded = (await inbox({ unread: true })).find((n) => n.kind === "deadline" && n.deadline?.title === "Reply due");
    expect(reminded?.deadline).toEqual({ title: "Reply due", daysLeft: 2, unconfirmed: true });

    await db!.asMember(sam, async (q) => {
      const { rows } = await q.query<{ hash: string }>("select public.deadline_review(e) ->> 'hash' as hash from public.events e where e.id = $1", [reply]);
      await q.query("select public.confirm_deadline($1, $2, '2031-03-07', 'Served by mail: three days more.')", [reply, rows[0]!.hash]);
    });
    const disputed = (await inbox({ unread: true })).find((n) => n.kind === "deadline_review");
    expect(disputed).toEqual(
      expect.objectContaining({ actorName: "Sam Reyes", deadline: { title: "Reply due", daysLeft: 0, unconfirmed: true }, href: `/calendar?date=2031-03-04&event=${reply}` }),
    );
    // Sam disagreed, so Sam isn't told.
    expect((await as(sam, () => inbox({ unread: true }))).some((n) => n.kind === "deadline_review")).toBe(false);
  });
});

describe("invitations and answers", () => {
  /** A private lunch Dana organizes on the contract dispute, 1 PM on a winter Tuesday in New York. */
  const lunch = (title: string) =>
    db!.asMember(dana, async (q) => {
      const { rows: made } = await q.query<{ id: string }>(
        `insert into public.events (workspace_id, kind, title, client_id, matter_id, visibility, all_day, starts_at, ends_at, time_zone)
         values ($1, 'meeting', $2, $3, $4, 'private', false, '2031-03-04T18:00:00Z', '2031-03-04T19:00:00Z', 'America/New_York') returning id`,
        [SEED.firmId, title, bellhaven, contractDispute],
      );
      const id = made[0]!.id;
      await q.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [id, SEED.firmId, sam]);
      return id;
    });
  const answer = (id: string, response: string, note: string | null) =>
    db!.asMember(sam, (q) => q.query("update public.event_guests set response = $3, note = $4 where event_id = $1 and user_id = $2", [id, sam, response, note]));

  it("an invitation says who invited you to what, and opens the event's week with its card", async () => {
    const id = await lunch("Lunch with Bellhaven's GC");
    const [invited] = await as(sam, () => inbox({ unread: true }));
    expect(invited).toMatchObject({
      kind: "invite",
      count: 1,
      actorName: "Dana Okafor",
      event: { title: "Lunch with Bellhaven's GC", answer: null, note: null },
      object: "matter",
      recordName: "Bellhaven contract dispute",
      href: `/calendar?date=2031-03-04&event=${id}`,
    });
    // Its key, the event's, goes through a cursor whole, and reading it reads it.
    expect(keyOfCursor(cursorOf(invited!.key))).toEqual(invited!.key);
    await as(sam, () => actions.markRead(invited!.key));
    expect(await as(sam, () => unreadCount())).toBe(0);
  });

  it("an answer says who answered what, with their note, and reaches only the organizer", async () => {
    const id = await lunch("Lunch with Bellhaven's GC");
    await answer(id, "maybe", "I'll be there if the deposition prep runs short.");
    const [answered] = await inbox({ unread: true });
    expect(answered).toMatchObject({
      kind: "rsvp",
      actorName: "Sam Reyes",
      event: { title: "Lunch with Bellhaven's GC", answer: "maybe", note: "I'll be there if the deposition prep runs short." },
      href: `/calendar?date=2031-03-04&event=${id}`,
    });
    expect(await as(priya, () => inbox({ unread: false }))).toEqual([]);
  });

  it("an answer to one occurrence of a series names its date, and opens that occurrence's card", async () => {
    const id = await lunch("Bellhaven: week in review");
    await db!.asMember(dana, (q) => q.query("update public.events set recurrence = 'FREQ=WEEKLY' where id = $1", [id]));
    // Two weeks on: Tuesday, March 18, 2031, 1 PM in New York.
    const at = "2031-03-18T17:00:00.000Z";
    await db!.asMember(sam, (q) =>
      q.query("insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note) values ($1, $2, $3, $4, 'no', 'In court')", [
        id,
        SEED.firmId,
        at,
        sam,
      ]),
    );
    const [declined] = await inbox({ unread: true });
    expect(declined).toMatchObject({
      kind: "rsvp",
      actorName: "Sam Reyes",
      event: { title: "Bellhaven: week in review", answer: "no", note: "In court", occurrence: at, day: "2031-03-18" },
      href: `/calendar?date=2031-03-18&event=${id}&at=${encodeURIComponent(at)}`,
    });
  });

  it("an answer to a changed occurrence names its day, and opens its card", async () => {
    const id = await lunch("Bellhaven: weekly lunch");
    // Two weeks on, moved from Tuesday to Wednesday, March 19, 2031.
    const exception = await db!.asMember(dana, async (q) => {
      await q.query("update public.events set recurrence = 'FREQ=WEEKLY' where id = $1", [id]);
      const { rows } = await q.query<{ id: string }>(
        `insert into public.events (workspace_id, series_id, occurrence, kind, title, client_id, matter_id, visibility, all_day, starts_at, ends_at, time_zone)
         select workspace_id, id, '2031-03-18T18:00:00.000Z', kind, title, client_id, matter_id, visibility, false, '2031-03-19T18:00:00Z', '2031-03-19T19:00:00Z', time_zone
         from public.events where id = $1 returning id`,
        [id],
      );
      await q.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [rows[0]!.id, SEED.firmId, sam]);
      return rows[0]!.id;
    });
    await answer(exception, "no", null);
    const [declined] = await inbox({ unread: true });
    expect(declined).toMatchObject({ kind: "rsvp", event: { title: "Bellhaven: weekly lunch", answer: "no", occurrence: null, day: "2031-03-19" }, href: `/calendar?date=2031-03-19&event=${exception}` });
  });

  it("two invitations from one person at one moment are two notices, one per event", async () => {
    await db!.asMember(dana, async (q) => {
      const ids: string[] = [];
      for (const title of ["Board call", "Hearing prep"]) {
        const { rows: made } = await q.query<{ id: string }>(
          `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone)
           values ($1, 'meeting', $2, $3, false, '2031-03-05T15:00:00Z', '2031-03-05T16:00:00Z', 'America/New_York') returning id`,
          [SEED.firmId, title, contractDispute],
        );
        ids.push(made[0]!.id);
      }
      // One statement: one moment.
      await q.query("insert into public.event_guests (event_id, workspace_id, user_id) select unnest($1::uuid[]), $2, $3", [ids, SEED.firmId, sam]);
    });
    const notices = await as(sam, () => inbox({ unread: true }));
    expect(notices.map((n) => n.event?.title).sort()).toEqual(["Board call", "Hearing prep"]);
  });
});

describe("the intake form", () => {
  it("someone who sends it is a notice from them, with what they wrote and the time they booked, and opens their lead", async () => {
    const lead = randomUUID();
    const inquiry = randomUUID();
    await db!.asServer(async (q) => {
      await q.query("insert into public.clients (id, workspace_id, kind, name, status, source, created_by) values ($1, $2, 'person', 'Theo Marsh (web inquiry)', 'lead', 'Intake form', $3)", [lead, SEED.firmId, dana]);
      await q.query(
        `insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, email, summary, possible_conflict, matches_client)
         values ($1, $2, $3, 'person', 'Theo Marsh', 'theo@example.com', E'My landlord changed the locks.\nI have photos.', false, false)`,
        [inquiry, SEED.firmId, lead],
      );
    });
    const [sent, ...rest] = await inbox({ unread: true });
    expect(rest).toEqual([]);
    expect(sent).toMatchObject({
      key: { kind: "inquiry", object: inquiry, actor: null },
      inquiry: { from: "Theo Marsh", sent: false, about: "My landlord changed the locks.", booked: null },
      href: `/clients/${lead}`,
      read: false,
    });

    // Booked with Dana: the same notice, unread again, with the time; gone from it once the consultation is called off.
    await actions.markRead(sent!.key);
    expect(await unreadCount()).toBe(0);
    const event = randomUUID();
    await db!.asServer(async (q) => {
      await q.query(
        `insert into public.events (id, workspace_id, kind, title, client_id, organizer_id, created_by, starts_at, ends_at, time_zone)
         values ($1, $2, 'consultation', 'Consultation: Theo Marsh', $3, $4, $4, '2027-01-05T14:30:00Z', '2027-01-05T15:00:00Z', 'America/New_York')`,
        [event, SEED.firmId, lead, dana],
      );
      await q.query("update public.intake_inquiries set event_id = $1 where id = $2", [event, inquiry]);
    });
    const [booked, ...others] = await inbox({ unread: true });
    expect(others).toEqual([]);
    expect(booked!.inquiry!.booked!.timeZone).toBe("America/New_York");
    expect(Date.parse(booked!.inquiry!.booked!.at)).toBe(Date.parse("2027-01-05T14:30:00Z"));
    await db!.asServer((q) => q.query("update public.events set deleted_at = now() where id = $1", [event]));
    expect((await inbox({ unread: true }))[0]!.inquiry!.booked).toBeNull();
  });
});

describe("asking for access", () => {
  const { leaseRenewal } = SEED.matters;
  const ask = (who: string, matter: string, note: string) => db!.asMember(who, (q) => q.query("select public.request_matter_access($1, $2)", [matter, note]));
  const answer = (matter: string, approve: boolean, until: string | null = null) =>
    db!.asMember(dana, (q) =>
      q.query("select public.decide_access_request(r.id, $2, $3::timestamptz) from public.access_requests r where r.matter_id = $1 and r.status = 'pending'", [matter, approve, until]),
    );

  it("tells the lead who asks and why, and whoever asked what came of it", async () => {
    await ask(sam, leaseRenewal, "Covering the Pier 4 closing\nwhile Priya is out");
    expect(await inbox({ unread: true })).toEqual([
      expect.objectContaining({
        kind: "access_request", actorName: "Sam Reyes", recordName: "Bellhaven lease renewal", href: "/settings/access", read: false,
        access: { answer: null, why: "Covering the Pier 4 closing", until: null, toWork: false, toView: false },
      }),
    ]);
    await answer(leaseRenewal, true, "2030-01-15T04:59:59Z");
    // Dealt with, so it's read, and only that.
    expect(await inbox({ unread: true })).toEqual([]);
    expect(await inbox({ unread: false })).toEqual([expect.objectContaining({ kind: "access_request", read: true })]);
    expect(await as(sam, () => inbox({ unread: true }))).toEqual([
      expect.objectContaining({ kind: "access_answer", actorName: "Dana Okafor", recordName: "Bellhaven lease renewal", href: `/matters/${leaseRenewal}`, access: { answer: "approved", why: "Covering the Pier 4 closing", until: "2030-01-14", toWork: false, toView: false } }),
    ]);
  });

  it("names neither the matter nor who said no when it's declined, and each request is its own notice", async () => {
    await ask(priya, ridgewayAcquisition, "Diligence binder index");
    await answer(ridgewayAcquisition, false);
    const [notice, ...rest] = await as(priya, () => inbox({ unread: true }));
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({ kind: "access_answer", object: null, recordId: null, recordName: null, href: "/settings/access", access: { answer: "declined", why: "Diligence binder index", until: null } });
    expect(JSON.stringify(notice)).not.toMatch(/Ridgeway|Dana/);
    expect(JSON.stringify(notice)).not.toContain(ridgewayAcquisition);
    // Marked by its request, like any other.
    await as(priya, () => actions.markRead(notice!.key));
    expect(await as(priya, unreadCount)).toBe(0);
  });
});

describe("shares and covers", () => {
  const { leaseRenewal } = SEED.matters;
  /** The moment the 14th of January 2030 ends in New York, as each form sends it: that day's last second, or the next one's first. */
  const [LAST, NEXT] = ["2030-01-15T04:59:59Z", "2030-01-15T05:00:00Z"];

  it("a share says what was shared and its last day, and opens the matter or the client", async () => {
    await db!.asMember(dana, (q) => q.query("select public.share_matter($1, $2, $3::timestamptz)", [leaseRenewal, sam, LAST]));
    await db!.asMember(dana, (q) => q.query("select public.share_client($1, $2, $3::timestamptz)", [ridgeway, sam, NEXT]));
    const [client, matter, ...rest] = await as(sam, () => inbox({ unread: true }));
    expect(rest).toEqual([]);
    expect(client).toMatchObject({ kind: "share", actorName: "Dana Okafor", object: "client", href: `/clients/${ridgeway}`, share: { until: "2030-01-14" } });
    expect(matter).toMatchObject({ kind: "share", object: "matter", recordName: "Bellhaven lease renewal", href: `/matters/${leaseRenewal}`, share: { until: "2030-01-14" }, cover: null });
    await as(sam, () => actions.markRead(matter!.key));
    expect(await as(sam, unreadCount)).toBe(1);
    await db!.asServer((q) => q.query("delete from public.access_grants"));
  });

  it("a cover says for whom, from when and until when, names no matter, and opens Settings → Cover", async () => {
    const now = Date.now();
    const cover = (by: string, who: string, starts: string | null, note: string | null) =>
      db!.asMember(by, (q) =>
        q.query("select public.grant_cover($1, $2, $3::uuid[], $4::timestamptz, '{tasks}', $5::timestamptz, 'return', $6)", [
          priya, who, [leaseRenewal], new Date(now + 5 * 86_400_000).toISOString(), starts, note,
        ]),
      );
    const day = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(at));
    const until = day(now + 5 * 86_400_000 - 1000);

    await cover(priya, sam, new Date(now + 2 * 86_400_000).toISOString(), "Back on the 12th.\nThe landlord calls on Fridays.");
    const [asked, ...none] = await as(sam, () => inbox({ unread: true }));
    expect(none).toEqual([]);
    expect(asked).toMatchObject({
      kind: "cover", actorName: "Priya Natarajan", object: null, recordId: null, recordName: null, href: "/settings/cover",
      cover: { covering: true, colleague: null, from: day(now + 2 * 86_400_000), until, note: "Back on the 12th." },
    });
    expect(JSON.stringify(asked)).not.toMatch(/Bellhaven/);
    expect(JSON.stringify(asked)).not.toContain(leaseRenewal);

    // Set up by somebody else, each is told of the other.
    await cover(dana, sam, null, null);
    expect((await as(sam, () => inbox({ unread: true })))[0]).toMatchObject({ actorName: "Dana Okafor", cover: { covering: true, colleague: "Priya Natarajan", from: null, until } });
    expect(await as(priya, () => inbox({ unread: true }))).toEqual([expect.objectContaining({ actorName: "Dana Okafor", cover: { covering: false, colleague: "Sam Reyes", from: null, until, note: null } })]);
    // And by whoever covers, the colleague hears it from them.
    await db!.asServer((q) => q.query("delete from public.notifications"));
    await cover(dana, dana, null, null);
    expect(await inbox({ unread: true })).toEqual([]);
    expect((await as(priya, () => inbox({ unread: true })))[0]).toMatchObject({ actorName: "Dana Okafor", cover: { covering: false, colleague: null } });
    await db!.asServer((q) => q.query("delete from public.covers"));
  });
});

describe("a kind of notice this server doesn't know", () => {
  it("is named, and marked read, like the ones it does", async () => {
    const key = { kind: "from_a_newer_migration", object: null, actor: dana, at: "2026-12-08T14:59:00+00:00" };
    expect(NoticeKeySchema.safeParse(key)).toEqual({ success: true, data: key });
    expect(keyOfCursor(cursorOf(key as NoticeKey))).toEqual(key);
    for (const kind of ["", "a kind", 7, null]) expect(NoticeKeySchema.safeParse({ ...key, kind }).success).toBe(false);
    // One of them among the notices shown doesn't stop the others from being marked.
    await db!.asMember(priya, (q) => q.query("select public.request_matter_access($1)", [ridgewayAcquisition]));
    const shown = await inbox({ unread: true });
    expect(shown).toHaveLength(1);
    expect(await actions.markAllRead({ shown: [key as NoticeKey, shown[0]!.key], after: null })).toEqual({ ok: true });
    expect(await unreadCount()).toBe(0);
  });
});

describe("what waits on someone", () => {
  it("a package opens the outbox at itself, with what whoever asked or decided wrote", async () => {
    const release = await db!.asMember(priya, async (q) => {
      const { rows: doc } = await q.query<{ id: string }>("select id from public.documents where matter_id = $1 and deleted_at is null limit 1", [contractDispute]);
      const { rows: made } = await q.query<{ id: string }>("select public.create_release($1, 'advice', 'Demand letter', 'Ask for the deposit', $2) as id", [contractDispute, doc[0]!.id]);
      await q.query("select public.set_release_recipients($1, $2::jsonb)", [made[0]!.id, JSON.stringify([{ name: "Ada Moss", address: "ada@bellhaven.example" }])]);
      await q.query("select public.request_release_approval($1, $2, 'Ready for you')", [made[0]!.id, dana]);
      return made[0]!.id;
    });
    expect(await inbox({ unread: true })).toEqual([
      expect.objectContaining({
        kind: "release", actorName: "Priya Natarajan", recordName: "Bellhaven contract dispute", href: `/matters/${contractDispute}/outbox#release-${release}`,
        release: { title: "Demand letter", outcome: "asked", note: "Ready for you" },
      }),
    ]);
    await db!.asMember(dana, async (q) => {
      const { rows: state } = await q.query<{ s: { fingerprint: string } }>("select public.release_state($1) as s", [release]);
      await q.query("select public.decide_release($1, false, $2, 'Name the clause')", [release, state[0]!.s.fingerprint]);
    });
    expect(await unreadCount()).toBe(0);
    expect(await as(priya, () => inbox({ unread: true }))).toEqual([
      expect.objectContaining({ kind: "release", actorName: "Dana Okafor", release: { title: "Demand letter", outcome: "changes", note: "Name the clause" } }),
    ]);

    // Asked and answered again, each notice quotes its own round, and nothing once those words are gone.
    const packages = async () => (await inbox({ unread: false })).map((n) => n.release);
    await db!.asMember(priya, (q) => q.query("select public.request_release_approval($1, $2, 'The clause is in')", [release, dana]));
    expect(await packages()).toEqual([
      { title: "Demand letter", outcome: "asked", note: "The clause is in" },
      { title: "Demand letter", outcome: "asked", note: null },
    ]);
    await db!.asMember(dana, async (q) => {
      const { rows: state } = await q.query<{ s: { fingerprint: string } }>("select public.release_state($1) as s", [release]);
      await q.query("select public.decide_release($1, true, $2, 'Good to go')", [release, state[0]!.s.fingerprint]);
    });
    expect(await as(priya, packages)).toEqual([
      { title: "Demand letter", outcome: "approved", note: "Good to go" },
      { title: "Demand letter", outcome: "changes", note: null },
    ]);
  });

  it("a check on a closing opens the matter's closing page", async () => {
    const pier = await db!.asServer(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `insert into public.matters (workspace_id, client_id, name, access, status, conflicts_status, conflicts_checked_at, engagement_status, practice_area, fee_terms, created_by)
         values ($1, $2, 'Bellhaven pier closing', 'open', 'open', 'cleared', now(), 'signed', 'Litigation', 'hourly', $3) returning id`,
        [SEED.firmId, bellhaven, dana],
      );
      return rows[0]!.id;
    });
    const { rows: given } = await db!.asMember(dana, (q) => q.query("select public.give_closing_check($1, 'closing_letter', $2) as answer", [pier, priya]));
    expect(given).toEqual([{ answer: { saved: true } }]);
    expect(await as(priya, () => inbox({ unread: true }))).toEqual([
      expect.objectContaining({ kind: "closing_check", actorName: "Dana Okafor", recordName: "Bellhaven pier closing", href: `/matters/${pier}/closing`, closing: { check: "closing_letter" } }),
    ]);
  });
});

describe("notification preferences", () => {
  const ALL_ON = { mentions: true, assignments: true, follows: true, agreements: true, requests: true };

  it("are all on until a person turns one off, are theirs alone, and are kept", async () => {
    expect(await notificationPreferences()).toEqual(ALL_ON);
    await expect(preferences.savePreference({ kind: "mentions", on: false })).resolves.toEqual({ ok: true });
    expect(await notificationPreferences()).toEqual({ ...ALL_ON, mentions: false });
    expect(await as(sam, () => notificationPreferences())).toEqual(ALL_ON);

    // Off, a mention tells Dana nothing; on again, it does.
    await note(sam, { client: bellhaven }, "@Dana Okafor quick question.", [dana]);
    expect(await unreadCount()).toBe(0);
    await expect(preferences.savePreference({ kind: "mentions", on: true })).resolves.toEqual({ ok: true });
    await preferences.savePreference({ kind: "follows", on: false });
    await note(sam, { client: bellhaven }, "@Dana Okafor another one.", [dana]);
    expect(await unreadCount()).toBe(1);
    expect(await notificationPreferences()).toEqual({ ...ALL_ON, follows: false });
    await preferences.savePreference({ kind: "follows", on: true });
  });

  it("refuses a kind that isn't one, and a setting that isn't on or off", async () => {
    await expect(preferences.savePreference({ kind: "everything" as never, on: false })).resolves.toEqual({ ok: false });
    await expect(preferences.savePreference({ kind: "mentions", on: "no" as never })).resolves.toEqual({ ok: false });
    expect(await notificationPreferences()).toEqual(ALL_ON);
  });
});
