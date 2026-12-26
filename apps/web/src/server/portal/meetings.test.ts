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
const { portalMeeting, portalMeetings } = await import("./meetings");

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
const WORDS = { title: "Preparing for the hearing", withPlace: true, recap: "", hold: false, clientId: bellhaven, matterId: dispute as string | null };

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
  expect(await meetingSharing(id)).toEqual({ place: "link", share: null, recaps: [] });
  expect(await theirs()).toEqual([]);
  expect(await shareMeeting(id, { ...WORDS, recap: "  Bring the lease.  " })).toEqual({ ok: true });
  const [shown] = await theirs();
  expect(shown).toMatchObject({
    title: "Preparing for the hearing",
    client_id: bellhaven,
    matter: { id: dispute },
    how: "Zoom",
    with: "Dana Okafor",
    video_url: "https://us02web.zoom.us/j/123",
    recaps: [{ body: "Bring the lease.", seen: false, by: "Dana Okafor" }],
  });
  expect(JSON.stringify(shown)).not.toMatch(/weak on notice/);
  expect(shown!.id).not.toBe(id);
  // Read as any update is, and the firm is told.
  await portal.seen(HERE, [shown!.recaps[0]!.id]);
  expect(await meetingSharing(id)).toMatchObject({ share: { title: "Preparing for the hearing", withPlace: true, by: "Dana Okafor" }, recaps: [{ body: "Bring the lease.", status: "delivered" }] });

  // Changed: the same share, by its new name, without the link.
  expect(await shareMeeting(id, { ...WORDS, title: "Hearing prep", withPlace: false })).toEqual({ ok: true });
  expect(await theirs()).toMatchObject([{ id: shown!.id, title: "Hearing prep", video_url: null, how: null, recaps: [{ body: "Bring the lease." }] }]);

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
  expect(await shareMeeting(id, { ...WORDS, title: "Second call", recap: "We may settle.", hold: true })).toEqual({ ok: true });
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
  expect(await shareMeeting(id, { ...WORDS, recap: "For the first matter." })).toEqual({ ok: false, message: expect.stringContaining("filed somewhere else since you opened this") });
  expect(await theirs()).toEqual([]);
  expect(await run("select 1 as x from public.client_updates where body = 'For the first matter.'")).toEqual([]);
  // Sam can't open the renewal, so can't share what's on it.
  as("sam");
  expect(await meetingSharing(id)).toBeNull();
  expect(await shareMeeting(id, { ...WORDS, matterId: renewal })).toEqual({ ok: false, message: "You can't share this meeting with its client." });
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

it("asks for what's missing, in words", async () => {
  as("dana");
  const loose = await meeting("Not filed", "1 day", null, null);
  expect(await shareMeeting(loose, { ...WORDS, matterId: null })).toEqual({ ok: false, message: "File the meeting under a client or a matter first." });
  expect(await shareMeeting(loose, { ...WORDS, title: "  " })).toEqual({ ok: false, field: "title", message: "Give it a name for the client." });
  expect(await shareMeeting(loose, { ...WORDS, recap: "x".repeat(5001) })).toEqual({ ok: false, field: "recap", message: "Keep the recap under 5,000 characters." });
  expect(await shareMeeting("not an id", WORDS)).toMatchObject({ ok: false });
});
