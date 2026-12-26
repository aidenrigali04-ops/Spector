import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bodyText, type MentionPick } from "@spector/core/messages";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The records a message names, against the seeded firm: who may make a chip, who is told what it's called, what @
 * finds, and where each leads. Priya is outside the wall around Ridgeway.
 */

let db: SpectorDb | null = null;
const person = (id: string, name: string, role: string) => ({ userId: id, firmId: SEED.firmId, firmName: SEED.firmName, role, name, email: `${id}@example.com` });
const DANA = person(SEED.people.dana, "Dana Okafor", "owner");
const PRIYA = person(SEED.people.priya, "Priya Natarajan", "attorney");
let me: typeof DANA | null = DANA;
const as = async <T>(who: typeof DANA | null, fn: () => Promise<T>): Promise<T> => {
  const was = me;
  me = who;
  try {
    return await fn();
  } finally {
    me = was;
  }
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => me, requireMember: async () => me }));
vi.mock("@/lib/message-file-storage", () => ({ messageFileStore: () => ({}) }));

const { editMessage, postMessage, recordPreviews, scheduleMessage } = await import("./actions");
const { eventOnCalendar, findRecords } = await import("./chips");
const { exportMatter } = await import("./export");
const { messagesBefore } = await import("./history");
const { noticesSince } = await import("./notices");
const { draftsAndSent } = await import("./panels");
const { directMessages } = await import("./people");
const { openDirect } = await import("./people-actions");
const { search } = await import("./search");
const { earlierVersions } = await import("./versions");
const { POST } = await import("@/app/api/messages/records/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const { contractDispute: dispute, leaseRenewal: lease, ridgewayAcquisition: ridgeway } = SEED.matters;
/** The firm's clocks. */
const ZONE = "America/New_York";
let dir: string;
let general: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const one = async <T>(sql: string, params: unknown[] = []) => (await server<T>(sql, params))[0]!;
const got = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const pick = (kind: MentionPick["kind"], id: string, label: string): MentionPick => ({ id, label, kind });
const post = async (text: string, mentions: MentionPick[]) => got(await postMessage(general, { text, mentions }, randomUUID()));
/** A message as someone reads it. */
const read = async (id: string) => (await messagesBefore(general, null)).messages.find((m) => m.id === id)!;
const chipsIn = (body: unknown) => JSON.stringify(body).match(/"type":"record"/g)?.length ?? 0;
const RIDGEWAY = pick("matter", ridgeway, "Ridgeway acquisition review");
const DISPUTE = pick("matter", dispute, "Bellhaven contract dispute");

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-chips-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [SEED.firmId])).id;
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
});

describe("a chip", () => {
  it("is named only for those who may open its record, whatever its writer called it", async () => {
    const m = await post("Ready on @Ridgeway acquisition review and @Bellhaven contract dispute", [RIDGEWAY, DISPUTE]);
    expect(m.bodyText).toBe("Ready on [matter] and [matter]");
    expect(JSON.stringify(m.body)).not.toMatch(/Ridgeway|Bellhaven/);
    const named = (r: Awaited<ReturnType<typeof read>>) => (r.records ?? []).map((x) => x.title).sort();
    expect(named(m)).toEqual(["Bellhaven contract dispute", "Ridgeway acquisition review"]);
    expect(named(await as(PRIYA, () => read(m.id)))).toEqual(["Bellhaven contract dispute"]);
    // By the name it has now, as people are.
    await server("update public.matters set name = 'Bellhaven v. Coastline' where id = $1", [dispute]);
    try {
      expect(named(await read(m.id))).toEqual(["Bellhaven v. Coastline", "Ridgeway acquisition review"]);
    } finally {
      await server("update public.matters set name = 'Bellhaven contract dispute' where id = $1", [dispute]);
    }
  });

  it("is what's stored of every record that was picked, so no one reads the name of one that isn't open to them", async () => {
    // Picked before it was deleted, or closed to the writer: they can't open it now, and whoever can sees which it is.
    const hers = await as(PRIYA, () => post("On @Ridgeway acquisition review", [RIDGEWAY]));
    expect([chipsIn(hers.body), hers.bodyText, hers.records]).toEqual([1, "On [matter]", null]);
    expect((await read(hers.id)).records).toEqual([{ kind: "matter", id: ridgeway, title: "Ridgeway acquisition review" }]);
    const none = await post("@Nothing and @Wrong kind", [pick("matter", randomUUID(), "Nothing"), pick("client", ridgeway, "Wrong kind")]);
    expect([chipsIn(none.body), none.bodyText, none.records]).toEqual([2, "[matter] and [client]", null]);
    // Wherever in the message it is, and however many there are.
    const link = "https://court.example/x";
    const m = await post(`[@Ridgeway acquisition review](${link}), \`@Ridgeway acquisition review\``, [RIDGEWAY]);
    expect([chipsIn(m.body), m.bodyText]).toEqual([1, `[matter] (${link}), [matter]`]);
    expect(bodyText(m.body, m.records!)).toBe(`Ridgeway acquisition review (${link}), [matter]`);
    const many = Array.from({ length: 120 }, (_, n) => pick("matter", ridgeway, `Ridgeway ${n}`));
    const list = await post(many.map((p) => `@${p.label}`).join("\n"), many);
    expect([chipsIn(list.body), list.bodyText.includes("Ridgeway")]).toEqual([120, false]);
    const most = Array.from({ length: 501 }, () => RIDGEWAY);
    expect(await postMessage(general, { text: "On @Ridgeway acquisition review", mentions: most }, randomUUID())).toEqual({ ok: false, error: "A message can name up to 500 people and records." });
  });

  it("stays in a message that's edited after its record has closed to the writer", async () => {
    const LEASE = pick("matter", lease, "Bellhaven lease renewal");
    const m = await as(PRIYA, () => post("See @Bellhaven lease renewal", [LEASE]));
    expect(m.records).toEqual([{ kind: "matter", id: lease, title: "Bellhaven lease renewal" }]);
    await server("delete from public.matter_team where matter_id = $1 and user_id = $2", [lease, PRIYA.userId]);
    try {
      const { data } = (await as(PRIYA, () => editMessage(m.id, { text: "Do see @Bellhaven lease renewal, not @Ridgeway acquisition review", mentions: [LEASE, RIDGEWAY] }))) as { data: typeof m };
      expect([chipsIn(data.body), data.bodyText, data.records]).toEqual([2, "Do see [matter], not [matter]", null]);
      expect((await read(m.id)).records!.map((r) => r.title).sort()).toEqual(["Bellhaven lease renewal", "Ridgeway acquisition review"]);
      // What it said before is read the same way.
      expect(await as(PRIYA, () => earlierVersions(m.id))).toMatchObject([{ text: "See [matter]", records: null }]);
      expect(await earlierVersions(m.id)).toMatchObject([{ text: "See [matter]", records: [{ title: "Bellhaven lease renewal" }] }]);
    } finally {
      await server("insert into public.matter_team (workspace_id, matter_id, user_id, added_by) values ($1, $2, $3, $4)", [SEED.firmId, lease, PRIYA.userId, DANA.userId]);
    }
  });
});

describe("a client that was merged into another", () => {
  it("is that client to a chip, a card and a line, for those who may open it, and itself again once it's restored", async () => {
    const client = async (name: string) =>
      (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id", [SEED.firmId, name, DANA.userId])).id;
    const merge = (kept: string, gone: string) => db!.asMember(DANA.userId, (q) => q.query("select public.merge_records('client', $1, $2)", [kept, gone]));
    const [first, second, last] = [await client("Quarry Lane LLC"), await client("Quarry Lane"), await client("Quarry Lane Partners")];
    const FIRST = pick("client", first, "Quarry Lane LLC");
    const m = await post("Call @Quarry Lane LLC", [FIRST]);
    const href = `/clients/${first}`;
    const chip = async () => (await read(m.id)).records;
    const card = async () => await recordPreviews([href]);
    expect(await chip()).toEqual([{ kind: "client", id: first, title: "Quarry Lane LLC" }]);
    await merge(second, first);
    expect(await chip()).toEqual([{ kind: "client", id: first, title: "Quarry Lane", mergedInto: second }]);
    expect(await card()).toEqual([{ href, kind: "client", title: "Quarry Lane", detail: null, mergedInto: second }]);
    // One that was merged since, too.
    await merge(last, second);
    expect(await chip()).toEqual([{ kind: "client", id: first, title: "Quarry Lane Partners", mergedInto: last }]);
    const hits = await search("quarry partners", "messages", "newest");
    expect(hits.state === "found" && hits.found.messages.map((r) => [r.id, r.line.text])).toEqual([[m.id, "Call Quarry Lane Partners"]]);
    // A message written before the merge and sent after it keeps its chip.
    expect((await post("Still @Quarry Lane LLC", [FIRST])).records).toEqual([{ kind: "client", id: first, title: "Quarry Lane Partners", mergedInto: last }]);
    expect(await as(PRIYA, chip)).toEqual([{ kind: "client", id: first, title: "Quarry Lane Partners", mergedInto: last }]);
    const walled = await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, name, lead_id, access, created_by) values ($1, $2, 'Quarry Lane sale', $3, 'walled', $3) returning id",
      [SEED.firmId, last, DANA.userId],
    );
    expect([await as(PRIYA, chip), await as(PRIYA, card)]).toEqual([null, []]);
    expect(await chip()).toHaveLength(1);
    await server("update public.matters set deleted_at = now() where id = $1", [walled.id]);
    await db!.asMember(DANA.userId, (q) => q.query("update public.clients set deleted_at = null, deleted_by = null where id = $1", [first]));
    expect(await chip()).toEqual([{ kind: "client", id: first, title: "Quarry Lane LLC" }]);
    expect(await card()).toEqual([{ href, kind: "client", title: "Quarry Lane LLC", detail: null }]);
    // The one it went into, deleted by itself, leads nowhere.
    const [kept, gone] = [await client("Tern Point"), await client("Tern Point Marina")];
    const n = await post("And @Tern Point Marina", [pick("client", gone, "Tern Point Marina")]);
    await merge(kept, gone);
    await db!.asMember(DANA.userId, (q) => q.query("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [kept, DANA.userId]));
    expect((await read(n.id)).records).toBeNull();
  });
});

describe("a chip in a message's words", () => {
  const BOTH = [RIDGEWAY, DISPUTE];
  const said = "Exhibits for @Ridgeway acquisition review and @Bellhaven contract dispute";
  const mine = "Exhibits for Ridgeway acquisition review and Bellhaven contract dispute";
  const hers = "Exhibits for [matter] and Bellhaven contract dispute";

  it("is named for each reader in direct messages, notifications, search, and Drafts & sent", async () => {
    const from = (await as(PRIYA, () => noticesSince(null))).now;
    const direct = got(await openDirect([PRIYA.userId]));
    const dm = got(await postMessage(direct, { text: said, mentions: BOTH }, randomUUID()));
    const last = async () => (await directMessages()).find((d) => d.id === direct)!.last!.text;
    expect([await last(), await as(PRIYA, last)]).toEqual([mine, hers]);
    expect((await as(PRIYA, () => noticesSince(from))).notices.map((n) => [n.messageId, n.body])).toEqual([[dm.id, hers]]);
    const found = async () => {
      const r = await search("exhibits", "messages", "newest");
      return r.state === "found" ? r.found.messages.find((m) => m.id === dm.id)!.line.text : r.state;
    };
    expect([await found(), await as(PRIYA, found)]).toEqual([mine, hers]);
    got(await scheduleMessage(direct, { text: said, mentions: BOTH }, new Date(Date.now() + 3_600_000).toISOString()));
    const lists = await draftsAndSent();
    expect(lists.scheduled.map((s) => s.text)).toEqual([mine]);
    expect(lists.sent.find((s) => s.id === dm.id)!.text).toBe(mine);
  }, 60_000);

  it("beside something Spector doesn't make takes no list, search or export down with it", async () => {
    const direct = got(await openDirect([PRIYA.userId]));
    // As anyone in the firm can store one, with the database's own function.
    const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "record", attrs: { kind: "matter", id: dispute } }, { type: "record" }] }] };
    const id = (await one<{ id: string }>("insert into public.channel_messages (channel_id, workspace_id, author_id, body, body_text) values ($1, $2, $3, $4, 'zebra crossing') returning id", [direct, SEED.firmId, PRIYA.userId, JSON.stringify(body)])).id;
    expect((await directMessages()).find((d) => d.id === direct)!.last!.text).toBe("zebra crossing");
    const r = await search("zebra", "messages", "newest");
    expect(r.state === "found" && r.found.messages.map((m) => [m.id, m.line.text])).toEqual([[id, "zebra crossing"]]);
    await server("delete from public.channel_messages where id = $1", [id]);
  }, 60_000);

  it("is named in the line a reply shows of the message it answers", async () => {
    const first = await post(said, BOTH);
    const reply = got(await postMessage(general, { text: "Filed", mentions: [] }, randomUUID(), [], { to: first.id, alsoInChannel: true }));
    const line = async () => {
      const { parentText, parentChips } = await read(reply.id);
      return [parentText, parentChips && bodyText(parentChips.body, parentChips.records ?? [])];
    };
    expect([await line(), await as(PRIYA, line)]).toEqual([["Exhibits for [matter] and [matter]", mine], ["Exhibits for [matter] and [matter]", hers]]);
    const plain = await post("No chips here", []);
    const answer = got(await postMessage(general, { text: "None", mentions: [] }, randomUUID(), [], { to: plain.id, alsoInChannel: true }));
    expect(await read(answer.id)).toMatchObject({ parentText: "No chips here", parentChips: null });
  }, 60_000);

  it("is named in an export as whoever exports it may read it", async () => {
    const { id: channel } = await one<{ id: string }>("select id from public.channels where matter_id = $1", [dispute]);
    const m = got(await postMessage(channel, { text: said, mentions: BOTH }, randomUUID()));
    got(await editMessage(m.id, { text: `${said}, in order`, mentions: BOTH }));
    const exported = async () => {
      const file = await exportMatter(dispute);
      if (!file.ok) throw new Error(file.error);
      const zip = unzipSync(new Uint8Array(await new Response(file.zip).arrayBuffer()));
      const data = JSON.parse(strFromU8(zip["messages.json"]!)) as { messages: { id: string; text: string; earlier: { text: string }[] }[] };
      return { page: strFromU8(zip["transcript.html"]!), message: data.messages.find((x) => x.id === m.id)! };
    };
    const dana = await exported();
    expect([dana.message.text, dana.message.earlier[0]!.text]).toEqual([`${mine}, in order`, mine]);
    expect(dana.page).toContain(`${mine}, in order`);
    // An admin who can open this matter, and not the other.
    await server("update public.workspace_members set role = 'admin' where user_id = $1", [PRIYA.userId]);
    try {
      const priya = await as({ ...PRIYA, role: "admin" }, exported);
      expect([priya.message.text, priya.message.earlier[0]!.text]).toEqual([`${hers}, in order`, hers]);
      expect(priya.page).toContain(`${hers}, in order`);
      expect(JSON.stringify(priya)).not.toContain("Ridgeway");
    } finally {
      await server("update public.workspace_members set role = 'attorney' where user_id = $1", [PRIYA.userId]);
    }
  }, 60_000);
});

describe("a card", () => {
  it("is there for each kind of record, for those who may open it", async () => {
    const event = await one<{ id: string }>("select id from public.events where title = 'Call with Ridgeway''s CFO'");
    const invoice = await one<{ id: string; number: string }>("select id, number from public.invoices where matter_id = $1 and number is not null order by number limit 1", [ridgeway]);
    const meeting = await one<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone)
       values ($1, 'Ridgeway closing call', $2, $3, $3, '2027-01-04T15:00:00Z', '2027-01-04T15:30:00Z', 'America/New_York') returning id`,
      [SEED.firmId, ridgeway, DANA.userId],
    );
    const paths = {
      client: `/clients/${SEED.clients.ridgeway}`,
      matter: `/matters/${ridgeway}`,
      document: "/docs/5eed0000-0000-4000-8000-0000000d0c05",
      event: `/calendar?event=${event.id}`,
      invoice: `/invoices/${invoice.id}`,
      meeting: `/meetings/${meeting.id}`,
    };
    const hrefs = Object.values(paths);
    const cards = await recordPreviews(hrefs);
    expect(cards.map((c) => [c.kind, c.href, c.title])).toEqual([
      ["client", paths.client, "Ridgeway Holdings LLC"],
      ["matter", paths.matter, "Ridgeway acquisition review"],
      ["document", paths.document, "Due diligence request list"],
      ["event", paths.event, "Call with Ridgeway's CFO"],
      ["invoice", paths.invoice, `Invoice ${invoice.number}`],
      ["meeting", paths.meeting, "Ridgeway closing call"],
    ]);
    const [, , filed, when, billed, met] = cards.map((c) => c.detail);
    expect(filed).toContain("Ridgeway");
    expect(when).toMatch(/^Monday, \w+ \d+(, \d{4})? · 11 – 11:45 AM$/);
    expect(billed).toMatch(/^Ridgeway Holdings LLC · \$[\d,.]+ · /);
    expect(met).toMatch(/^Monday, January 4(, 2027)? · 10 – 10:30 AM$/);
    // Called off: its card says so.
    await db!.asMember(DANA.userId, (q) => q.query("update public.meeting_sessions set state = 'canceled' where id = $1", [meeting.id]));
    expect((await recordPreviews([paths.meeting]))[0]!.detail).toMatch(/ · 10 – 10:30 AM · Canceled$/);
    expect(await as(PRIYA, () => recordPreviews(hrefs))).toEqual([]);
    expect(await as(null, () => recordPreviews(hrefs))).toEqual([]);
  });
});

describe("what @ finds", () => {
  const names = (found: Awaited<ReturnType<typeof findRecords>>) => found.map((f) => `${f.kind}: ${f.title}`);

  it("is clients, matters, documents and events by name, a few of each, that whoever types may open", async () => {
    const found = names(await findRecords("ridgeway"));
    expect(found.slice(0, 2)).toEqual(["client: Ridgeway Holdings LLC", "matter: Ridgeway acquisition review"]);
    expect(found.filter((f) => f.startsWith("event: "))).toHaveLength(5);
    expect(names(await findRecords("due diligence request"))).toEqual(["document: Due diligence request list"]);
    expect(await as(PRIYA, () => findRecords("ridgeway"))).toEqual([]);
    expect(await as(PRIYA, () => findRecords("due diligence request"))).toEqual([]);
    expect(await findRecords("  ")).toEqual([]);
    expect(await findRecords("%")).toEqual([]);
  });

  it("puts events that are coming up first, and one that repeats once, by how it repeats", async () => {
    const [series, ...more] = await findRecords("week in review");
    expect(more).toEqual([]);
    expect(series).toMatchObject({ kind: "event", title: "Bellhaven: week in review", detail: expect.stringMatching(/^Weekly on Friday/) });
    const at = (id: string) =>
      one<{ over: boolean; at: number }>(
        `select coalesce(ends_at, end_date::timestamp at time zone '${ZONE}') <= now() as over,
                extract(epoch from coalesce(starts_at, start_date::timestamp at time zone '${ZONE}'))::float8 as at from public.events where id = $1`,
        [id],
      );
    const events = await Promise.all((await findRecords("ridgeway")).filter((f) => f.kind === "event").map((f) => at(f.id)));
    const coming = events.filter((e) => !e.over).map((e) => e.at);
    expect(coming).toEqual([...coming].sort((a, b) => a - b));
    expect(events.findIndex((e) => e.over)).toBe(coming.length < events.length ? coming.length : -1);
  });

  it("is asked for by a signed-in member, and never in an address", async () => {
    const ask = async (body: unknown) => {
      const res = await POST(new Request("http://localhost/api/messages/records", { method: "POST", body: JSON.stringify(body) }));
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      return { status: res.status, said: (await res.json()) as { found?: { title: string }[] } };
    };
    expect(await ask({ q: "due diligence request" })).toMatchObject({ status: 200, said: { found: [{ title: "Due diligence request list" }] } });
    for (const bad of [{}, null, { q: 5 }, { q: "x".repeat(81) }]) expect((await ask(bad)).status).toBe(400);
    expect((await as(null, () => ask({ q: "due" }))).status).toBe(401);
    const was = db;
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    db = null;
    try {
      expect((await ask({ q: "due" })).status).toBe(500);
    } finally {
      db = was;
      logged.mockRestore();
    }
  });
});

describe("an event's chip leads to the calendar", () => {
  const dayOf = (id: string) => one<{ day: string }>(`select to_char(starts_at at time zone '${ZONE}', 'YYYY-MM-DD') as day from public.events where id = $1`, [id]);

  it("on its day, for those who may open it", async () => {
    const { id } = await one<{ id: string }>("select id from public.events where title = 'Call with Ridgeway''s CFO'");
    expect(await eventOnCalendar(id)).toBe(`/calendar?date=${(await dayOf(id)).day}&event=${id}`);
    expect(await as(PRIYA, () => eventOnCalendar(id))).toBeNull();
    expect(await eventOnCalendar(randomUUID())).toBeNull();
  });

  it("on its next day when it repeats", async () => {
    const { id } = await one<{ id: string }>("select id from public.events where title = 'Bellhaven: week in review' and recurrence is not null");
    const to = new URL((await eventOnCalendar(id))!, "http://localhost");
    expect(to.searchParams.get("event")).toBe(id);
    const at = new Date(to.searchParams.get("at")!);
    expect(at.getTime()).toBeGreaterThan(Date.now() - 30 * 60_000);
    expect(at.getTime()).toBeLessThan(Date.now() + 15 * 86_400_000);
    expect(new Date(`${to.searchParams.get("date")}T12:00:00Z`).getUTCDay()).toBe(5);
  });
});
