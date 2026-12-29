import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zonedParts } from "@spector/core";
import type { DocJSON, HandOn, HandOnItem, HandOnProposal } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * Work handed on through its route (/api/docs/[id]/hand-on), and what a card's Confirm makes of it, against a local
 * Postgres with the real migrations and the seeded firm, answering from recordings: never a paid call. Priya is walled
 * off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
vi.mock("next/cache", async (importActual) => ({ ...(await importActual<typeof import("next/cache")>()), revalidatePath: () => undefined, refresh: () => undefined }));
const { POST } = await import("@/app/api/docs/[id]/hand-on/route");
const { confirmMessageDraft, confirmNew, undoNew } = await import("../chat/change-actions");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const ORIGIN = "http://localhost:3000";
const p = (text: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }] });
const TERMS: DocJSON = {
  type: "doc",
  content: [
    p("Bellhaven shall send Coastline the signed delivery receipts no later than March 5, 2031."),
    p("Coastline shall pay Bellhaven $18,500 at the closing."),
    p("Bellhaven shall dismiss the action within ten days after the payment."),
    p("The closing takes place on February 12, 2031 at 10:00 a.m."),
  ],
};

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => void (member = who ? people[who] : null);
const sql = async <T>(text: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T & object>(text, params))).rows as T[];
const today = () => zonedParts(new Date(), "America/New_York").date;

async function newDoc({ matter = contractDispute as string | null, client = bellhaven as string, content = TERMS } = {}) {
  const [made] = await sql<{ id: string }>(
    `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, created_by) values ($1, $2, $3, 'Settlement terms', $4::jsonb, $5, $5) returning id`,
    [SEED.firmId, client, matter, JSON.stringify(content), dana],
  );
  return made!.id;
}
type Reply = { handOn?: HandOn; revision?: number; error?: string };
const post = async (id: string, body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/docs/${id}/hand-on`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Reply };
};
async function handed(ask: string, of: Parameters<typeof newDoc>[0] = {}) {
  const { status, body } = await post(await newDoc(of), { ask });
  if (status !== 200 || body.handOn?.status !== "handed") throw new Error(JSON.stringify(body));
  return body.handOn;
}
const card = async (ask: string, of: Parameters<typeof newDoc>[0] = {}): Promise<HandOnItem> => {
  const { items } = await handed(ask, of);
  expect(items).toHaveLength(1);
  return items[0]!;
};
const logged = () => sql<{ purpose: string; memberId: string; matterId: string | null }>(`select purpose, member_id as "memberId", matter_id as "matterId" from public.ai_work_log where purpose = 'docs_hand_on' order by id desc`);
const LISTS = ["tasks", "events", "time_entries", "message_drafts", "agreements"] as const;
const counts = async () => Object.fromEntries(await Promise.all(LISTS.map(async (t) => [t, (await sql<{ n: number }>(`select count(*)::int as n from public.${t}`))[0]!.n])));
const make = async (proposal: HandOnProposal) => {
  const r = await confirmNew(proposal);
  if (!r.ok) throw new Error(r.message);
  return r;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-hand-on-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  as("dana");
});
afterEach(() => vi.unstubAllEnvs());

describe("what a document's work comes back as", () => {
  it("is tasks, each from its place, with the day where the document names one, and nothing made", async () => {
    const [before, calls] = [await counts(), (await logged()).length];
    const { items, people: firm, cant, dropped } = await handed("Make tasks from what this leaves us to do");
    expect(items.map((it) => it.proposal)).toMatchObject([
      { kind: "add_task", title: "Send Coastline the signed delivery receipts", day: "2031-03-05", assignee: { id: dana, name: "Dana Okafor" }, on: { clientId: bellhaven, matterId: contractDispute, name: "Bellhaven contract dispute" } },
      { kind: "add_task", title: "Dismiss the action", day: null },
    ]);
    expect(items.map((it) => it.from.map((f) => f.text.slice(0, 20)))).toEqual([["Bellhaven shall send"], ["Bellhaven shall dism"]]);
    expect(items[0]!.notes).toEqual([]);
    expect(items[1]!.notes).toEqual(["“within ten days after the payment” isn't a day Spector can work out."]);
    expect(firm[0]).toEqual({ id: dana, name: "Dana Okafor" });
    expect(firm.map((x) => x.id)).toEqual(expect.arrayContaining([sam, priya]));
    expect({ cant, dropped }).toEqual({ cant: [], dropped: 0 });
    expect(await counts()).toEqual(before);
    expect(await logged()).toHaveLength(calls + 1);
    expect((await logged())[0]).toMatchObject({ memberId: dana, matterId: contractDispute });
  });

  it("is for the colleague they named", async () => {
    expect((await card("Make a task for Sam to send the receipts by March 3, 2031")).proposal).toMatchObject({ assignee: { id: sam, name: "Sam Reyes" }, day: "2031-03-03" });
  });

  it("is an event with its day and its time", async () => {
    expect((await card("Add the closing to the calendar")).proposal).toMatchObject({ kind: "add_event", title: "Closing", type: "meeting", day: "2031-02-12", time: { from: "10:00", to: "11:00" } });
  });

  it("is time on the matter for today, and needs one", async () => {
    expect((await card("Log 1.2 hours for drafting this")).proposal).toEqual({ kind: "log_time", title: "Drafting the settlement terms", on: { clientId: bellhaven, matterId: contractDispute, name: "Bellhaven contract dispute" }, day: today(), minutes: 72 });
    const { items, cant } = await handed("Log 1.2 hours for drafting this", { matter: null });
    expect(items).toEqual([]);
    expect(cant).toEqual(["Time goes on a matter, and this document isn't on one. File it to its matter first."]);
  });

  it("is a message in the matter's own channel, and a draft from the firm's template", async () => {
    const [channel] = await sql<{ id: string }>("select id from public.channels where matter_id = $1", [contractDispute]);
    expect((await card("Tell the team this is ready to review")).proposal).toEqual({ kind: "draft_message", channelId: channel!.id, title: "Bellhaven contract dispute", text: "The settlement terms are ready to review." });
    expect(await card("Start an engagement letter for this client")).toMatchObject({ proposal: { kind: "start_agreement", template: { name: "Engagement letter" } }, notes: [] });
  });

  it("is a message in the matter's own channel or none: the client's has people the matter may be kept from", async () => {
    const shut = async (on: boolean) => void (await sql(`update public.channels set archived_at = ${on ? "now()" : "null"} where matter_id = $1`, [contractDispute]));
    await sql("insert into public.channels (workspace_id, client_id, matter_id, name, kind) select workspace_id, client_id, null, 'x', kind from public.channels where matter_id = $1 on conflict do nothing", [contractDispute]).catch(() => undefined);
    expect(await sql("select 1 from public.channels where client_id = $1 and matter_id is null and archived_at is null", [bellhaven])).not.toEqual([]);
    await shut(true);
    const { items, cant } = await handed("Tell the team this is ready to review");
    await shut(false);
    expect(items).toEqual([]);
    expect(cant).toEqual(["There's no open channel for this matter that you can write in."]);
  });

  it("isn't work at all when nothing in it is", async () => {
    expect((await post(await newDoc(), { ask: "Remind me why we did this" })).body.handOn).toEqual({ status: "not_handed" });
  });
});

describe("what a card makes", () => {
  it("a task on the matter, for who and when it says, once; and the next one like it is told of it", async () => {
    const { proposal } = await card("Make a task for Sam to send the receipts by March 3, 2031");
    const made = await make({ ...(proposal as Extract<HandOnProposal, { kind: "add_task" }>), notes: "From “Settlement terms”" });
    expect(made.href).toBe(`/matters/${contractDispute}`);
    const [task] = await sql<{ title: string; assignee_id: string; created_by: string; matter_id: string; client_id: string; day: string; notes: string }>(
      "select title, assignee_id, created_by, matter_id, (due_at at time zone 'America/New_York')::text as day, notes from public.tasks where id = $1",
      [made.made.id],
    );
    expect(task).toEqual({ title: "Send the receipts", assignee_id: sam, created_by: dana, matter_id: contractDispute, day: "2031-03-03 09:00:00", notes: "From “Settlement terms”" });
    expect((await handed("Make tasks from what this leaves us to do")).items[0]!.notes).toEqual(["There's an open task like this: “Send the receipts”, for Sam Reyes, due Mar 3, 2031."]);
    expect(await undoNew("add_task", made.made)).toEqual({ ok: true });
    expect((await handed("Make tasks from what this leaves us to do")).items[0]!.notes).toEqual([]);
  });

  it("an event at its time, or all day without one; and the next that day is told of it", async () => {
    const { proposal } = await card("Add the closing to the calendar");
    const made = await make(proposal);
    const read = (id: string) => sql<Record<string, unknown>>("select kind::text, title, all_day, matter_id, organizer_id, (starts_at at time zone 'America/New_York')::text as starts, start_date::text as day, deleted_at is not null as gone from public.events where id = $1", [id]);
    expect(await read(made.made.id)).toEqual([{ kind: "meeting", title: "Closing", all_day: false, matter_id: contractDispute, organizer_id: dana, starts: "2031-02-12 10:00:00", day: null, gone: false }]);
    expect((await card("Add the closing to the calendar")).notes).toEqual(["Already on the calendar that day: “Closing”."]);
    expect(await undoNew("add_event", made.made)).toEqual({ ok: true });
    expect(await read(made.made.id)).toMatchObject([{ gone: true }]);

    const allDay = await make({ ...(proposal as Extract<HandOnProposal, { kind: "add_event" }>), type: "deadline", time: null });
    expect(await read(allDay.made.id)).toMatchObject([{ kind: "deadline", all_day: true, day: "2031-02-12", starts: null }]);
    await undoNew("add_event", allDay.made);
    expect(await confirmNew({ ...proposal, day: null })).toEqual({ ok: false, message: "Choose the day." });
  });

  it("the person's own time, a draft message nobody has been sent, and a draft agreement; and each can be taken back", async () => {
    const time = await make((await card("Log 1.2 hours for drafting this")).proposal);
    expect(await sql("select minutes, narrative, matter_id, timekeeper_id from public.time_entries where id = $1", [time.made.id])).toEqual([{ minutes: 72, narrative: "Drafting the settlement terms", matter_id: contractDispute, timekeeper_id: dana }]);
    expect(await undoNew("log_time", time.made)).toEqual({ ok: true });

    const { proposal: message } = await card("Tell the team this is ready to review");
    const posted = async () => (await sql<{ n: number }>("select count(*)::int as n from public.messages"))[0]!.n;
    const before = await posted();
    expect(await confirmMessageDraft(message)).toMatchObject({ ok: true });
    expect(await posted()).toBe(before);
    expect(await confirmMessageDraft(message, true)).toMatchObject({ ok: true });

    const agreement = await make((await card("Start an engagement letter for this client")).proposal);
    expect(agreement.href).toBe(`/agreements/${agreement.made.id}`);
    expect(await sql("select title, status::text, client_id, matter_id from public.agreements where id = $1", [agreement.made.id])).toEqual([{ title: "Engagement letter", status: "draft", client_id: bellhaven, matter_id: contractDispute }]);
    expect(await undoNew("start_agreement", agreement.made)).toEqual({ ok: true });
  });

  it("leaves what somebody has changed since: an agreement sent, a task done", async () => {
    const agreement = await make((await card("Start an engagement letter for this client")).proposal);
    await sql("update public.agreements set updated_at = now() + interval '1 second' where id = $1", [agreement.made.id]);
    expect(await undoNew("start_agreement", agreement.made)).toEqual({ ok: false, message: "The agreement has been changed since. Open it to delete it." });
    const task = await make((await card("Make a task for Sam to send the receipts by March 3, 2031")).proposal);
    await sql("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [task.made.id, sam]);
    expect(await undoNew("add_task", task.made)).toEqual({ ok: false, message: "The task has been changed since. Open it to delete it." });
    expect(await sql("select deleted_at from public.tasks where id = $1", [task.made.id])).toEqual([{ deleted_at: null }]);
    await sql("delete from public.tasks where id = $1", [task.made.id]);
  });

  it("is refused where the person may not make it, whatever the card says", async () => {
    const { proposal } = await card("Make a task for Sam to send the receipts by March 3, 2031");
    as("priya");
    const before = await counts();
    const on = { clientId: ridgeway, matterId: ridgewayAcquisition, name: "Ridgeway acquisition review" };
    for (const walled of [
      { ...proposal, on },
      { kind: "add_event", title: "Closing", on, type: "meeting", day: "2031-02-12", time: null, notes: "" },
      { kind: "log_time", title: "Drafting", on, day: today(), minutes: 30 },
      { kind: "start_agreement", title: "Engagement letter", on, template: null },
    ])
      expect(await confirmNew(walled)).toMatchObject({ ok: false });
    expect(await confirmNew({ kind: "move_event" })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });
});

describe("who may ask, and of what", () => {
  const ask = { ask: "Make tasks from what this leaves us to do" };
  it("answers only this site, someone signed in, and with the switch on", async () => {
    const id = await newDoc();
    expect((await post(id, ask, { origin: "https://elsewhere.example" })).status).toBe(403);
    as(null);
    expect((await post(id, ask)).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_LOCAL_DB", "");
    vi.stubEnv("VERCEL", "1");
    expect((await post(id, ask)).status).toBe(404);
  });

  it("says a document behind a wall isn't there, and asks no model for a client who declined", async () => {
    const walled = await newDoc({ client: ridgeway, matter: ridgewayAcquisition });
    as("priya");
    expect((await post(walled, ask)).status).toBe(404);
    as("dana");
    const calls = (await logged()).length;
    await sql("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    expect((await post(walled, ask)).body).toEqual({ error: AI_DECLINED_COPY });
    // Nor for what's asked, when it names them.
    const open = await newDoc();
    const { name } = (await sql<{ name: string }>("select name from public.clients where id = $1", [ridgeway]))[0]!;
    expect(await post(open, { ask: `Add a task to call ${name}` })).toMatchObject({ status: 403, body: { error: namesDeclinedCopy(name) } });
    await sql("update public.clients set ai_consent = null where id = $1", [ridgeway]);
    expect(await logged()).toHaveLength(calls);
  });

  it("uses none of the day's questions on an empty document, and refuses what it can't read", async () => {
    const calls = (await logged()).length;
    expect((await post(await newDoc({ content: { type: "doc", content: [{ type: "paragraph" }] } }), ask)).body.handOn).toEqual({ status: "empty" });
    expect((await post(await newDoc(), { ask: "" })).status).toBe(400);
    expect((await post(await newDoc(), { ...ask, about: [{ index: 0, from: 0, to: 5, text: "Other" }] })).status).toBeGreaterThanOrEqual(400);
    expect(await logged()).toHaveLength(calls);
  });
});
