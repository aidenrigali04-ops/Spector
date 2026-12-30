import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path, resolve } from "node:path";
import { VerifyRejectedError } from "@spector/brain";
import type { CheckedPage } from "@spector/core/portal";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_COPY, EMPTY_FORM, NOTHING_SENT } from "@/components/portal/forms";

/**
 * One thing a firm asks a client for (client portal, slice 4), through the actions, routes and reads both sides' screens
 * use, on the seeded firm: asked, sent, sent back, accepted and filed, and what whoever asked is told. Storage and the
 * verify service are stood in for. The database's own rules are in packages/db/test/portal-requests.test.ts.
 */

vi.setConfig({ testTimeout: 30_000 });

let db: LocalDb;
let member: MemberRow | null = null;
const jar = new Map<string, string>();
/** What the verify service reads in each file, by its hash: its pages, or a refusal. */
const reads = new Map<string, CheckedPage[] | Error>();
const stored = new Set<string>();
const started: string[] = [];

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => member,
}));
vi.mock("@/lib/auth-limits", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/auth-limits")>()),
  AUTH_TIMING: { passwordMs: 0, sendMs: 0, codeMs: 0 },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, refresh: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options: { maxAge?: number }) => (options.maxAge === 0 ? void jar.delete(name) : void jar.set(name, value)),
  }),
}));
vi.mock("@/lib/evidence-storage", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/evidence-storage")>()),
  evidenceStore: () => ({
    signUpload: async (p: string) => `https://files.test/put/${p}`,
    signRead: async (p: string) => `https://files.test/get/${p}`,
    remove: async (paths: string[]) => paths.forEach((p) => stored.delete(p)),
  }),
}));
vi.mock("@/lib/records-deps", () => ({
  recordsClientFromEnv: () => ({
    readPages: async ({ sha256, first_page, last_page }: { sha256: string; first_page: number; last_page: number }) => {
      const pages = reads.get(sha256) ?? new Error("The verify service isn't running.");
      if (pages instanceof Error) throw pages;
      return { page_count: pages.length, pages: pages.slice(first_page - 1, last_page) };
    },
  }),
}));
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({ startMatterRecord: async (id: string) => (started.push(id), { ok: true }) }));

const staff = await import("@/app/(paper)/(app)/clients/portal-actions");
const asking = await import("@/app/(paper)/(app)/clients/request-actions");
const { cancelWaitingItem, reviewPart } = await import("@/app/(paper)/(app)/clients/follow-through-actions");
const portal = await import("@/app/(paper)/(portal)/portal/[address]/actions");
const { POST: putFile } = await import("@/app/(paper)/(portal)/portal/[address]/requests/[id]/files/route");
const { POST: arrived, DELETE: takeOut } = await import("@/app/(paper)/(portal)/portal/[address]/files/[file]/route");
const { GET: openSent } = await import("@/app/api/portal/uploads/[id]/route");
const { matterFollowThrough, waitingList } = await import("../crm/follow-through");
const { inbox, unreadCount } = await import("../notifications");
const { portalHome } = await import("./client");
const { readPortalSession } = await import("./cookie");
const { portalRequest } = await import("./requests");
type Ask = import("./asks").Ask;
type CheckUpload = import("./requests").CheckUpload;
type StartUpload = import("./requests").StartUpload;

const HERE = "marrow-lisle";
const MARCUS = { name: "Marcus Hale", email: "marcus.hale@example.com" };
const { bellhaven } = SEED.clients;
const { contractDispute, leaseRenewal } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
/** Marcus's access at Bellhaven, and the first thing he's asked for. */
let access = "";
let stubs = "";

const as = (who: keyof typeof people) => {
  member = people[who];
};
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const ask = (over: Partial<Ask> = {}) =>
  asking.askClient({ matterId: contractDispute, partId: null, accessId: access, wants: "file", what: "Pay stubs", example: "One for each pay day.", from: "2026-01-01", to: "2026-03-31", until: inDays(14), ...over });
/** The part a request is for, as the matter's page has it, with the item it's on. */
async function onMatter(id: string, matter: string = contractDispute) {
  const waiting = (await matterFollowThrough(matter))?.waiting ?? [];
  return waiting.flatMap((item) => item.parts.map((part) => ({ item: item.id, part, asked: part.asked! }))).find((x) => x.asked?.id === id)!;
}

const theirs = async (id: string) => portalRequest(HERE, await readPortalSession(), id);
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const send = (id: string, fields: Record<string, string>) => portal.sendAnswer(NOTHING_SENT, form({ address: HERE, to: id, ...fields }));
/** Where an action sent them. */
const landed = (answer: Promise<unknown>) =>
  answer.then(
    () => null,
    (err: { digest?: string }) => err.digest!.split(";")[2]!,
  );
const page = (page_no: number, text: string, over: Partial<CheckedPage> = {}): CheckedPage => ({ page_no, text, blank: false, ...over });

const start = async (id: string, name: string): Promise<StartUpload> => {
  const body = JSON.stringify({ name, sha256: createHash("sha256").update(name).digest("hex"), bytes: 1000 });
  const res = await putFile(new Request("http://localhost/", { method: "POST", body }), { params: Promise.resolve({ address: HERE, id }) } as never);
  return (await res.json()) as StartUpload;
};
const on = (file: string) => ({ params: Promise.resolve({ address: HERE, file }) }) as never;
/** One of their files, as the page puts it in: a place for it, its bytes, then what's found in it. */
async function put(id: string, name: string, found: CheckedPage[] | Error): Promise<{ file: string; path: string; looked: CheckUpload }> {
  reads.set(createHash("sha256").update(name).digest("hex"), found);
  const place = await start(id, name);
  if (!place.ok || !("uploadUrl" in place)) throw new Error(JSON.stringify(place));
  const at = place.uploadUrl.replace("https://files.test/put/", "");
  stored.add(at);
  return { file: place.id, path: at, looked: (await (await arrived(new Request("http://localhost/"), on(place.id))).json()) as CheckUpload };
}

beforeAll(async () => {
  dir = mkdtempSync(path(tmpdir(), "spector-requests-"));
  db = await openLocalDb(path(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
  await db.asServer((q) =>
    q.query(
      `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
       values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
      [SEED.firmId, HERE, SEED.people.dana],
    ),
  );
  // The seeded firm has notices of its own.
  await db.asServer((q) => q.query("delete from public.notifications"));
  as("dana");
  const given = await staff.givePortal(bellhaven, MARCUS);
  if (!given.ok) throw new Error(given.message);
  access = given.link.access;
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => as("dana"));

describe("asking a client for one thing", () => {
  it("gives a link that signs them in and opens it, which only a lawyer can make", async () => {
    as("priya");
    // Marcus hasn't signed in, so the request alone would show him nothing. Nothing is asked.
    expect(await ask()).toEqual({ ok: false, message: "Marcus Hale can't open this matter in the portal yet. An attorney can make them a link, on the client's record." });
    expect((await matterFollowThrough(contractDispute))!.waiting.flatMap((w) => w.parts).filter((p) => p.asked)).toEqual([]);

    as("dana");
    const asked = await ask();
    if (!asked.ok) throw new Error(asked.message);
    expect(asked.link).toMatchObject({ name: "Marcus Hale", email: MARCUS.email, firm: "Marrow & Lisle LLP", signsInUntil: expect.any(String) });
    const [, token, to] = /^\/portal\/marrow-lisle\/join\/([0-9a-f]{64})\?to=([0-9a-f-]{36})$/.exec(asked.link.path)!;
    stubs = to!;
    expect((await onMatter(stubs)).asked).toMatchObject({ person: "Marcus Hale", been: false, shows: false, state: "theirs", what: "Pay stubs", from: "2026-01-01", to: "2026-03-31", asked_by: SEED.people.dana });

    expect(await landed(portal.join(EMPTY_FORM, form({ address: HERE, token: token!, to: stubs, email: MARCUS.email, password: "marcuss long one" })))).toBe(`/portal/${HERE}/requests/${stubs}`);
    expect(await theirs(stubs)).toMatchObject({ email: MARCUS.email, what: "Pay stubs", example: "One for each pay day.", matter: "Bellhaven contract dispute", open: true, files: [], notes: [] });
    expect((await portalHome(HERE, await readPortalSession()))!.requests).toMatchObject([{ id: stubs, what: "Pay stubs", state: "theirs", sent_back: false }]);
    // He can open it now, so the link is the page itself, for anyone on the matter to pass on.
    as("priya");
    expect(await asking.askedLink(stubs)).toMatchObject({ ok: true, link: { path: `/portal/${HERE}/requests/${stubs}`, signsInUntil: null } });
  });

  it("is refused in words written for the person", async () => {
    const said = async (over: Partial<Ask>) => {
      const r = await ask(over);
      return r.ok ? "asked" : r.message;
    };
    expect(await said({ what: " " })).toBe("Say what you need, in 200 characters or fewer.");
    expect(await said({ to: "" })).toBe("Give the first day and the last day it should cover.");
    expect(await said({ until: inDays(120) })).toBe("Pick a day from tomorrow to 90 days from now.");
    expect(await said({ matterId: "not an id" })).toBe("That isn't there any more. Refresh the page.");
    as("sam");
    expect(await said({ matterId: leaseRenewal })).toBe("That matter isn't there any more.");
  });
});

describe("what they send", () => {
  let good: Awaited<ReturnType<typeof put>>;

  it("is looked at as it arrives, and says what's wrong before it's sent", async () => {
    good = await put(stubs, "january.pdf", [page(1, "Pay date January 15, 2026"), page(2, "Pay date January 31, 2026")]);
    expect(good.looked).toEqual({ ok: true, pages: 2, checks: [] });
    const old = await put(stubs, "older.pdf", [page(1, "Pay date 11/30/2025"), page(2, "", { hard_to_read: true })]);
    expect(old.looked).toEqual({ ok: true, pages: 2, checks: [{ kind: "hard_to_read", pages: [2] }, { kind: "other_dates", latest: "2025-11-30" }] });
    // Asked for again, as when the answer to that didn't reach them: the same place, and what was found.
    expect(await start(stubs, "january.pdf")).toEqual({ ok: true, id: good.file, looked: { pages: 2, checks: [] } });
    // Taken out, its file is deleted, and there's a place for it again. The same answer to the same, twice.
    for (let i = 0; i < 2; i++) expect(await (await takeOut(new Request("http://localhost/"), on(old.file))).json()).toEqual({ ok: true });
    expect([...stored]).toEqual([good.path]);
    expect((await theirs(stubs))!.files.map((f) => f.name)).toEqual(["january.pdf"]);

    // One that doesn't open comes straight out.
    expect((await put(stubs, "broken.pdf", new VerifyRejectedError(422, "Not a PDF."))).looked).toEqual({ ok: false, why: "unreadable" });
    // While files can't be looked at, one that's a PDF still goes, and says it wasn't.
    vi.stubGlobal("fetch", async (url: string) => new Response(url.includes("get/") ? "%PDF-1.7 and the rest" : null));
    expect((await put(stubs, "february.pdf", new Error("The verify service isn't running."))).looked).toEqual({ ok: true, pages: null, checks: [{ kind: "unchecked" }] });
    vi.stubGlobal("fetch", async () => new Response("<html>"));
    expect((await put(stubs, "a page.pdf", new Error("The verify service isn't running."))).looked).toEqual({ ok: false, why: "unreadable" });
    // Nor can storage be asked: nothing is wrong with the file, so it keeps its place, and the next try looks at it.
    vi.stubGlobal("fetch", async () => new Response("Try later", { status: 503 }));
    const late = await put(stubs, "march.pdf", new Error("The verify service isn't running."));
    expect([late.looked, stored.has(late.path)]).toEqual([{ ok: false, why: "unavailable" }, true]);
    // Next hands over one of two copies of an answer, and calling off one alone never finishes: it isn't waited for.
    const copies: ReadableStream[] = [];
    vi.stubGlobal("fetch", async () => {
      const [one, other] = new Response("%PDF-1.7 and the rest").body!.tee();
      copies.push(other);
      return new Response(one);
    });
    expect(await (await arrived(new Request("http://localhost/"), on(late.file))).json()).toEqual({ ok: true, pages: null, checks: [{ kind: "unchecked" }] });
    expect(copies).toHaveLength(1);
    expect(await (await takeOut(new Request("http://localhost/"), on(late.file))).json()).toEqual({ ok: true });
    vi.unstubAllGlobals();
    expect((await theirs(stubs))!.files.map((f) => f.name)).toEqual(["january.pdf", "february.pdf"]);
    expect(stored.size).toBe(2);
    // The firm sees none of it yet, and has been told nothing.
    expect((await onMatter(stubs)).asked).toMatchObject({ state: "theirs", been: true, shows: true, files: [], opened_at: null });
    expect(await unreadCount()).toBe(0);
  });

  it("goes to whoever asked, with its words, and opens the matter at what it's for", async () => {
    const [january, february] = (await theirs(stubs))!.files;
    expect(await send(stubs, { kind: "files", words: "March is still to come.", [`covers:${february!.id}`]: "part" })).toEqual(NOTHING_SENT);
    expect(await theirs(stubs)).toMatchObject({ state: "sent", notes: [{ kind: "files", body: "March is still to come." }] });
    // Sent, it's here once, and stays.
    expect(await start(stubs, "january.pdf")).toEqual({ ok: false, why: "copy" });
    expect(await (await takeOut(new Request("http://localhost/"), on(january!.id))).json()).toEqual({ ok: false });
    const { item, part, asked } = await onMatter(stubs);
    expect(part).toMatchObject({ receivedAt: expect.any(String), review: "pending" });
    expect(asked).toMatchObject({ state: "sent", files: [{ id: january!.id, pages: 2, checks: [], covers: null, record: null }, { id: february!.id, pages: null, checks: [{ kind: "unchecked" }], covers: "part" }] });

    expect(await unreadCount()).toBe(1);
    expect(await inbox({ unread: true })).toMatchObject([
      {
        kind: "client_reply",
        reply: { from: "Marcus Hale", what: "Pay stubs", wants: "file", kind: "files", words: "March is still to come." },
        recordName: "Bellhaven contract dispute",
        href: `/matters/${contractDispute}#waiting-${item}`,
        read: false,
      },
    ]);
    // Sam, on the matter too, wasn't the one who asked.
    as("sam");
    expect(await inbox({ unread: false })).toEqual([]);
  });

  it("opens for whoever can open the matter, by a link that lasts two minutes", async () => {
    const open = async (id: string) => openSent(new Request("http://localhost/"), { params: Promise.resolve({ id }) } as never);
    as("priya");
    const res = await open(good.file);
    expect([res.status, res.headers.get("location"), res.headers.get("cache-control")]).toEqual([303, `https://files.test/get/${good.path}`, "private, no-store"]);
    await db.asServer((q) => q.query("update public.matters set access = 'walled' where id = $1", [contractDispute]));
    await db.asServer((q) => q.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [contractDispute, SEED.people.priya]));
    expect((await open(good.file)).status).toBe(404);
    await db.asServer((q) => q.query("update public.matters set access = 'open' where id = $1", [contractDispute]));
    expect((await open("not an id")).status).toBe(404);
  });

  it("sent back, they read why and put it right; accepted, it's filed and read in the matter's Records", async () => {
    const { part } = await onMatter(stubs);
    /** The last thing said on it, as the matter's page has it when it's read. */
    const onScreen = async () => (await onMatter(stubs)).asked.notes.at(-1)!.id;
    expect(await reviewPart(part.id, "returned", "", await onScreen())).toEqual({ ok: false, message: "Say why it's sent back." });
    expect(await reviewPart(part.id, "returned", "Please send March too.", await onScreen())).toEqual({ ok: true });
    expect(started).toEqual([]);
    // Dealt with, so it isn't new any more.
    expect(await unreadCount()).toBe(0);
    expect(await theirs(stubs)).toMatchObject({ state: "theirs", open: true });
    expect((await theirs(stubs))!.notes.at(-1)).toMatchObject({ kind: "sent_back", body: "Please send March too." });
    expect((await portalHome(HERE, await readPortalSession()))!.requests).toMatchObject([{ id: stubs, sent_back: true }]);

    const march = await put(stubs, "march.pdf", [page(1, "Pay date 3/31/2026")]);
    expect(await send(stubs, { kind: "files", words: "" })).toEqual(NOTHING_SENT);
    // Another comes while Dana has the page open: she's told, and nothing she hasn't seen is filed.
    const seen = await onScreen();
    await put(stubs, "april.pdf", [page(1, "Pay date 4/15/2026")]);
    expect(await send(stubs, { kind: "files", words: "April too." })).toEqual(NOTHING_SENT);
    const stale = { ok: false, message: "They've sent something since you opened this page. Look at it first." };
    expect([await reviewPart(part.id, "accepted", "", seen), await reviewPart(part.id, "accepted", "")]).toEqual([stale, stale]);
    expect(started).toEqual([]);
    expect(await reviewPart(part.id, "accepted", "", await onScreen())).toEqual({ ok: true });
    const filed = (await db.asServer((q) => q.query<{ id: string; name: string; status: string }>("select id, name, status from public.evidence_files where matter_id = $1 order by name", [contractDispute]))).rows;
    const theirsFiled = filed.filter((f) => /^(january|february|march|april)\.pdf$/.test(f.name));
    expect(theirsFiled.map((f) => f.name)).toEqual(["april.pdf", "february.pdf", "january.pdf", "march.pdf"]);
    // Every one of them is read, and no other.
    expect([...started].sort()).toEqual(theirsFiled.map((f) => f.id).sort());
    expect(started).toContain(march.file);
    expect(await theirs(stubs)).toMatchObject({ state: "accepted", open: false });
    // It's done: nothing more goes in.
    expect(await start(stubs, "may.pdf")).toEqual({ ok: false, why: "gone" });
    expect(await send(stubs, { kind: "help", words: "One more thing" })).toEqual({ error: ANSWER_COPY.changed, words: "One more thing" });
  });
});

describe("what they say instead", () => {
  let when = "";

  it("an answer, that they don't know, or that they need help, each told to whoever asked", async () => {
    const asked = await ask({ wants: "answer", what: "When did you move out?", example: "", from: "", to: "" });
    if (!asked.ok) throw new Error(asked.message);
    when = asked.link.path.split("/").at(-1)!;
    expect(await send(when, { kind: "answer", words: "  " })).toEqual({ error: ANSWER_COPY.answer, words: "  " });
    expect(await send(when, { kind: "files", words: "" })).toMatchObject({ error: ANSWER_COPY.changed });

    expect(await send(when, { kind: "help", words: "Do you mean the shop,\nor the flat above it?" })).toEqual(NOTHING_SENT);
    expect((await inbox({ unread: true }))[0]!.reply).toEqual({ from: "Marcus Hale", what: "When did you move out?", wants: "answer", kind: "help", words: "Do you mean the shop," });
    // Somebody there is stuck, so the firm's list says so now, not on the item's review date. Answered, it's their turn.
    const { item } = await onMatter(when);
    const needsAttention = async () => (await waitingList({ tab: "attention" })).items.some((i) => i.id === item);
    expect(await needsAttention()).toBe(true);
    expect(await asking.answerClient(when, "The shop.")).toEqual({ ok: true });
    expect(await needsAttention()).toBe(false);
    expect(await unreadCount()).toBe(0);
    expect((await theirs(when))!.notes.map((n) => [n.kind, n.body])).toEqual([["help", "Do you mean the shop,\nor the flat above it?"], ["reply", "The shop."]]);

    expect(await send(when, { kind: "none", words: "" })).toEqual(NOTHING_SENT);
    expect((await inbox({ unread: true }))[0]!.reply).toMatchObject({ kind: "none", words: null });
    expect(await needsAttention()).toBe(true);
    // They remember after all: the notice is the latest thing they said, once.
    expect(await send(when, { kind: "answer", words: "June 30, 2026." })).toEqual(NOTHING_SENT);
    expect(await unreadCount()).toBe(1);
    expect((await inbox({ unread: true }))[0]!.reply).toMatchObject({ kind: "answer", words: "June 30, 2026." });
    // Read earlier, each one still says what was said then.
    expect((await inbox({ unread: false })).filter((n) => n.reply?.what === "When did you move out?").map((n) => n.reply!.kind)).toEqual(["answer", "help"]);
  });

  it("not needed any more, it's gone from their portal; one that ran out opens again with another day", async () => {
    expect(await asking.stopAskingClient(when)).toEqual({ ok: false, message: "They've sent it. Accept it or send it back." });
    // Nor is what it's for cancelled from under it.
    as("priya");
    expect(await cancelWaitingItem((await onMatter(when)).item)).toEqual({
      ok: false,
      message: "The client has sent something for this. An attorney accepts it or sends it back before it can be cancelled.",
    });
    as("dana");
    expect((await onMatter(when)).asked.state).toBe("sent");
    const asked = await ask({ what: "Photo ID", from: "", to: "" });
    if (!asked.ok) throw new Error(asked.message);
    const id = asked.link.path.split("/").at(-1)!;
    await db.asServer((q) => q.query("update public.portal_requests set open_until = now() - interval '1 minute' where id = $1", [id]));
    expect(await theirs(id)).toBeNull();
    expect(await asking.keepOpen(id, inDays(3))).toEqual({ ok: true });
    expect(await theirs(id)).toMatchObject({ open: true });
    expect(await asking.stopAskingClient(id)).toEqual({ ok: true });
    expect(await theirs(id)).toBeNull();
    // The matter still waits for it, with no one asked.
    expect((await onMatter(id)).asked.state).toBe("closed");
  });

  it("opens for nobody else: signed out, or signed in as someone else", async () => {
    const session = await readPortalSession();
    expect(await portalRequest(HERE, session, when)).not.toBeNull();
    jar.clear();
    expect(await theirs(when)).toBeNull();
    expect(await start(when, "x.pdf")).toEqual({ ok: false, why: "gone" });
    expect(await send(when, { kind: "answer", words: "Not me." })).toMatchObject({ error: ANSWER_COPY.changed });
    const given = await staff.givePortal(bellhaven, { name: "Jordan Pike", email: "jordan.pike@example.com" });
    if (!given.ok) throw new Error(given.message);
    // Jordan opens the link to Marcus's: his own portal, with none of it.
    expect(await landed(portal.join(EMPTY_FORM, form({ address: HERE, token: given.link.path.split("/").at(-1)!, to: when, email: "jordan.pike@example.com", password: "jordans long one" })))).toBe(`/portal/${HERE}/requests/${when}`);
    expect(await theirs(when)).toBeNull();
    expect((await portalHome(HERE, await readPortalSession()))!.requests).toEqual([]);
  });
});
