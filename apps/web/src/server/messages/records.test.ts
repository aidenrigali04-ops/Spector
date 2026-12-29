import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Messages as the firm's records: earlier versions, legal holds, how long messages are kept, exports and upkeep. */

let db: SpectorDb | null = null;
const person = (id: string, name: string, role: string) => ({ userId: id, firmId: SEED.firmId, firmName: "Northgate Legal", role, name, email: `${id}@example.com` });
const DANA = person(SEED.people.dana, "Dana Okafor", "owner");
const SAM = person(SEED.people.sam, "Sam Reyes", "attorney");
const PRIYA = person(SEED.people.priya, "Priya Natarajan", "attorney");
let me = DANA;
const as = async <T>(who: typeof DANA, fn: () => Promise<T>): Promise<T> => {
  const was = me;
  me = who;
  try {
    return await fn();
  } finally {
    me = was;
  }
};
/** What's in storage. */
const stored = new Map<string, Uint8Array>();
let storageDown = false;
const store = {
  signUpload: async () => "",
  signRead: async () => "",
  arrived: async (path: string) => (stored.has(path) ? { size: null, mime: null } : null),
  read: async (path: string) => {
    if (!stored.has(path)) throw new Error("not there");
    return stored.get(path)!;
  },
  remove: async (paths: string[]) => {
    if (storageDown) throw new Error("storage is down");
    for (const p of paths) stored.delete(p);
  },
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/server", () => ({ after: () => undefined, connection: async () => undefined }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => me, requireMember: async () => me }));
vi.mock("@/lib/message-file-storage", async (real) => ({ ...(await real<object>()), messageFileStore: () => store }));

const { deleteMessage, editMessage, pin, postMessage, react, setTopic, startUploads } = await import("./actions");
const { joinChannel, removePerson } = await import("./channel-actions");
const { channelView } = await import("./channel");
const { loadMatterRecords, loadVersions, placeHold, previewLimit, releaseHold, setLimit } = await import("./records-actions");
const { activeHolds } = await import("./holds");
const { messageLimits } = await import("./retention");
const { exportPath } = await import("./export");
const { tidy } = await import("./upkeep");
const { POST } = await import("@/app/api/messages/export/[matter]/route");
const { deleteRecord } = await import("@/app/(paper)/(app)/clients/record-actions");
const { bulkDelete } = await import("@/app/(paper)/(app)/clients/bulk-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const { contractDispute: dispute, ridgewayAcquisition: ridgeway } = SEED.matters;
let dir: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const got = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const typed = (text: string) => ({ text, mentions: [] });
const post = (channel: string, text: string, who = DANA, files: string[] = [], reply?: string) =>
  as(who, async () => got(await postMessage(channel, typed(text), randomUUID(), files, reply ? { to: reply, alsoInChannel: false } : null)));
const channelOf = async (column: "matter_id" | "client_id", id: string) => (await server<{ id: string }>(`select id from public.channels where ${column} = $1`, [id]))[0]!.id;
const attach = async (channel: string, name: string, words: string) => {
  const data = new TextEncoder().encode(words);
  const [slot] = got(await startUploads(channel, [{ name, mime: "text/plain", size: data.length, width: null, height: null }]));
  const [{ path }] = (await server<{ path: string }>("select storage_path as path from public.message_files where id = $1", [slot!.id])) as [{ path: string }];
  stored.set(path, data);
  return { id: slot!.id, path };
};
const ask = (matter: string, type = "application/json") =>
  POST(new Request(`http://localhost/api/messages/export/${matter}`, { method: "POST", headers: { "content-type": type }, body: "{}" }), { params: Promise.resolve({ matter }) });

let inDispute: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-records-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  inDispute = await channelOf("matter_id", dispute);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
  storageDown = false;
});

describe("earlier versions", () => {
  it("are for the message's author, and the firm's owners and admins", async () => {
    const m = await post(inDispute, "The *first* words", SAM);
    await as(SAM, async () => got(await editMessage(m.id, typed("The second words"))));
    await as(SAM, async () => got(await editMessage(m.id, typed("The third words"))));
    const versions = await as(SAM, async () => got(await loadVersions(m.id)));
    expect(versions.map((v) => v.text)).toEqual(["The second words", "The first words"]);
    // Each since it was said: the first since the message was sent.
    expect(versions[1]!.at).toBe(m.createdAt);
    expect(Date.parse(versions[0]!.at)).toBeGreaterThan(Date.parse(m.createdAt));
    expect(got(await loadVersions(m.id))).toHaveLength(2);
    expect(await as(PRIYA, async () => got(await loadVersions(m.id)))).toEqual([]);
    expect((await loadVersions("not an id")).ok).toBe(false);
  }, 60_000);
});

describe("a legal hold", () => {
  it("keeps everything in the matter's channel, and says so there", async () => {
    const m = await post(inDispute, "Said before the hold");
    expect(await channelView(inDispute)).toMatchObject({ hold: null });
    const on = got(await placeHold(dispute, "Preservation letter from Acme"));
    expect(on).toMatchObject([{ matterId: dispute, reason: "Preservation letter from Acme", placedBy: "Dana Okafor", placedAt: expect.any(String) }]);
    expect(await as(SAM, () => channelView(inDispute))).toMatchObject({ hold: { reason: "Preservation letter from Acme", placedBy: "Dana Okafor" } });
    expect(await deleteMessage(m.id)).toEqual({ ok: false, error: "This matter is on legal hold, so nothing in its channel can be deleted." });
    expect(await placeHold(dispute, "Again")).toEqual({ ok: false, error: "This matter is already on legal hold." });
    expect(got(await loadMatterRecords(dispute))).toMatchObject({ hold: { reason: "Preservation letter from Acme" }, channel: { id: inDispute } });
    expect(got(await releaseHold(dispute))).toEqual([]);
    expect((await deleteMessage(m.id)).ok).toBe(true);
  }, 60_000);

  it("is an owner's or admin's to place, and seen by who can open the matter", async () => {
    expect(await as(SAM, () => placeHold(dispute, "Why not"))).toEqual({ ok: false, error: "Only an owner or admin can place a legal hold." });
    expect((await as(SAM, () => loadMatterRecords(dispute))).ok).toBe(false);
    expect(await placeHold(dispute, "   ")).toEqual({ ok: false, error: "Say why this matter is on hold." });
    got(await placeHold(ridgeway, "Merger review"));
    expect((await activeHolds()).map((h) => h.matterId)).toEqual([ridgeway]);
    // Priya is walled off from it.
    expect(await as(PRIYA, activeHolds)).toEqual([]);
    got(await releaseHold(ridgeway));
  }, 60_000);

  it("keeps the matter itself, deleted from its record or in bulk", async () => {
    got(await placeHold(ridgeway, "Merger review"));
    expect(await deleteRecord({ object: "matter", id: ridgeway })).toEqual({ ok: false, reason: "on_hold" });
    const all = await bulkDelete({ object: "matter", target: { ids: [ridgeway] } });
    expect(all).toMatchObject({ ok: true, deleted: { ids: [] }, refused: [{ id: ridgeway, reason: "on_hold" }] });
    got(await releaseHold(ridgeway));
  }, 60_000);
});

describe("how long messages are kept", () => {
  it("is forever until an owner or admin sets a limit, which says what it would take", async () => {
    expect(await messageLimits()).toEqual(["records", "public", "private", "direct"].map((scope) => ({ scope, days: null, startsAt: null, setAt: null, setBy: null })));
    const old = await post(inDispute, "From long ago");
    await server("update public.channel_messages set created_at = now() - interval '400 days' where id = $1", [old.id]);
    const would = got(await previewLimit("records", 365));
    expect(would.messages).toBeGreaterThanOrEqual(1);
    expect(would).toMatchObject({ held: 0 });
    const limits = got(await setLimit("records", 365));
    expect(limits[0]).toMatchObject({ scope: "records", days: 365, setBy: "Dana Okafor" });
    expect(Date.parse(limits[0]!.startsAt!)).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(await as(SAM, () => channelView(inDispute))).toMatchObject({ limit: { days: 365 } });
    expect((await as(SAM, () => setLimit("records", 30))).ok).toBe(false);
    expect((await as(SAM, () => previewLimit("records", 30))).ok).toBe(false);
    expect((await setLimit("records", 1.5)).ok).toBe(false);
  }, 60_000);

  it("the upkeep deletes what's past it, and its files, once it has begun", async () => {
    const file = await attach(inDispute, "old.txt", "old words");
    const old = await post(inDispute, "With a file, long ago", DANA, [file.id]);
    await server("update public.channel_messages set created_at = now() - interval '400 days' where id = $1", [old.id]);
    const there = async () => (await server("select 1 from public.channel_messages where id = $1", [old.id])).length;
    // A released hold still keeps the channel for a day.
    await server("update public.matter_holds set placed_at = now() - interval '3 days', released_at = now() - interval '2 days' where released_at is not null");
    await tidy();
    expect([await there(), stored.has(file.path)]).toEqual([1, true]);
    await server("update public.retention_rules set starts_at = now() - interval '1 minute'");
    // Storage that doesn't answer leaves the file to the next time.
    storageDown = true;
    await expect(tidy()).rejects.toThrow("storage is down");
    expect([await there(), stored.has(file.path)]).toEqual([0, true]);
    storageDown = false;
    await tidy();
    expect(stored.has(file.path)).toBe(false);
    expect(await server("select 1 from public.message_file_removals")).toEqual([]);
    got(await setLimit("records", null));
  }, 60_000);
});

describe("an export", () => {
  it("has everything said in the matter's channel, with what was edited and deleted, and the files", async () => {
    const lease = await attach(inDispute, "Lease (final).txt", "the lease");
    const gone = await attach(inDispute, "gone.txt", "gone from storage");
    const root = await post(inDispute, "Draft is <b>attached</b> & ready", DANA, [lease.id]);
    const reply = await post(inDispute, "Reading it now", SAM, [], root.id);
    await as(SAM, () => react(root.id, "👍", true));
    got(await pin(root.id, true));
    await as(SAM, async () => got(await editMessage(reply.id, typed("Read it"))));
    const secret = await post(inDispute, "Said and taken back", SAM, [gone.id].slice(1));
    await as(SAM, () => deleteMessage(secret.id));
    await post(inDispute, "One more file", DANA, [gone.id]);
    stored.delete(gone.path);
    got(await placeHold(dispute, "Preservation letter"));

    const res = await ask(dispute);
    expect([res.status, res.headers.get("content-type")]).toEqual([200, "application/zip"]);
    expect(decodeURIComponent(res.headers.get("content-disposition")!)).toMatch(/messages \d{4}-\d\d-\d\d\.zip/);
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(zip);
    expect(names).toEqual([expect.stringMatching(/^files\/0001 Lease \(final\)\.txt$/), "transcript.html", "messages.json", "files.csv"]);
    expect(strFromU8(zip[names[0]!]!)).toBe("the lease");

    const data = JSON.parse(strFromU8(zip["messages.json"]!)) as { matter: { id: string }; exportedBy: string; legalHolds?: unknown; holds: { reason: string; releasedAt: string | null }[]; messages: Record<string, unknown>[] };
    expect(data).toMatchObject({ matter: { id: dispute }, exportedBy: "Dana Okafor", keptForDays: null });
    expect(data.holds.at(-1)).toMatchObject({ reason: "Preservation letter", releasedAt: null, placedBy: "Dana Okafor" });
    const byId = new Map(data.messages.map((m) => [m.id, m]));
    expect(byId.get(root.id)).toMatchObject({ author: "Dana Okafor", text: "Draft is <b>attached</b> & ready", reactions: [{ emoji: "👍", by: "Sam Reyes" }], pinned: { by: "Dana Okafor" }, files: [{ name: "Lease (final).txt", path: names[0], sha256: createHash("sha256").update("the lease").digest("hex") }] });
    expect(byId.get(reply.id)).toMatchObject({ threadParentId: root.id, text: "Read it", earlier: [{ text: "Reading it now", by: "Sam Reyes", reason: "edited" }] });
    expect(byId.get(secret.id)).toMatchObject({ text: "", deletedBy: "Sam Reyes", earlier: [{ text: "Said and taken back", reason: "deleted" }] });

    const page = strFromU8(zip["transcript.html"]!);
    expect(page).toContain("Draft is &#60;b&#62;attached&#60;/b&#62; &#38; ready");
    expect(page).not.toContain("<b>attached");
    expect(page).toContain('href="files/0001%20Lease%20(final).txt"');
    expect(page).toContain("Said and taken back");
    expect(page).toContain("1 file couldn't be read");
    expect(page).toContain("Preservation letter");
    const csv = strFromU8(zip["files.csv"]!).split("\r\n");
    expect(csv[1]).toContain(createHash("sha256").update("the lease").digest("hex"));
    expect(csv[2]).toContain("Couldn't be read");

    const [line] = await server<{ action: string; summary: string; actor_label: string; matter_id: string; detail: { files: number } }>("select action, summary, actor_label, matter_id, detail from public.audit_events order by id desc limit 1");
    expect(line).toMatchObject({ action: "messages.exported", actor_label: "Dana Okafor", matter_id: dispute, detail: { files: 2 } });
    expect(line!.summary).toMatch(/^Exported the messages of /);
    got(await releaseHold(dispute));
  }, 60_000);

  it("has what the channel says about itself, as it says it", async () => {
    got(await setTopic(inDispute, "Mediation on the 9th"));
    got(await removePerson(inDispute, PRIYA.userId));
    await as(PRIYA, async () => got(await joinChannel(inDispute)));
    const zip = unzipSync(new Uint8Array(await (await ask(dispute)).arrayBuffer()));
    const said = (JSON.parse(strFromU8(zip["messages.json"]!)) as { messages: { kind: string; text: string }[] }).messages.filter((m) => m.kind !== "message").map((m) => m.text);
    expect(said.slice(-3)).toEqual([expect.stringMatching(/^Dana Okafor .*Mediation on the 9th/), "Priya Natarajan was removed by Dana Okafor", "Priya Natarajan joined"]);
    expect(strFromU8(zip["transcript.html"]!)).toContain("<span>Priya Natarajan was removed by Dana Okafor</span>");
  });

  it("is an owner's or admin's, for a matter they can open, and leaves no line when it's refused", async () => {
    const lines = async () => (await server<{ n: number }>("select count(*)::int as n from public.audit_events where action = 'messages.exported'"))[0]!.n;
    const before = await lines();
    const refused = await as(SAM, () => ask(dispute));
    expect([refused.status, await refused.json()]).toEqual([403, { message: "Only an owner or admin can export a matter's messages." }]);
    // An admin a wall keeps out.
    await server("update public.workspace_members set role = 'admin' where user_id = $1", [PRIYA.userId]);
    const walled = await as({ ...PRIYA, role: "admin" }, () => ask(ridgeway));
    expect([walled.status, await walled.json()]).toEqual([403, { message: "That matter isn't open to you." }]);
    expect((await ask("not-an-id")).status).toBe(404);
    expect((await ask(dispute, "application/x-www-form-urlencoded")).status).toBe(415);
    expect(await lines()).toBe(before);
  }, 60_000);

  it("names its files so that none can leave their folder or take another's place", () => {
    expect(exportPath("../../etc/passwd", 0)).toBe("files/0001 _.._etc_passwd");
    expect(exportPath("a:b?.pdf", 1)).toBe("files/0002 a_b_.pdf");
    expect(exportPath(".env", 2)).toBe("files/0003 env");
    expect(exportPath("...", 3)).toBe("files/0004 File");
    expect(exportPath(`${"x".repeat(200)}.docx`, 4)).toBe(`files/0005 ${"x".repeat(100)}.docx`);
    // Cut to a hundred characters, an emoji whole: the page links to it by this name.
    expect(encodeURIComponent(exportPath(`${"x".repeat(99)}😀😀.pdf`, 5))).toBe(encodeURIComponent(`files/0006 ${"x".repeat(99)}😀.pdf`));
  });
});
