import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Meetings redesign, R4: a client sees a meeting in the portal once someone at the firm shows it, under a name written
 * for them, with its recaps (portal updates). The seeded firm: Dana can open everything; Sam, an attorney, is off the
 * lease renewal (team-only); Priya is a paralegal, walled off from the Ridgeway acquisition.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const { bellhaven, ridgeway } = SEED.clients;
const { leaseRenewal, contractDispute, ridgewayAcquisition } = SEED.matters;
const HERE = "marrow-lisle";
const hash = (word: string) => `scrypt$16384$8$1$${createHash("sha256").update(word).digest("base64url")}$${word}`;

let pg: TestPg;
let db: SpectorDb;

interface Shown {
  id: string;
  title: string;
  client_id: string;
  matter: { id: string; name: string } | null;
  starts_at: string;
  state: string;
  medium: string | null;
  with: string;
  video_url: string | null;
  location: string | null;
  recaps: { id: string; body: string; seen: boolean; by: string }[];
  requests: string[];
}

const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = async <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
/** Why it was refused: our own word for it, or Postgres's code. Supabase's image adds a hint of its own to the code. */
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { hint?: string; code?: string }) => (/^[a-z_]+$/.test(err.hint ?? "") ? err.hint : err.code),
  );

/** Someone at a client, signed in to the portal with a link from `by`. */
async function signIn(by: string, client: string, email: string): Promise<string> {
  const { token } = await as<{ token: string }>(by, "select public.portal_invite($1, $2, $3) as v", [client, "Jordan Pike", email]);
  await one("select public.portal_link_passwords($1, $2, $3, null) as v", [HERE, token, email]);
  return (await one<{ session: string }>("select public.portal_join($1, $2, $3, $4) as v", [HERE, token, email, hash(`word for ${email}`)])).session;
}
const shown = (session: string | null, address = HERE) => one<Shown[] | null>("select public.portal_meetings($1, $2) as v", [address, session]);
const titles = async (session: string) => (await shown(session))!.map((m) => m.title);

const meeting = (by: string, title: string, at: { client?: string | null; matter?: string | null }, day = "2026-12-18") =>
  as<string>(
    by,
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone)
     values ($1, $2, $3, $4, $5, $5, ($6 || 'T15:00:00Z')::timestamptz, ($6 || 'T15:30:00Z')::timestamptz, 'America/New_York') returning id as v`,
    [firmId, title, at.client ?? null, at.matter ?? null, by, day],
  );
const share = (by: string, id: string, title: string) =>
  as<string>(by, "insert into public.meeting_shares (workspace_id, meeting_id, title, shared_by) values ($1, $2, $3, $4) returning id as v", [firmId, id, title, by]);
const update = (by: string, at: { client: string; matter: string | null }, body: string, status = "sent", channel = "portal") =>
  as<string>(by, "insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, $4, $5, $6) returning id as v", [
    firmId,
    at.client,
    at.matter,
    channel,
    body,
    status,
  ]);
const tie = (by: string, id: string, to: string) =>
  as<string>(by, "insert into public.meeting_recaps (update_id, workspace_id, meeting_id) values ($1, $2, $3) returning update_id as v", [to, firmId, id]);
const live = (id: string) =>
  one<{ ended: boolean; by: string | null } | undefined>(
    "select jsonb_build_object('ended', ended_at is not null, 'by', ended_by) as v from public.meeting_shares where meeting_id = $1 order by shared_at desc, id limit 1",
    [id],
  );
const logged = (id: string) =>
  pg.query<{ action: string; matter: string | null }>("select action, matter_id as matter from public.audit_events where target_type = 'meeting' and target_id = $1 order by id", [id]).then((r) => r.rows);

let jordan: string;
let rosa: string;

beforeAll(async () => {
  pg = await createTestDb();
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await pg.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
    [firmId, HERE, dana],
  );
  jordan = await signIn(dana, bellhaven, "jordan.pike@example.com");
  rosa = await signIn(dana, ridgeway, "rosa.lind@example.com");
}, 120_000);

describe("showing a client a meeting", () => {
  it("shows its name for them, when it is and who runs it, and nothing the firm wrote", async () => {
    const id = await meeting(dana, "Settlement: their weak points", { matter: contractDispute });
    await as(dana, "insert into public.meeting_notes (workspace_id, session_id, author_id, body, visibility) values ($1, $2, $3, 'Floor is 240k', 'matter') returning id as v", [firmId, id, dana]);
    expect(await shown(jordan)).toEqual([]);
    const s = await share(dana, id, "Settlement strategy call");
    const all = await shown(jordan);
    expect(all).toHaveLength(1);
    expect(all![0]).toMatchObject({ id: s, title: "Settlement strategy call", client_id: bellhaven, matter: { id: contractDispute }, state: "scheduled", with: "Dana Okafor", recaps: [], requests: [] });
    expect(JSON.stringify(all)).not.toMatch(/weak points|240k/);
    // Nobody signed in, another firm's address, another client.
    expect(await shown(null)).toBeNull();
    expect(await shown("0".repeat(64))).toBeNull();
    expect(await shown(jordan, "northgate")).toBeNull();
    expect(await titles(rosa)).toEqual([]);
    // It follows the meeting: moved, then canceled.
    await as(dana, "update public.meeting_sessions set starts_at = '2026-12-19T16:00:00Z', ends_at = '2026-12-19T16:30:00Z' where id = $1 returning id as v", [id]);
    expect(new Date((await shown(jordan))![0]!.starts_at).toISOString()).toBe("2026-12-19T16:00:00.000Z");
    await as(dana, "update public.meeting_sessions set state = 'canceled' where id = $1 returning id as v", [id]);
    expect((await shown(jordan))![0]!.state).toBe("canceled");
    // Taken out again: gone, and it stays ended.
    await as(dana, "update public.meeting_shares set ended_at = now() where id = $1 returning id as v", [s]);
    expect(await shown(jordan)).toEqual([]);
    expect(await live(id)).toEqual({ ended: true, by: dana });
    expect(await refusal(as(dana, "update public.meeting_shares set title = 'Again' where id = $1 returning id as v", [s]))).toBe("meeting_share_ended");
    expect(await logged(id)).toEqual([
      { action: "meeting.shared", matter: contractDispute },
      { action: "meeting.unshared", matter: contractDispute },
    ]);
    // Shared again, under a new name.
    await share(dana, id, "Strategy call");
    expect(await titles(jordan)).toEqual(["Strategy call"]);
    expect(await refusal(share(dana, id, "Twice"))).toBe("23505");
    await as(dana, "update public.meeting_shares set ended_at = now() where meeting_id = $1 and ended_at is null returning id as v", [id]);
  });

  it("is for someone who can open the meeting, once it's filed", async () => {
    const lease = await meeting(dana, "Lease call", { matter: leaseRenewal });
    const deal = await meeting(dana, "Deal call", { matter: ridgewayAcquisition });
    const loose = await meeting(sam, "Not filed yet", {});
    // Sam is off the lease renewal, Priya is walled off from the acquisition.
    expect(await refusal(share(sam, lease, "Lease call"))).toBe("42501");
    expect(await refusal(share(priya, deal, "Deal call"))).toBe("42501");
    expect(await refusal(share(sam, loose, "A call"))).toBe("meeting_share_unfiled");
    // Nor in someone else's name.
    expect(await refusal(as(sam, "insert into public.meeting_shares (workspace_id, meeting_id, title, shared_by) values ($1, $2, 'x', $3) returning id as v", [firmId, await meeting(sam, "His", { client: bellhaven }), dana]))).toBe("42501");
    await share(dana, lease, "Lease call");
    expect(await as(sam, "select count(*)::int as v from public.meeting_shares where meeting_id = $1", [lease])).toBe(0);
    expect(await as(priya, "select count(*)::int as v from public.meeting_shares where meeting_id = $1", [lease])).toBe(1);
    expect(await titles(jordan)).toEqual(["Lease call"]);
    // A client's account and a visitor read neither table.
    for (const t of ["meeting_shares", "meeting_recaps"]) expect(await one("select has_table_privilege('anon', $1, 'select') as v", [`public.${t}`])).toBe(false);
    expect(await refusal(as(dana, "select public.portal_meetings($1, $2) as v", [HERE, jordan]))).toBe("42501");
    expect(await refusal(as(dana, "delete from public.meeting_shares where meeting_id = $1 returning id as v", [lease]))).toBe("42501");
    await as(dana, "update public.meeting_shares set ended_at = now() where meeting_id = $1 and ended_at is null returning id as v", [lease]);
  });

  it("shows only what whoever gave them the portal can open", async () => {
    const lena = await signIn(sam, bellhaven, "lena.ortiz@example.com");
    const [lease, dispute] = [await meeting(dana, "a", { matter: leaseRenewal }), await meeting(dana, "b", { matter: contractDispute })];
    await share(dana, lease, "The lease");
    await share(dana, dispute, "The dispute");
    expect((await titles(jordan)).sort()).toEqual(["The dispute", "The lease"]);
    // Sam's link shows nothing of the matter Sam is off.
    expect(await titles(lena)).toEqual(["The dispute"]);
    await as(dana, "update public.meeting_shares set ended_at = now() where ended_at is null returning id as v");
  });

  it("shows how to join only when they said so", async () => {
    const event = await as<string>(
      dana,
      `insert into public.events (workspace_id, kind, title, starts_at, ends_at, time_zone, organizer_id, created_by, client_id, matter_id, video_url, location)
       values ($1, 'meeting', 'Prep', '2027-01-04T15:00:00Z', '2027-01-04T15:30:00Z', 'America/New_York', $2, $2, $3, $4, 'https://acme.zoom.us/j/123', 'Room 4') returning id as v`,
      [firmId, dana, bellhaven, contractDispute],
    );
    const id = await as<string>(dana, "select public.meeting_for_event($1, null) as v", [event]);
    await share(dana, id, "Prep call");
    expect((await shown(jordan))![0]).toMatchObject({ video_url: "https://acme.zoom.us/j/123", location: "Room 4" });
    await as(dana, "update public.meeting_shares set with_place = false where meeting_id = $1 returning id as v", [id]);
    expect((await shown(jordan))![0]).toMatchObject({ video_url: null, location: null });
    await as(dana, "update public.meeting_shares set ended_at = now() where ended_at is null returning id as v");
  });
});

describe("a recap", () => {
  it("is an update of the meeting's client and matter, by whoever ties it, once the meeting is in the portal", async () => {
    const id = await meeting(dana, "Call", { matter: contractDispute });
    const at = { client: bellhaven, matter: contractDispute };
    const first = await update(dana, at, "We'll hold at $240k.");
    expect(await refusal(tie(dana, id, first))).toBe("meeting_recap_elsewhere");
    await share(dana, id, "Strategy call");
    await tie(dana, id, first);
    expect((await shown(jordan))![0]!.recaps).toMatchObject([{ id: first, body: "We'll hold at $240k.", seen: false, by: "Dana Okafor" }]);
    // Another matter's, another client's, one by email, one a colleague wrote.
    expect(await refusal(tie(dana, id, await update(dana, { client: bellhaven, matter: leaseRenewal }, "x")))).toBe("meeting_recap_elsewhere");
    expect(await refusal(tie(dana, id, await update(dana, { client: ridgeway, matter: null }, "x")))).toBe("meeting_recap_elsewhere");
    expect(await refusal(tie(dana, id, await update(dana, at, "x", "sent", "email")))).toBe("meeting_recap_elsewhere");
    expect(await refusal(tie(dana, id, await update(sam, at, "x")))).toBe("meeting_recap_elsewhere");
    // Held for an attorney: tied, and shown once it's approved. The latest comes first.
    const held = await update(priya, at, "Mediation is Jan 14.", "held");
    await tie(priya, id, held);
    expect((await shown(jordan))![0]!.recaps).toHaveLength(1);
    await as(sam, "update public.client_updates set status = 'sent' where id = $1 returning id as v", [held]);
    expect((await shown(jordan))![0]!.recaps.map((r) => r.id)).toEqual([held, first]);
    // Read, as any update is.
    await one("select public.portal_seen($1, $2, array[$3::uuid]) as v", [HERE, jordan, first]);
    expect((await shown(jordan))![0]!.recaps.map((r) => r.seen)).toEqual([false, true]);
    expect(await refusal(as(dana, "update public.meeting_recaps set meeting_id = meeting_id returning update_id as v"))).toBe("42501");
    await as(dana, "update public.meeting_shares set ended_at = now() where ended_at is null returning id as v");
  });
});

describe("where the meeting is filed", () => {
  it("leaves a recap with the matter it was about when the meeting is shared again on another", async () => {
    const id = await meeting(dana, "Call", { matter: leaseRenewal });
    await share(dana, id, "The lease");
    const about = await update(dana, { client: bellhaven, matter: leaseRenewal }, "About the lease.");
    await tie(dana, id, about);
    await as(dana, "update public.meeting_sessions set matter_id = $2 where id = $1 returning id as v", [id, contractDispute]);
    await share(dana, id, "The dispute");
    expect(await shown(jordan)).toMatchObject([{ title: "The dispute", recaps: [] }]);
    await as(dana, "update public.meeting_shares set ended_at = now() where ended_at is null returning id as v");
  });

  it("ends when its event is emptied from the trash before it happened, and stays when it had", async () => {
    const add = (day: string) =>
      as<string>(
        dana,
        `insert into public.events (workspace_id, kind, title, starts_at, ends_at, time_zone, organizer_id, created_by, matter_id)
         values ($1, 'meeting', 'x', ($2 || 'T15:00:00Z')::timestamptz, ($2 || 'T15:30:00Z')::timestamptz, 'America/New_York', $3, $3, $4) returning id as v`,
        [firmId, day, dana, contractDispute],
      );
    const [ahead, past] = [await add("2099-01-05"), await add("2026-12-01")];
    const of = (e: string) => as<string>(dana, "select public.meeting_for_event($1, null) as v", [e]);
    const [a, p] = [await of(ahead), await of(past)];
    await share(dana, a, "Ahead");
    await share(dana, p, "Past");
    await pg.query("delete from public.events where id = any($1::uuid[])", [[ahead, past]]);
    expect(await titles(jordan)).toEqual(["Past"]);
    expect(await live(a)).toEqual({ ended: true, by: null });
    expect((await logged(a)).map((e) => e.action)).toEqual(["meeting.shared", "meeting.unshared"]);
    await as(dana, "update public.meeting_shares set ended_at = now() where ended_at is null returning id as v");
  });

  it("ends with the matter it was on, logged there, and says nothing to the next client", async () => {
    const id = await meeting(dana, "Call", { matter: leaseRenewal });
    await share(dana, id, "A call");
    await as(dana, "update public.meeting_sessions set matter_id = $2, client_id = $3 where id = $1 returning id as v", [id, ridgewayAcquisition, ridgeway]);
    expect(await live(id)).toEqual({ ended: true, by: null });
    expect(await titles(jordan)).toEqual([]);
    expect(await titles(rosa)).toEqual([]);
    expect(await logged(id)).toEqual([
      { action: "meeting.shared", matter: leaseRenewal },
      { action: "meeting.unshared", matter: leaseRenewal },
    ]);
  });

  it("stays when its client is merged, recap and all", async () => {
    const [kept, gone] = [
      await one<string>("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Hollis Freight', 'organization', $2) returning id as v", [firmId, dana]),
      await one<string>("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Hollis Freight Inc', 'organization', $2) returning id as v", [firmId, dana]),
    ];
    const mara = await signIn(dana, gone, "mara.hollis@example.com");
    const id = await meeting(dana, "Call", { client: gone });
    await share(dana, id, "Kickoff");
    await tie(dana, id, await update(dana, { client: gone, matter: null }, "Good to meet you."));
    expect(await as(dana, "select public.merge_records('client', $1, $2) as v", [kept, gone])).toMatchObject({ merged: true });
    const after = await shown(mara);
    expect(after).toMatchObject([{ title: "Kickoff", client_id: kept }]);
    expect(after![0]!.recaps.map((r) => r.body)).toEqual(["Good to meet you."]);
  });
});
