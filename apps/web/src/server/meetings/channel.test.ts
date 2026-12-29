import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A meeting's link in the channel of its matter or client, against a local Postgres with the real migrations and the
 * seeded firm. Dana ran the meetings; Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const { meetingChannel, postMeeting } = await import("@/app/(paper)/(app)/meetings/channel-actions");

const { dana, sam, priya } = SEED.people;
const TITLE = "Settlement range with the carrier";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
let meetings: Record<"dispute" | "ridgeway" | "client" | "unfiled" | "private", string>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const said = (id: string) => server<{ text: string; by: string; channel: string }>("select body_text as text, author_id as by, channel_id as channel from public.channel_messages where strpos(body_text, $1) > 0 order by created_at", [id]);
const link = (id: string) => `https://spector.example/meetings/${id}`;
const post = (id: string, words = "", send = randomUUID(), at = link(id)) => postMeeting(id, { words, link: at, send });
const channelOf = async (id: string) => {
  const r = await meetingChannel(id);
  if (!r.ok) throw new Error(r.message);
  return r.channel;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-channel-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), sam: await row(sam), priya: await row(priya) };
  const [event] = await server<{ id: string }>(
    `insert into public.events (workspace_id, title, starts_at, ends_at, time_zone, visibility, organizer_id, created_by) values ($1, 'Call', '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', 'private', $2, $2) returning id`,
    [SEED.firmId, dana],
  );
  const meeting = async (client: string | null, matter: string | null, from: string | null = null) =>
    (
      await server<{ id: string }>(
        `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by, event_id)
         values ($1, $2, $3, $4, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', $5, $5, $6) returning id`,
        [SEED.firmId, TITLE, client, matter, dana, from],
      )
    )[0]!.id;
  const clientOf = async (matter: string) => (await server<{ id: string }>("select client_id as id from public.matters where id = $1", [matter]))[0]!.id;
  const { contractDispute, ridgewayAcquisition } = SEED.matters;
  meetings = {
    dispute: await meeting(await clientOf(contractDispute), contractDispute),
    ridgeway: await meeting(await clientOf(ridgewayAcquisition), ridgewayAcquisition),
    client: await meeting(SEED.clients.bellhaven, null),
    unfiled: await meeting(null, null),
    private: await meeting(await clientOf(contractDispute), contractDispute, event!.id),
  };
  await server("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, 'They will go to 40,000.', 'matter')", [meetings.dispute, SEED.firmId, dana]);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => as("dana"));

describe("posting a meeting to its channel", () => {
  it("goes to its matter's, as the person's own message: their words and its link, and not its title or a note", async () => {
    const channel = await channelOf(meetings.dispute);
    expect(channel).toMatchObject({ archived: false, canPost: true, onlyItsPeople: false, posted: null });
    expect(await server("select matter_id as matter from public.channels where id = $1", [channel.id])).toEqual([{ matter: SEED.matters.contractDispute }]);
    expect(await post(meetings.dispute, "  Notes are up.\nRead the last part.  ")).toEqual({ ok: true, channel: { id: channel.id, name: channel.name } });
    expect(await said(meetings.dispute)).toEqual([{ text: `Notes are up.\nRead the last part.\nOpen the meeting (${link(meetings.dispute)})`, by: dana, channel: channel.id }]);
    expect(await server("select 1 from public.channel_messages where strpos(body::text, $1) > 0 or strpos(body::text, '40,000') > 0", [TITLE])).toEqual([]);
    // Whoever opens it next is told it's there already.
    as("sam");
    expect((await channelOf(meetings.dispute)).posted).toMatchObject({ by: people.dana.name });
  });

  it("goes to its client's when it has no matter, and with no words is the link alone", async () => {
    const { id } = await channelOf(meetings.client);
    expect(await server("select client_id as client, matter_id as matter from public.channels where id = $1", [id])).toEqual([{ client: SEED.clients.bellhaven, matter: null }]);
    expect(await post(meetings.client)).toMatchObject({ ok: true });
    expect((await said(meetings.client)).map((m) => m.text)).toEqual([`Open the meeting (${link(meetings.client)})`]);
  });

  it("is posted once when the same one is sent twice, and calls nobody", async () => {
    const send = randomUUID();
    const told = () => server("select count(*) from public.notifications");
    const before = await told();
    expect([await post(meetings.ridgeway, "@channel have a look", send), await post(meetings.ridgeway, "@channel have a look", send)]).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await said(meetings.ridgeway)).toHaveLength(1);
    expect(await told()).toEqual(before);
    expect(await server("select 1 from public.channel_messages where strpos(body_text, $1) > 0 and jsonb_path_exists(body, '$.** ? (@.type == \"mention\")')", [meetings.ridgeway])).toEqual([]);
  });

  it("has no channel for a meeting that isn't filed, or that whoever asks can't open", async () => {
    const none = { ok: false, message: "This meeting's channel can't be found." };
    expect([await meetingChannel(meetings.unfiled), await post(meetings.unfiled)]).toEqual([none, none]);
    as("priya");
    expect([await meetingChannel(meetings.ridgeway), await post(meetings.ridgeway), await meetingChannel(randomUUID()), await meetingChannel("x")]).toEqual([none, none, none, none]);
  });

  it("posts no other link than the meeting's own", async () => {
    const count = async () => (await said("/meetings/")).length;
    const before = await count();
    for (const at of [link(meetings.client), `/meetings/${meetings.dispute}`, `javascript:alert(1)//meetings/${meetings.dispute}`, "https://spector.example/"]) expect(await post(meetings.dispute, "", randomUUID(), at)).toMatchObject({ ok: false });
    expect(await post(meetings.dispute, "x".repeat(4_001))).toMatchObject({ ok: false });
    expect(await count()).toBe(before);
  });

  it("says so when its event is private, or the channel is archived, where it's refused", async () => {
    const channel = await channelOf(meetings.private);
    expect(channel).toMatchObject({ canPost: true, onlyItsPeople: true });
    await server("update public.channels set archived_at = now() where id = $1", [channel.id]);
    try {
      expect(await channelOf(meetings.private)).toMatchObject({ archived: true, canPost: false });
      expect(await post(meetings.private)).toMatchObject({ ok: false });
      expect(await said(meetings.private)).toEqual([]);
    } finally {
      await server("update public.channels set archived_at = null where id = $1", [channel.id]);
    }
  });
});
