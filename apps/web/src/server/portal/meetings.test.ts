import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { EMPTY_FORM } from "@/components/portal/forms";

/**
 * A meeting shared with its client (Meetings redesign R4), through the actions and reads the screens use, on the seeded
 * firm. The database's own rules (walls, merges, refiling) are in packages/db/test/meeting-shares.test.ts.
 */

vi.setConfig({ testTimeout: 30_000 });

let db: LocalDb;
let member: MemberRow | null = null;
const jar = new Map<string, string>();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => member,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, refresh: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Test browser" }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

const staff = await import("@/app/(paper)/(app)/clients/portal-actions");
const portal = await import("@/app/(paper)/(portal)/portal/[address]/actions");
const { fileMeeting, sendHeldRecap, shareMeeting, unshareMeeting } = await import("@/app/(paper)/(app)/meetings/actions");
const { meetingSharing } = await import("../meetings/share");
const { GET: calendarFile } = await import("@/app/(paper)/(portal)/portal/[address]/meetings/[id]/calendar/route");
const { portalHome } = await import("./client");
const { readPortalSession } = await import("./cookie");
const { portalMeeting, portalMeetings, portalMeetingsIfRead } = await import("./meetings");
const { runPortalE2eOp } = await import("./e2e-data");

const HERE = "marrow-lisle";
const { bellhaven } = SEED.clients;
const { contractDispute: dispute, leaseRenewal: renewal } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
let session: string | null;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const run = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];

/** A meeting of Dana's, from now on by `starts`, opened from an event with a video link. */
async function meeting(title: string, starts: string, matter: string | null = dispute, client: string | null = bellhaven): Promise<string> {
  const [event] = await run<{ id: string }>(
    `insert into public.events (workspace_id, title, kind, starts_at, ends_at, time_zone, matter_id, client_id, created_by, organizer_id, video_url)
     values ($1, $2, 'meeting', now() + $3::interval, now() + $3::interval + interval '30 minutes', 'America/New_York', $4, $5, $6, $6, 'https://us02web.zoom.us/j/123') returning id`,
    [SEED.firmId, title, starts, matter, matter ? null : client, SEED.people.dana],
  );
  return (
    await run<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, matter_id, client_id, organizer_id, created_by, starts_at, ends_at, time_zone, event_id)
       select workspace_id, title, matter_id, client_id, $2, $2, starts_at, ends_at, time_zone, id from public.events where id = $1 returning id`,
      [event!.id, SEED.people.dana],
    )
  )[0]!.id;
}
const words = () => ({ title: "Preparing for the hearing" as string | null, withPlace: true as boolean | null, recap: "", hold: false, clientId: bellhaven, matterId: dispute as string | null, attempt: randomUUID() });
const DAY = 86_400_000;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-portal-meetings-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
  await run(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
    [SEED.firmId, HERE, SEED.people.dana],
  );
  as("dana");
  const link = await staff.givePortal(bellhaven, { name: "Marcus Hale", email: "marcus.hale@example.com" });
  if (!link.ok) throw new Error(link.message);
  const form = new FormData();
  for (const [k, v] of Object.entries({ address: HERE, token: link.link.path.split("/").at(-1)!, email: "marcus.hale@example.com", password: "a long enough one" })) form.set(k, v);
  await portal.join(EMPTY_FORM, form).catch((err: { digest?: string }) => {
    if (!err.digest?.startsWith("NEXT_REDIRECT")) throw err;
  });
  session = await readPortalSession();
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

const theirs = () => portalMeetings(HERE, session);

it("shows the client nothing until it's shared, then only what was written for them", async () => {
  as("dana");
  const id = await meeting("Bellhaven: weak on notice", "3 days");
  expect(await meetingSharing(id)).toMatchObject({ place: "link", when: { state: "scheduled" }, share: null, recaps: [] });
  expect(await theirs()).toEqual([]);
  expect(await shareMeeting(id, { ...words(), recap: "  Bring the lease.  " })).toEqual({ ok: true });
  const [shown] = await theirs();
  expect(shown).toMatchObject({
    title: "Preparing for the hearing",
    client_id: bellhaven,
    matter: { id: dispute },
    how: "Zoom",
    with: "Dana Okafor",
    video_url: "https://us02web.zoom.us/j/123",
    service: "Zoom",
    recaps: [{ body: "Bring the lease.", seen: false, by: "Dana Okafor", after: false }],
  });
  expect(shown).not.toHaveProperty("calendar");
  expect(JSON.stringify(shown)).not.toMatch(/weak on notice/);
  expect(shown!.id).not.toBe(id);
  // Read as any update is, and the firm is told.
  await portal.seen(HERE, [shown!.recaps[0]!.id]);
  expect(await meetingSharing(id)).toMatchObject({ share: { title: "Preparing for the hearing", withPlace: true, by: "Dana Okafor" }, recaps: [{ body: "Bring the lease.", status: "delivered" }] });

  // Changed: the same share, by its new name, without the link.
  expect(await shareMeeting(id, { ...words(), title: "Hearing prep", withPlace: false })).toEqual({ ok: true });
  expect(await theirs()).toMatchObject([{ id: shown!.id, title: "Hearing prep", video_url: null, service: null, how: null, recaps: [{ body: "Bring the lease." }] }]);

  // To anyone else, or signed out, it isn't there.
  expect(await portalMeetings(HERE, null)).toEqual([]);
  expect(await portalMeeting(HERE, session, id)).toBeNull();
  expect(await portalMeeting(HERE, session, "not an id")).toBeNull();

  // A calendar of theirs takes it.
  const file = (which: string) => calendarFile(new Request("http://spector.example"), { params: Promise.resolve({ address: HERE, id: which }) } as never);
  const ics = await file(shown!.id);
  expect(ics.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
  expect(ics.headers.get("cache-control")).toBe("private, no-store");
  const text = (await ics.text()).replace(/\r\n /g, "");
  expect(text).toContain("SUMMARY:Hearing prep (Marrow & Lisle LLP)");
  expect(text).toContain(`UID:${shown!.id}@portal`);
  expect(text).not.toMatch(/weak on notice|zoom/);
  const gone = await file(id);
  expect([gone.status, gone.headers.get("location")]).toEqual([303, `/portal/${HERE}?meeting=gone`]);

  expect(await unshareMeeting(id)).toEqual({ ok: true });
  expect(await theirs()).toEqual([]);
  expect((await portalHome(HERE, session))!.updates.map((u) => u.body)).toContain("Bring the lease.");
  expect(await unshareMeeting(id)).toEqual({ ok: false, message: "It isn't in the portal any more." });
});

it("holds a recap until an attorney sends it, and closes the way in once it's over", async () => {
  as("priya");
  const id = await meeting("Second call", "-2 days");
  expect(await shareMeeting(id, { ...words(), title: "Second call", recap: "We may settle.", hold: true })).toEqual({ ok: true });
  expect(await theirs()).toMatchObject([{ title: "Second call", how: "Zoom", video_url: null, recaps: [] }]);
  const [held] = (await meetingSharing(id))!.recaps;
  expect(held).toMatchObject({ body: "We may settle.", status: "held", by: people.priya.name });
  const refused = await sendHeldRecap(held!.id);
  as("dana");
  if (!refused.ok) expect(await sendHeldRecap(held!.id)).toEqual({ ok: true });
  expect(refused).toEqual({ ok: false, message: "Only an attorney can approve a held update." });
  expect(await theirs()).toMatchObject([{ recaps: [{ body: "We may settle." }] }]);
  await unshareMeeting(id);
});

it("shares with the client the person saw, and no other", async () => {
  as("dana");
  const id = await meeting("Filed twice", "1 day");
  expect(await fileMeeting(id, renewal, { moveConfirmed: true })).toEqual({ ok: true });
  // The page still says the first matter.
  expect(await shareMeeting(id, { ...words(), recap: "For the first matter." })).toEqual({ ok: false, message: expect.stringContaining("filed somewhere else since you opened this") });
  expect(await theirs()).toEqual([]);
  expect(await run("select 1 as x from public.client_updates where body = 'For the first matter.'")).toEqual([]);
  // Sam can't open the renewal, so can't share what's on it.
  as("sam");
  expect(await meetingSharing(id)).toBeNull();
  expect(await shareMeeting(id, { ...words(), matterId: renewal })).toEqual({ ok: false, message: "You can't share this meeting with its client." });
});

it("keeps the portal and the meeting's page working before its tables are there", async () => {
  as("dana");
  const id = await meeting("Shared early", "1 day");
  await db.asServer(async (q) => {
    await q.query("begin");
    await q.query("alter table public.meeting_shares rename to meeting_shares_later");
    await q.query("alter function public.portal_meetings(text, text) rename to portal_meetings_later");
    await q.query("commit");
  });
  try {
    expect(await theirs()).toEqual([]);
    expect(await meetingSharing(id)).toBeNull();
  } finally {
    await db.asServer(async (q) => {
      await q.query("alter table public.meeting_shares_later rename to meeting_shares");
      await q.query("alter function public.portal_meetings_later(text, text) rename to portal_meetings");
    });
  }
});

it("leaves the portal's first page whole when meetings can't be read", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.asServer(async (q) => {
    await q.query("alter function public.portal_meetings(text, text) rename to portal_meetings_later");
    await q.query("create function public.portal_meetings(text, text) returns jsonb language plpgsql as $$ begin raise exception 'took too long' using errcode = '57014'; end $$");
  });
  try {
    await expect(theirs()).rejects.toThrow("took too long");
    expect(await portalMeetingsIfRead(HERE, session)).toEqual([]);
    expect(said).toHaveBeenCalledOnce();
  } finally {
    await db.asServer(async (q) => {
      await q.query("drop function public.portal_meetings(text, text)");
      await q.query("alter function public.portal_meetings_later(text, text) rename to portal_meetings");
    });
    said.mockRestore();
  }
});

/** One shared meeting's event, changed on Calendar as its organizer would. */
const eventOf = async (id: string) => (await run<{ event: string }>("select event_id as event from public.meeting_sessions where id = $1", [id]))[0]!.event;

it("follows its event on Calendar without being opened from there: moved, deleted, brought back", async () => {
  as("dana");
  const id = await meeting("Follows", "2 days");
  expect(await shareMeeting(id, { ...words(), title: "Follows" })).toEqual({ ok: true });
  const [before] = await theirs();
  const event = await eventOf(id);
  await run("update public.events set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day', location = 'Room 4' where id = $1", [event]);
  const [moved] = await theirs();
  expect(Date.parse(moved!.starts_at) - Date.parse(before!.starts_at)).toBe(DAY);
  expect(moved).toMatchObject({ location: "Room 4", state: "scheduled" });
  // The firm is told the same as the client.
  expect((await meetingSharing(id))!.when).toEqual({ startsAt: moved!.starts_at, endsAt: moved!.ends_at, state: "scheduled" });
  await run("update public.events set deleted_at = now() where id = $1", [event]);
  expect(await theirs()).toMatchObject([{ state: "canceled", video_url: null }]);
  expect((await meetingSharing(id))!.when!.state).toBe("canceled");
  await run("update public.events set deleted_at = null where id = $1", [event]);
  expect(await theirs()).toMatchObject([{ state: "scheduled", video_url: "https://us02web.zoom.us/j/123" }]);
  await unshareMeeting(id);
});

it("has a call's link wherever the invitation had it, and all of when and where in the calendar file", async () => {
  as("dana");
  const id = await meeting("Where", "2 days");
  await shareMeeting(id, { ...words(), title: "Where" });
  const event = await eventOf(id);
  const file = async () => {
    const [m] = await theirs();
    const res = await calendarFile(new Request("http://spector.example"), { params: Promise.resolve({ address: HERE, id: m!.id }) } as never);
    return (await res.text()).replace(/\r\n /g, "").split("\r\n");
  };
  const compact = (at: string) => at.replace(/[-:]|\.\d{3}/g, "");

  // Both a place and a call, at a moment that's the same in every zone.
  await run("update public.events set location = '12 Mill Lane' where id = $1", [event]);
  const [both] = await theirs();
  expect(both).toMatchObject({ how: "Zoom", location: "12 Mill Lane", video_url: "https://us02web.zoom.us/j/123" });
  expect(await file()).toEqual(expect.arrayContaining(["LOCATION:12 Mill Lane", "DESCRIPTION:Join the call: https://us02web.zoom.us/j/123", `DTSTART:${compact(both!.starts_at)}`, `DTEND:${compact(both!.ends_at)}`]));

  // An invitation read from a file has the link as its place.
  await run("update public.events set video_url = null, location = 'https://us02web.zoom.us/j/456' where id = $1", [event]);
  expect(await theirs()).toMatchObject([{ how: "Zoom", service: "Zoom", location: null, video_url: "https://us02web.zoom.us/j/456" }]);
  expect((await meetingSharing(id))!.place).toBe("link");
  expect(await file()).toContain("LOCATION:https://us02web.zoom.us/j/456");

  // All day, on days that are the same wherever they're read.
  await run("update public.events set all_day = true, starts_at = null, ends_at = null, start_date = '2027-03-02', end_date = '2027-03-04', location = 'Court' where id = $1", [event]);
  expect(await theirs()).toMatchObject([{ days: { from: "2027-03-02", to: "2027-03-04" }, how: "In person", location: "Court" }]);
  expect(await file()).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20270302", "DTEND;VALUE=DATE:20270304"]));
  await unshareMeeting(id);
});

it("is the one time of a repeating event, as it was changed on its own, and isn't shown at a time the series left", async () => {
  as("dana");
  const id = await meeting("Weekly", "0 days");
  const event = await eventOf(id);
  // Weekly at 15:00 in New York from a Monday; the meeting is of the second.
  const start = new Date(Date.now() + 14 * DAY);
  start.setUTCDate(start.getUTCDate() + ((8 - start.getUTCDay()) % 7));
  const day = (n: number) => new Date(start.getTime() + n * DAY).toISOString().slice(0, 10);
  const at = async (d: string, time: string) => new Date((await run<{ v: string }>("select ($1 || ' ' || $2)::timestamp at time zone 'America/New_York' as v", [d, time]))[0]!.v).toISOString();
  const key = await at(day(7), "15:00");
  await run("delete from public.meeting_sessions where id = $1", [id]);
  await run("update public.events set starts_at = $2, ends_at = $2::timestamptz + interval '30 minutes', recurrence = 'FREQ=WEEKLY;BYDAY=MO' where id = $1", [event, await at(day(0), "15:00")]);
  const [second] = await db.asMember(SEED.people.dana, async (q) => (await q.query<{ id: string }>("select public.meeting_for_event($1, $2) as id", [event, key])).rows);
  expect(await shareMeeting(second!.id, { ...words(), title: "Weekly" })).toEqual({ ok: true });
  expect(await theirs()).toMatchObject([{ title: "Weekly", starts_at: key, video_url: "https://us02web.zoom.us/j/123" }]);
  // This one is in court, an hour later, with no call.
  const [changed] = await run<{ id: string }>(
    `insert into public.events (workspace_id, title, kind, starts_at, ends_at, time_zone, matter_id, client_id, created_by, organizer_id, location, series_id, occurrence)
     select workspace_id, title, kind, $2::timestamptz + interval '1 hour', $2::timestamptz + interval '2 hours', time_zone, matter_id, client_id, created_by, organizer_id, 'Court', id, $3 from public.events where id = $1 returning id`,
    [event, key, key],
  );
  expect(await theirs()).toMatchObject([{ starts_at: await at(day(7), "16:00"), video_url: null, how: "In person", location: "Court" }]);
  await run("delete from public.events where id = $1", [changed!.id]);
  // The whole series moves to another hour: when this one is now, only its new time says.
  await run("update public.events set starts_at = starts_at + interval '2 hours', ends_at = ends_at + interval '2 hours' where id = $1", [event]);
  expect(await theirs()).toEqual([]);
  expect((await meetingSharing(second!.id))!.when).toBeNull();
  await unshareMeeting(second!.id);
});

it("never has the link, the place or the time of an event that's another client's now", async () => {
  as("dana");
  const id = await meeting("Theirs", "2 days");
  await shareMeeting(id, { ...words(), title: "Theirs" });
  const [before] = await theirs();
  await run(
    "update public.events set matter_id = $2, client_id = $3, video_url = 'https://acme.zoom.us/j/RIDGEWAY', location = 'Ridgeway HQ', starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = $1",
    [await eventOf(id), SEED.matters.ridgewayAcquisition, SEED.clients.ridgeway],
  );
  expect(await theirs()).toMatchObject([{ starts_at: before!.starts_at, video_url: null, location: null, how: null }]);
  expect(await meetingSharing(id)).toMatchObject({ place: null });
  await unshareMeeting(id);
});

it("sends a recap once when it's sent again, and leaves what wasn't changed", async () => {
  as("dana");
  const id = await meeting("Sent twice", "-1 day");
  const first = { ...words(), title: "Sent twice", withPlace: false, recap: "The hearing is March 3." };
  expect(await shareMeeting(id, first)).toEqual({ ok: true });
  expect(await shareMeeting(id, first)).toEqual({ ok: true });
  expect(await shareMeeting(id, { ...first, recap: "The hearing is March 4." })).toMatchObject({ ok: false, message: expect.stringContaining("already went through") });
  expect(await shareMeeting(id, { ...words(), title: null, withPlace: null, recap: "Bring the lease." })).toEqual({ ok: true });
  const [shown] = await theirs();
  expect(shown!.recaps.map((r) => [r.body, r.after])).toEqual([
    ["Bring the lease.", true],
    ["The hearing is March 3.", true],
  ]);
  expect(await meetingSharing(id)).toMatchObject({ share: { title: "Sent twice", withPlace: false } });
  await unshareMeeting(id);
  // Taken out meanwhile, a second recap doesn't put it back.
  expect(await shareMeeting(id, { ...words(), title: null, withPlace: null, recap: "More." })).toMatchObject({ ok: false, message: expect.stringContaining("Someone took it out of the portal") });
  expect(await theirs()).toEqual([]);
});

it("asks for what's missing, in words", async () => {
  as("dana");
  const loose = await meeting("Not filed", "1 day", null, null);
  expect(await shareMeeting(loose, { ...words(), matterId: null })).toEqual({ ok: false, message: "File the meeting under a client or a matter first." });
  expect(await shareMeeting(loose, { ...words(), title: "  " })).toEqual({ ok: false, field: "title", message: "Give it a name for the client." });
  expect(await shareMeeting(loose, { ...words(), recap: "x".repeat(5001) })).toEqual({ ok: false, field: "recap", message: "Keep the recap under 5,000 characters." });
  expect(await shareMeeting("not an id", words())).toMatchObject({ ok: false });
});

it("leaves nothing of them behind for the browser tests that come after", async () => {
  as("dana");
  const id = await meeting("Prep call", "2 days");
  expect(await shareMeeting(id, { ...words(), title: "Our next call", recap: "Please bring the ledger." })).toMatchObject({ ok: true });
  const left = () => run("select 1 from public.meeting_shares h where h.ended_at is null union all select 1 from public.meeting_recaps");
  expect((await left()).length).toBeGreaterThan(1);
  await runPortalE2eOp(db, { op: "noMeetings", client: "Bellhaven Marine Supply Inc." });
  expect(await left()).toEqual([]);
});
