import { createHash } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * One missing item (client portal, slice 4): the firm asks someone at a client for one document or answer, on what a
 * matter is waiting for; they send it, or say why they can't; an attorney accepts it or sends it back. The seeded firm:
 * Dana can open everything; Sam, an attorney, is off the lease renewal (team-only); Priya is a paralegal on its team.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const { bellhaven, ridgeway } = SEED.clients;
const { leaseRenewal, contractDispute, ridgewayAcquisition } = SEED.matters;
const JORDAN = "jordan.pike@example.com";
const MARCUS = "marcus.hale@example.com";
const HERE = "marrow-lisle";
const sha = (word: string) => createHash("sha256").update(word).digest("hex");
const hash = (word: string) => `scrypt$16384$8$1$${createHash("sha256").update(word).digest("base64url")}$${word}`;

let pg: TestPg;
let db: SpectorDb;

interface Asked {
  id: string;
  part_id: string;
  person: string;
  been: boolean;
  shows: boolean;
  off: boolean;
  asked_by: string | null;
  state: string;
  opened_at: string | null;
  notes: { id: string; kind: string; body: string | null; by: string | null }[];
  files: { id: string; name: string; pages: number; checks: unknown[]; covers: string | null; record: string | null; already: boolean }[];
}
interface Theirs {
  id: string;
  what: string;
  example: string | null;
  from: string | null;
  to: string | null;
  state: string;
  open: boolean;
  matter: string;
  notes: { kind: string; body: string | null }[];
  files: { id: string; name: string; state: string; sent_at: string | null }[];
}

interface Way {
  request: string;
  address: string;
  token: string | null;
  name: string;
  email: string;
}

const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = async <T>(who: string, sql: string, params: unknown[] = []) =>
  db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    // Supabase's image adds its own hint to a permission error ("Grant the required privileges…"): that one is read by its code.
    (err: { hint?: string; code?: string }) => (err.code === "42501" && err.hint?.startsWith("Grant the required privileges") ? err.code : (err.hint ?? err.code)),
  );

const day = (offset: number) => one<string>("select ((now() at time zone w.timezone)::date + $2::integer)::text as v from public.workspaces w where w.id = $1", [firmId, offset]);
const invite = (by: string, client: string, name: string, email: string) =>
  as<{ access: string; token: string }>(by, "select public.portal_invite($1, $2, $3) as v", [client, name, email]);
/** As the server does: it asks first, then chooses a password with the link. */
async function join(token: string, email: string): Promise<string> {
  await one("select public.portal_link_passwords($1, $2, $3, null) as v", [HERE, token, email]);
  return (await one<{ session: string }>("select public.portal_join($1, $2, $3, $4) as v", [HERE, token, email, hash("first-password")])).session;
}
/** Signed in: added as it is, or with a new password. */
const useLink = (session: string, token: string, word?: string) =>
  one<{ added?: true; session?: string; error?: string }>("select public.portal_take_link($1, $2, $3, $4) as v", [HERE, session, token, word ? hash(word) : null]);
async function ask(by: string, access: string, over: Record<string, unknown> = {}, at: { matter?: string; part?: string | null } = {}) {
  const asked = { wants: "file", what: "Pay stubs", example: "Your name, the pay period and the gross pay", from: "2026-01-01", to: "2026-03-31", until: await day(14), ...over };
  return as<Way>(by, "select public.portal_ask($1, $2, $3, $4) as v", [
    at.matter ?? contractDispute,
    at.part ?? null,
    access,
    JSON.stringify(asked),
  ]);
}
/** To send someone who's been asked already. */
const way = (by: string, id: string) => as<Way>(by, "select public.portal_request_link($1) as v", [id]);
const partOf = (id: string) => one<string>("select part_id as v from public.portal_requests where id = $1", [id]);
const asked = async (by: string, id: string) => (await as<Asked[]>(by, "select public.portal_asked(array[$1::uuid]) as v", [await partOf(id)])).find((r) => r.id === id);
const theirs = (session: string, id: string, address = HERE) => one<Theirs | null>("select public.portal_request($1, $2, $3) as v", [address, session, id]);
const start = (session: string, id: string, file: string, name = `${file}.pdf`) =>
  one<{ id?: string; path?: string; error?: string; pages?: number; checks?: unknown[] }>("select public.portal_upload_start($1, $2, $3, $4, $5, 1000) as v", [HERE, session, id, name, sha(file)]);
const checked = (session: string, upload: string, pages: number | null = 2, checks: unknown[] = []) =>
  one<boolean>("select public.portal_upload_checked($1, $2, $3, $4, $5) as v", [HERE, session, upload, pages, JSON.stringify(checks)]);
const take = (session: string, upload: string) => one<string | null>("select public.portal_upload_remove($1, $2, $3) as v", [HERE, session, upload]);
const send = (session: string, id: string, kind: string, body: string | null = null, covers: Record<string, string> = {}) =>
  one<boolean>("select public.portal_request_send($1, $2, $3, $4, $5, $6) as v", [HERE, session, id, kind, body, JSON.stringify(covers)]);
/** A file put in and looked at. */
async function put(session: string, id: string, file: string, checks: unknown[] = []): Promise<string> {
  const up = await start(session, id, file);
  expect(await checked(session, up.id!, 2, checks)).toBe(true);
  return up.id!;
}
/** What was last said on a part's request, which the firm's page has when it's read. */
const lastSaid = (part: string) =>
  one<string | undefined>(
    "select n.id as v from public.portal_request_notes n join public.portal_requests r on r.id = n.request_id where r.part_id = $1 and r.state not in ('accepted', 'closed') order by n.at desc limit 1",
    [part],
  );
/** An attorney decides, on what their page showed: what's there now, unless `seen` says otherwise. */
async function review(by: string, part: string, to: "accepted" | "returned", note: string | null = null, seen?: string) {
  const saw = seen ?? (await lastSaid(part)) ?? "";
  return db.asMember(by, async (q) => {
    await q.query("select set_config('spector.portal_seen', $1, true)", [saw]);
    await q.query("update public.waiting_item_parts set review = $2, review_note = $3 where id = $1", [part, to, note]);
  });
}
const cancel = (by: string, part: string) =>
  as<string>(by, "update public.waiting_items set cancelled_at = now() where id = (select item_id from public.waiting_item_parts where id = $1) and cancelled_at is null returning id as v", [part]);
const turnOff = (by: string, access: string) => as(by, "select public.portal_turn_off($1) as v", [access]);
/** When it closes, on the firm's clock. */
const closes = (id: string) =>
  one<string>("select to_char(r.open_until at time zone w.timezone, 'YYYY-MM-DD HH24:MI') as v from public.portal_requests r join public.workspaces w on w.id = r.workspace_id where r.id = $1", [id]);
const part = (id: string) =>
  one<{ received: boolean; by: string | null; through: string | null; review: string }>(
    "select jsonb_build_object('received', received_at is not null, 'by', received_by, 'through', received_through, 'review', review) as v from public.waiting_item_parts where id = $1",
    [id],
  );
const notices = (who: string, request: string) =>
  pg.query<{ kind: string; detail: string; read: boolean }>(
    "select kind, detail, read_at is not null as read from public.notifications where user_id = $1 and portal_request_id = $2 order by created_at",
    [who, request],
  );

let jordan: { access: string; session: string };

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
  const link = await invite(dana, bellhaven, "Jordan Pike", JORDAN);
  jordan = { access: link.access, session: await join(link.token, JORDAN) };
}, 120_000);

describe("asking for one thing", () => {
  it("makes the matter wait for it, for the person asked and nobody else", async () => {
    const r = await ask(priya, jordan.access);
    expect(r).toMatchObject({ address: HERE, token: null, name: "Jordan Pike", email: JORDAN });
    // They sign in to it already, so passing it on again makes no link either.
    expect(await way(priya, r.request)).toEqual(r);
    const mine = (await asked(dana, r.request))!;
    expect(mine).toMatchObject({ person: "Jordan Pike", been: true, shows: true, asked_by: priya, state: "theirs", notes: [], files: [], opened_at: null });
    expect(
      await one("select jsonb_build_object('what', w.expected_result, 'from', w.counterparty, 'owner', w.owner_id, 'part', p.label) as v from public.waiting_items w join public.waiting_item_parts p on p.item_id = w.id where p.id = $1", [
        mine.part_id,
      ]),
    ).toEqual({ what: "Pay stubs", from: "Jordan Pike", owner: priya, part: "Pay stubs" });
    expect(await theirs(jordan.session, r.request)).toMatchObject({
      what: "Pay stubs",
      example: "Your name, the pay period and the gross pay",
      from: "2026-01-01",
      to: "2026-03-31",
      state: "theirs",
      open: true,
      matter: await one("select name as v from public.matters where id = $1", [contractDispute]),
    });
    const home = await one<{ requests: { id: string; what: string; sent_back: boolean }[] }>("select public.portal_home($1, $2) as v", [HERE, jordan.session]);
    expect(home.requests.map((x) => [x.id, x.what, x.sent_back])).toContainEqual([r.request, "Pay stubs", false]);
    // Someone else at the same client, with a sign-in of their own.
    const link = await invite(dana, bellhaven, "Marcus Hale", MARCUS);
    const marcus = await join(link.token, MARCUS);
    expect(await theirs(marcus, r.request)).toBeNull();
    expect(await start(marcus, r.request, "not-mine")).toEqual({ error: "gone" });
    expect(await send(marcus, r.request, "none")).toBe(false);
    expect(await theirs("f".repeat(64), r.request)).toBeNull();
  });

  it("can be for something the matter waits for already, once at a time", async () => {
    const item = await as<string>(
      dana,
      "insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, 'Bank statements', 'The client', current_date) returning id as v",
      [firmId, contractDispute],
    );
    const p = await as<string>(dana, "insert into public.waiting_item_parts (workspace_id, item_id, label) values ($1, $2, 'January') returning id as v", [firmId, item]);
    const r = await ask(dana, jordan.access, { what: "January's bank statement" }, { part: p });
    expect((await asked(dana, r.request))!.part_id).toBe(p);
    expect(await refusal(ask(dana, jordan.access, {}, { part: p }))).toBe("portal_request_asked");
    await as(dana, "select public.portal_request_close($1) as v", [r.request]);
    expect(await theirs(jordan.session, r.request)).toBeNull();
    // The matter still waits for it, and it can be asked for again.
    expect(await part(p)).toMatchObject({ received: false, review: "pending" });
    expect(await refusal(way(dana, r.request))).toBe("portal_request_done");
    const again = await ask(dana, jordan.access, {}, { part: p });
    expect((await asked(dana, again.request))!.state).toBe("theirs");
    expect(await asked(dana, r.request)).toBeUndefined();
    // Cancelled, nothing more is asked of them.
    await as(dana, "update public.waiting_items set cancelled_at = now() where id = $1 returning id as v", [item]);
    expect(await theirs(jordan.session, again.request)).toBeNull();
    expect(await refusal(ask(dana, jordan.access, {}, { part: p }))).toBe("portal_request_gone");
  });

  it("says what's missing from it", async () => {
    expect(await refusal(ask(dana, jordan.access, { what: " " }))).toBe("portal_request_what");
    expect(await refusal(ask(dana, jordan.access, { example: "x".repeat(601) }))).toBe("portal_request_example");
    expect(await refusal(ask(dana, jordan.access, { to: "" }))).toBe("portal_request_dates");
    expect(await refusal(ask(dana, jordan.access, { from: "2026-04-01" }))).toBe("portal_request_dates");
    expect(await refusal(ask(dana, jordan.access, { until: await day(0) }))).toBe("portal_request_until");
    expect(await refusal(ask(dana, jordan.access, { until: await day(91) }))).toBe("portal_request_until");
    expect(await refusal(ask(dana, jordan.access, {}, { matter: ridgewayAcquisition }))).toBe("portal_request_person");
  });

  it("is for whoever can open the matter; on one the client can't see there yet, a lawyer's asking lets them in", async () => {
    // Sam is off the lease renewal, and someone he let in can't see it.
    expect(await refusal(ask(sam, jordan.access, {}, { matter: leaseRenewal }))).toBe("portal_request_gone");
    const link = await invite(sam, bellhaven, "Rae Lind", "rae.lind@example.com");
    const rae = await join(link.token, "rae.lind@example.com");
    expect(await refusal(ask(priya, link.access, {}, { matter: leaseRenewal }))).toBe("portal_request_lawyer");
    const r = await ask(dana, link.access, {}, { matter: leaseRenewal });
    expect(r.token).toMatch(/^[0-9a-f]{64}$/);
    expect(await theirs(rae, r.request)).toBeNull();
    expect((await asked(dana, r.request))!).toMatchObject({ been: true, shows: false });
    expect(await asked(sam, r.request)).toBeUndefined();
    // Passed on again, a lawyer who can open the matter gets a new link, and the one before it stops working.
    expect(await refusal(way(sam, r.request))).toBe("portal_request_gone");
    expect(await refusal(way(priya, r.request))).toBe("portal_request_lawyer");
    const newer = await way(dana, r.request);
    expect(newer).toMatchObject({ request: r.request, address: HERE, token: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(newer.token).not.toBe(r.token);
    expect(await useLink(rae, r.token!)).toMatchObject({ error: expect.any(String) });
    // Sam knows her address, not Dana's matter: with a password only she knows, she sees both.
    expect(await useLink(rae, newer.token!)).toEqual({ error: "password" });
    const { session } = await useLink(rae, newer.token!, "her-own-password");
    expect((await theirs(session!, r.request))!.what).toBe("Pay stubs");
    expect(await theirs(rae, r.request)).toBeNull();
    // Someone who has never signed in for this client gets a link too, and only a lawyer makes one.
    const fresh = await invite(dana, bellhaven, "Ola Dunn", "ola.dunn@example.com");
    expect(await refusal(ask(priya, fresh.access))).toBe("portal_request_lawyer");
    expect((await ask(dana, fresh.access)).token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("never says that an address signs in for another client", async () => {
    // Jordan has an account through Bellhaven; at Ridgeway they're new.
    const link = await invite(dana, ridgeway, "Jordan Pike", JORDAN);
    const r = await ask(dana, link.access, {}, { matter: ridgewayAcquisition });
    expect(r.token).toMatch(/^[0-9a-f]{64}$/);
    expect((await asked(dana, r.request))!).toMatchObject({ been: false, shows: false });
    await turnOff(dana, link.access);
  });
});

describe("what they send", () => {
  let id: string;
  let its: string;
  beforeEach(async () => {
    id = (await ask(dana, jordan.access)).request;
    its = (await asked(dana, id))!.part_id;
  });

  it("is seen by the firm once it's sent, and waits for an attorney", async () => {
    const up = await start(jordan.session, id, "stub-jan", "../jan\u0007uary.pdf");
    expect(up.path).toBe(`${firmId}/${contractDispute}/${up.id}.pdf`);
    // Asked again before it got there: the same place. Not looked at yet, it can't be sent.
    expect((await start(jordan.session, id, "stub-jan")).id).toBe(up.id);
    expect(await send(jordan.session, id, "files")).toBe(false);
    expect(await checked(jordan.session, up.id!, 3, [{ kind: "unreadable", pages: [2] }])).toBe(true);
    // The answer to that never reached them: the same place, with what was found.
    expect(await start(jordan.session, id, "stub-jan")).toEqual({ id: up.id, pages: 3, checks: [{ kind: "unreadable", pages: [2] }] });
    expect((await asked(dana, id))!.files).toEqual([]);
    const listed = "select count(*)::integer as v from public.portal_uploads where request_id = $1";
    expect([await one<number>(listed, [id]), await as<number>(dana, listed, [id])]).toEqual([1, 0]);

    expect(await send(jordan.session, id, "files", " The last one is on its way. ", { [up.id!]: "part" })).toBe(true);
    expect(await part(its)).toEqual({ received: true, by: null, through: id, review: "pending" });
    const mine = (await asked(priya, id))!;
    expect(mine.state).toBe("sent");
    expect(mine.notes.map((n) => [n.kind, n.body, n.by])).toEqual([["files", "The last one is on its way.", null]]);
    expect(mine.files).toMatchObject([{ id: up.id, name: ".. jan uary.pdf", pages: 3, checks: [{ kind: "unreadable", pages: [2] }], covers: "part", record: null, already: false }]);
    expect((await notices(dana, id)).rows).toEqual([{ kind: "client_reply", detail: "Jordan Pike", read: false }]);
    // More of it can follow; nothing sent can be taken back while the firm looks, or sent twice.
    expect(await take(jordan.session, up.id!)).toBeNull();
    expect(await start(jordan.session, id, "stub-jan")).toEqual({ error: "copy" });
    await put(jordan.session, id, "stub-feb");
    expect(await send(jordan.session, id, "help", "Which ones?")).toBe(false);
    expect(await send(jordan.session, id, "files")).toBe(true);
    expect((await asked(dana, id))!.files).toHaveLength(2);
    // One notice, for the latest.
    expect((await notices(dana, id)).rows).toHaveLength(1);
  });

  it("is filed in the matter's Records once an attorney accepts it, in their name", async () => {
    const jan = await put(jordan.session, id, "accept-jan");
    const feb = await put(jordan.session, id, "accept-feb");
    // The firm has February already.
    const had = await as<string>(
      dana,
      `insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path) values ($1, $2, 'From the file.pdf', $3, 1000, 'application/pdf', '') returning id as v`,
      [firmId, contractDispute, sha("accept-feb")],
    );
    expect(await send(jordan.session, id, "files")).toBe(true);
    expect((await asked(dana, id))!.files.map((f) => [f.id, f.already, f.record])).toEqual([
      [jan, false, null],
      [feb, true, had],
    ]);
    expect(await refusal(review(priya, its, "accepted"))).toBe("42501");
    await review(sam, its, "accepted");
    expect((await asked(dana, id))!.files.map((f) => [f.id, f.already, f.record])).toEqual([
      [jan, false, jan],
      [feb, false, had],
    ]);
    const record = (
      await pg.query<Record<string, unknown>>(
        "select name, uploaded_by, status, storage_path, received_on::text from public.evidence_files where id = $1",
        [jan],
      )
    ).rows[0];
    expect(record).toEqual({ name: "accept-jan.pdf", uploaded_by: sam, status: "queued", storage_path: `${firmId}/${contractDispute}/${jan}.pdf`, received_on: await day(0) });
    expect((await theirs(jordan.session, id))!).toMatchObject({ state: "accepted", open: false });
    expect((await notices(dana, id)).rows.map((n) => n.read)).toEqual([true]);
    // Done, for both sides.
    expect(await start(jordan.session, id, "late")).toEqual({ error: "gone" });
    expect(await refusal(as(dana, "select public.portal_request_close($1) as v", [id]))).toBe("portal_request_done");
    await pg.query("update public.portal_requests set done_at = now() - interval '31 days' where id = $1", [id]);
    expect(await theirs(jordan.session, id)).toBeNull();
  });

  it("comes back with a reason, and one file is put right without the rest", async () => {
    const jan = await put(jordan.session, id, "back-jan");
    const feb = await put(jordan.session, id, "back-feb", [{ kind: "unreadable", pages: [1] }]);
    await send(jordan.session, id, "files");
    await pg.query("update public.portal_requests set open_until = now() + interval '1 hour' where id = $1", [id]);
    await review(dana, its, "returned", "February is too dark to read.");
    // A week at least, to the end of the day.
    expect(await closes(id)).toBe(`${await day(8)} 00:00`);
    expect(await part(its)).toEqual({ received: false, by: null, through: null, review: "returned" });
    const open = (await theirs(jordan.session, id))!;
    expect(open).toMatchObject({ state: "theirs", open: true });
    expect(open.notes.at(-1)).toMatchObject({ kind: "sent_back", body: "February is too dark to read." });
    // Nothing new, and nothing said: that isn't sending it.
    expect(await send(jordan.session, id, "files")).toBe(false);
    for (let i = 0; i < 2; i++) expect(await take(jordan.session, feb)).toBe(`${firmId}/${contractDispute}/${feb}.pdf`);
    const again = await put(jordan.session, id, "back-feb-again");
    expect(await send(jordan.session, id, "files")).toBe(true);
    expect((await asked(dana, id))!.files.map((f) => f.id)).toEqual([jan, again]);
    expect(await part(its)).toEqual({ received: true, by: null, through: id, review: "pending" });
    // Sent back once more, they may say why it's right as it is.
    await review(dana, its, "returned", "Is this all of it?");
    expect(await send(jordan.session, id, "files", "Yes, that's every page.")).toBe(true);
    expect((await asked(dana, id))!.state).toBe("sent");
  });

  it("can be that they don't have it, or want help: the matter goes on waiting, and the firm answers", async () => {
    expect(await send(jordan.session, id, "help", "  ")).toBe(false);
    expect(await send(jordan.session, id, "help", "Do you need the ones from my old job?")).toBe(true);
    expect((await asked(dana, id))!.state).toBe("help");
    expect(await part(its)).toMatchObject({ received: false, review: "pending" });
    expect(await refusal(as(dana, "select public.portal_request_reply($1, ' ') as v", [id]))).toBe("portal_request_words");
    await pg.query("update public.portal_requests set open_until = now() + interval '1 hour' where id = $1", [id]);
    await as(priya, "select public.portal_request_reply($1, 'Only the new job.') as v", [id]);
    expect(await closes(id)).toBe(`${await day(8)} 00:00`);
    expect((await theirs(jordan.session, id))!).toMatchObject({ state: "theirs", notes: [{ kind: "help" }, { kind: "reply", body: "Only the new job." }] });
    expect(await refusal(as(dana, "select public.portal_request_reply($1, 'And again') as v", [id]))).toBe("portal_request_moved");
    expect(await send(jordan.session, id, "none")).toBe(true);
    expect((await asked(dana, id))!.state).toBe("none");
    // They found it after all.
    await put(jordan.session, id, "found-it");
    expect(await send(jordan.session, id, "files")).toBe(true);
    expect(await refusal(as(dana, "select public.portal_request_close($1) as v", [id]))).toBe("portal_request_moved");
  });

  it("can be an answer in words, for a question", async () => {
    const q = (await ask(dana, jordan.access, { wants: "answer", what: "When did you start at Harbor?", from: "2026-01-01", to: "2026-01-02" })).request;
    expect((await theirs(jordan.session, q))!).toMatchObject({ from: null, to: null });
    expect(await start(jordan.session, q, "a-file")).toEqual({ error: "gone" });
    expect(await send(jordan.session, q, "files")).toBe(false);
    expect(await send(jordan.session, q, "answer", "")).toBe(false);
    expect(await send(jordan.session, id, "answer", "To the wrong one")).toBe(false);
    expect(await send(jordan.session, q, "answer", "March 2, 2024")).toBe(true);
    const mine = (await asked(dana, q))!;
    expect([mine.state, mine.notes[0]!.body]).toEqual(["sent", "March 2, 2024"]);
    await review(dana, mine.part_id, "accepted");
    expect((await asked(dana, q))!.state).toBe("accepted");
  });

  it("isn't wanted once it came some other way", async () => {
    await as(priya, "update public.waiting_item_parts set received_at = now(), received_note = 'By post' where id = $1 returning id as v", [its]);
    expect(await part(its)).toEqual({ received: true, by: priya, through: null, review: "pending" });
    expect(await theirs(jordan.session, id)).toBeNull();
    expect((await asked(dana, id))!.state).toBe("closed");
  });

  it("can be a file that couldn't be looked at, which says so, and twenty files at most", async () => {
    const up = await start(jordan.session, id, "unseen");
    expect(await checked(jordan.session, up.id!, null, [{ kind: "unchecked" }])).toBe(true);
    // Looked at once.
    expect(await checked(jordan.session, up.id!, 2)).toBe(false);
    for (let i = 1; i < 20; i++) await start(jordan.session, id, `many-${i}`);
    expect(await start(jordan.session, id, "many-20")).toEqual({ error: "many" });
    // Nothing goes while a file is still on its way.
    expect(await send(jordan.session, id, "files")).toBe(false);
    for (const f of (await theirs(jordan.session, id))!.files) if (f.state === "waiting") expect(await take(jordan.session, f.id)).not.toBeNull();
    expect(await send(jordan.session, id, "files")).toBe(true);
    expect((await asked(dana, id))!.files).toMatchObject([{ pages: null, checks: [{ kind: "unchecked" }] }]);
  });
});

describe("what an attorney decides on", () => {
  it("is what was in front of them: more sent since is looked at first", async () => {
    const { request } = await ask(dana, jordan.access);
    const its = await partOf(request);
    await put(jordan.session, request, "seen");
    await send(jordan.session, request, "files");
    const page = (await asked(sam, request))!;
    await put(jordan.session, request, "sent-since");
    await send(jordan.session, request, "files", "I found the other one.");
    const saw = page.notes.at(-1)!.id;
    expect(await refusal(review(sam, its, "accepted", null, saw))).toBe("portal_request_newer");
    expect(await refusal(review(sam, its, "returned", "Where's the other one?", saw))).toBe("portal_request_newer");
    // Or without saying what they saw, as nothing in the app does.
    expect(await refusal(as(sam, "update public.waiting_item_parts set review = 'accepted' where id = $1", [its]))).toBe("portal_request_newer");
    expect(await one("select count(*)::integer as v from public.evidence_files where sha256 = any($1)", [[sha("seen"), sha("sent-since")]])).toBe(0);
    await review(sam, its, "accepted", null, (await asked(sam, request))!.notes.at(-1)!.id);
    expect((await asked(dana, request))!.files.every((f) => f.record !== null)).toBe(true);
    // They've been told it's done: a page from before that can't send it back.
    expect(await refusal(review(dana, its, "returned", "One more thing."))).toBe("portal_request_done");
    expect((await theirs(jordan.session, request))!.state).toBe("accepted");
  });

  it("is still there once they don't have the portal any more, whoever turned it off", async () => {
    const link = await invite(dana, bellhaven, "Noor Hale", "noor.hale@example.com");
    const noor = await join(link.token, "noor.hale@example.com");
    const behind = (await ask(dana, link.access, {}, { matter: leaseRenewal })).request;
    const waiting = (await ask(dana, link.access)).request;
    const file = await put(noor, behind, "before-turned-off");
    await send(noor, behind, "files", "Here it is.");
    // Sam can open the client, and not the lease renewal.
    expect(await asked(sam, behind)).toBeUndefined();
    await turnOff(sam, link.access);
    expect(await theirs(noor, behind)).toBeNull();
    expect((await asked(dana, waiting))!.state).toBe("closed");
    expect((await asked(dana, behind))!).toMatchObject({ state: "sent", off: true, files: [{ id: file }], notes: [{ kind: "files", body: "Here it is." }] });
    await review(dana, await partOf(behind), "accepted");
    expect((await asked(dana, behind))!).toMatchObject({ state: "accepted", files: [{ record: file }] });
  });

  it("sent back when they don't have the portal, is asked of nobody; given it again, they're asked again", async () => {
    const email = "ivo.lind@example.com";
    const first = await invite(dana, bellhaven, "Ivo Lind", email);
    const ivo = await join(first.token, email);
    const [cut, other] = [(await ask(dana, first.access)).request, (await ask(dana, first.access)).request];
    for (const [i, id] of [cut, other].entries()) {
      await put(ivo, id, `ivo-${i}`);
      await send(ivo, id, "files");
    }
    await turnOff(dana, first.access);
    await review(dana, await partOf(cut), "returned", "It's cut off.");
    expect((await asked(dana, cut))!.state).toBe("closed");
    expect(await part(await partOf(cut))).toMatchObject({ received: false, review: "returned" });
    // Someone else can be asked for it now.
    expect(await refusal(ask(dana, jordan.access, {}, { part: await partOf(cut) }))).toBe("ok");
    const again = await invite(dana, bellhaven, "Ivo Lind", email);
    expect(again.access).not.toBe(first.access);
    const back = await join(again.token, email);
    expect((await asked(dana, other))!).toMatchObject({ state: "sent", off: false });
    await review(dana, await partOf(other), "returned", "It's cut off.");
    expect((await theirs(back, other))!).toMatchObject({ state: "theirs", open: true, notes: [{ kind: "files" }, { kind: "sent_back", body: "It's cut off." }] });
  });

  it("keeps what it's for from being cancelled, or deleted, until it's been looked at", async () => {
    const { request } = await ask(dana, jordan.access, { what: "Cancelled?" });
    const its = await partOf(request);
    await put(jordan.session, request, "not-lost");
    await send(jordan.session, request, "files");
    for (const who of [priya, dana]) expect(await refusal(cancel(who, its))).toBe("portal_request_sent");
    expect((await asked(dana, request))!.state).toBe("sent");
    // What the API would let a member do that the app doesn't.
    expect(await refusal(as(priya, "delete from public.waiting_item_parts where id = $1", [its]))).toBe("23503");
    expect(await refusal(as(priya, "delete from public.waiting_items where id = (select item_id from public.waiting_item_parts where id = $1)", [its]))).toBe("23503");
    await review(dana, its, "returned", "We don't need it after all.");
    expect(await refusal(cancel(priya, its))).toBe("ok");
    expect(await theirs(jordan.session, request)).toBeNull();
  });
});

describe("a request that's over", () => {
  it("runs out on the day the firm picked, says nothing after, and can be opened again", async () => {
    const id = (await ask(dana, jordan.access)).request;
    const up = await put(jordan.session, id, "too-late");
    await pg.query("update public.portal_requests set open_until = now() - interval '1 minute' where id = $1", [id]);
    expect(await theirs(jordan.session, id)).toBeNull();
    expect(await send(jordan.session, id, "files")).toBe(false);
    expect(await take(jordan.session, up)).toBeNull();
    const home = await one<{ requests: { id: string }[] }>("select public.portal_home($1, $2) as v", [HERE, jordan.session]);
    expect(home.requests.map((r) => r.id)).not.toContain(id);
    await as(priya, "select public.portal_request_until($1, $2) as v", [id, await day(3)]);
    expect((await theirs(jordan.session, id))!.files.map((f) => f.id)).toEqual([up]);
  });

  it("goes with their sign-in, and with whoever let them see the matter", async () => {
    const link = await invite(dana, bellhaven, "Lee Marsh", "lee.marsh@example.com");
    const lee = await join(link.token, "lee.marsh@example.com");
    const walled = (await ask(dana, link.access, {}, { matter: leaseRenewal })).request;
    const open = (await ask(dana, link.access)).request;
    expect([(await theirs(lee, walled))?.what, (await theirs(lee, open))?.what]).toEqual(["Pay stubs", "Pay stubs"]);
    // Dana is the firm's owner: only a wall she isn't on keeps her out.
    await pg.query("update public.matters set access = 'walled' where id = $1", [leaseRenewal]);
    await pg.query("update public.matter_team set role = 'lead' where matter_id = $1 and user_id = $2", [leaseRenewal, priya]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [leaseRenewal, dana]);
    expect([await theirs(lee, walled), (await theirs(lee, open))?.what]).toEqual([null, "Pay stubs"]);
    expect(await start(lee, walled, "through-the-wall")).toEqual({ error: "gone" });
    await turnOff(dana, link.access);
    expect(await theirs(lee, open)).toBeNull();
    expect((await asked(dana, open))!).toMatchObject({ state: "closed", off: true });
  });

  it("leaves no notice unread", async () => {
    const { request } = await ask(dana, jordan.access);
    await send(jordan.session, request, "help", "Which ones?");
    expect((await notices(dana, request)).rows.map((n) => n.read)).toEqual([false]);
    await as(priya, "select public.portal_request_close($1) as v", [request]);
    expect((await notices(dana, request)).rows.map((n) => n.read)).toEqual([true]);
  });
});

it("tells someone else when whoever asked can't open the matter any more", async () => {
  const id = (await ask(priya, jordan.access)).request;
  const p = (await asked(dana, id))!.part_id;
  await pg.query("update public.waiting_items w set backup_id = $2 from public.waiting_item_parts p where p.id = $1 and w.id = p.item_id", [p, sam]);
  await pg.query("update public.matters set access = 'walled' where id = $1", [contractDispute]);
  await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [contractDispute, priya]);
  await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [contractDispute, firmId, sam, dana]);
  const reads = await one<boolean>("select private.agreement_member_reads_matter($1, $2) as v", [dana, contractDispute]);
  await send(jordan.session, id, "none", "I never had it.");
  await pg.query("update public.matters set access = 'open' where id = $1", [contractDispute]);
  expect(reads).toBe(true);
  expect((await notices(priya, id)).rows).toEqual([]);
  expect((await notices(sam, id)).rows).toHaveLength(1);
});

it("tells nobody who turned their assignments off", async () => {
  const id = (await ask(priya, jordan.access)).request;
  await pg.query("insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, false)", [firmId, priya]);
  await send(jordan.session, id, "none");
  expect((await notices(priya, id)).rows).toEqual([]);
  await pg.query("delete from public.notification_preferences where user_id = $1", [priya]);
});

it("is on the firm's audit log behind the matter's wall, without what they said", async () => {
  const id = (await ask(dana, jordan.access, { what: "Tax return" })).request;
  await send(jordan.session, id, "help", "My accountant died in May.");
  await as(dana, "select public.portal_request_reply($1, 'Take your time.') as v", [id]);
  const lines = (
    await pg.query<{ summary: string; action: string }>("select action, summary from public.audit_events where detail ->> 'request' = $1 order by id", [id])
  ).rows;
  expect(lines).toEqual([
    { action: "portal.request_asked", summary: "Asked Jordan Pike for Tax return in the client portal" },
    { action: "portal.request_help", summary: "Jordan Pike asked for help with Tax return" },
    { action: "portal.request_reply", summary: "Answered Jordan Pike about Tax return" },
  ]);
});

it("isn't written by a member directly, or opened by one as the client", async () => {
  const id = (await ask(dana, jordan.access)).request;
  expect(await refusal(as(dana, "update public.portal_requests set state = 'accepted' where id = $1", [id]))).toBe("42501");
  expect(await refusal(as(dana, "insert into public.portal_request_notes (workspace_id, request_id, kind, body) values ($1, $2, 'answer', 'x')", [firmId, id]))).toBe("42501");
  expect(await refusal(as(dana, "delete from public.portal_uploads"))).toBe("42501");
  for (const call of [
    "select public.portal_request('marrow-lisle', repeat('a', 64), gen_random_uuid())",
    "select public.portal_request_send('marrow-lisle', repeat('a', 64), gen_random_uuid(), 'none', null)",
    "select public.portal_upload_start('marrow-lisle', repeat('a', 64), gen_random_uuid(), 'a', repeat('a', 64), 1)",
    "select private.portal_shows(null, null, null)",
  ])
    expect(await refusal(as(dana, call)), call).toBe("42501");
});

it("follows a merge to the client that's kept", async () => {
  const [kept, gone] = await Promise.all(
    ["Quill & Co", "Quill and Company"].map((name) =>
      one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firmId, name, dana]),
    ),
  );
  const matter = await one<string>("insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by) values ($1, $2, '7007.001', 'Quill lease', $3, $3) returning id as v", [firmId, gone, dana]);
  const first = await invite(dana, kept!, "Ana Quill", "ana.quill@example.com");
  const ana = await join(first.token, "ana.quill@example.com");
  const second = await invite(dana, gone!, "Ana Quill", "ana.quill@example.com");
  expect(await useLink(ana, second.token)).toEqual({ added: true });
  const id = (await ask(dana, second.access, {}, { matter })).request;
  expect((await theirs(ana, id))!.what).toBe("Pay stubs");
  expect(await as(dana, "select public.merge_records('client', $1, $2) as v", [kept, gone])).toMatchObject({ merged: true });
  expect((await theirs(ana, id))!.what).toBe("Pay stubs");
  expect((await asked(dana, id))!.state).toBe("theirs");
});
