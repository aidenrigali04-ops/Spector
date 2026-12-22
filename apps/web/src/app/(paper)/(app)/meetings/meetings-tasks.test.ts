import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Meetings (M7), slice 4, against a local Postgres with the seeded firm: words of a meeting's notes become a task with
 * an owner and a due date, once; an existing task can be linked instead; a task like it on the matter is offered first;
 * and the meeting lists its tasks. Dana owns the firm; Sam is an attorney; Priya is a paralegal.
 */

vi.setConfig({ testTimeout: 20_000 });

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let who: string = dana;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => ({ id: who }) }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: who,
    role: who === dana ? "owner" : who === sam ? "attorney" : "paralegal",
    firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));

const { makeTaskFromNote, openMeetingForEvent, saveNote } = await import("./actions");
const { meetingDetail } = await import("@/server/meetings/queries");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = <T,>(person: string, fn: () => Promise<T>) => {
  who = person;
  return fn();
};
const meetingOf = async (title: string) => {
  const [e] = await q<{ id: string }>("select id from public.events where title = $1 and series_id is null order by starts_at limit 1", [title]);
  const r = await openMeetingForEvent(e!.id, null);
  if (!r.ok) throw new Error(r.message);
  return r.id;
};
const MONDAY_9AM = "2027-01-04T14:00:00.000Z"; // 9:00 in New York
const ask = (meetingId: string, text: string, more: Record<string, unknown> = {}) =>
  makeTaskFromNote({ meetingId, noteId: null, text, title: text, assigneeId: priya, dueAt: MONDAY_9AM, commitment: "firm", ...more });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-tasks-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);

beforeEach(() => {
  who = dana;
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("makeTaskFromNote", () => {
  it("makes the words a task for its owner, on the meeting's matter, due when chosen, and lists it on the meeting", async () => {
    const meeting = await meetingOf("Preliminary conference");
    const made = await ask(meeting, "Send the court the joint scheduling letter", { title: "Send the joint scheduling letter", commitment: "client" });
    expect(made).toMatchObject({ ok: true });
    const id = (made as { id: string }).id;
    const [row] = await q<{ assignee_id: string; matter_id: string; due_at: Date; from_text: string; commitment: string; created_by: string }>(
      "select assignee_id, matter_id, due_at, from_text, commitment, created_by from public.tasks where id = $1",
      [id],
    );
    expect(row).toMatchObject({ assignee_id: priya, matter_id: SEED.matters.contractDispute, from_text: "Send the court the joint scheduling letter", commitment: "client", created_by: dana });
    expect(row!.due_at.toISOString()).toBe(MONDAY_9AM);
    const detail = await meetingDetail(meeting);
    expect(detail!.tasks).toEqual([
      expect.objectContaining({ id, title: "Send the joint scheduling letter", owner: "Priya Natarajan", commitment: "client", done: false, fromText: "Send the court the joint scheduling letter" }),
    ]);
  });

  it("gives the task already there when the same words are tried again, by anyone", async () => {
    const meeting = await meetingOf("Kickoff: Bellhaven contract dispute");
    const first = await ask(meeting, "Collect the purchase orders");
    expect(first.ok).toBe(true);
    const again = await as(sam, () => ask(meeting, "  collect the PURCHASE orders"));
    expect(again).toMatchObject({ ok: false, message: "These words are already a task.", existing: { id: (first as { id: string }).id } });
    expect(await q("select 1 from public.tasks where meeting_id = $1", [meeting])).toHaveLength(1);
  });

  it("offers a task like it on the matter first; then links it, or makes a new one anyway", async () => {
    const meeting = await meetingOf("Bellhaven document collection");
    const [{ id: existing }] = await q<{ id: string }>(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, matter_id, created_by) values ($1, 'Index the deposition exhibits', $2, $3, $4, $2) returning id`,
      [SEED.firmId, dana, SEED.clients.bellhaven, SEED.matters.contractDispute],
    );
    const offered = await ask(meeting, "Index the deposition exhibits");
    expect(offered).toMatchObject({ ok: false, message: "A task like this is already on the matter.", similar: { id: existing } });
    expect(await ask(meeting, "Index the deposition exhibits", { linkTo: existing })).toEqual({ ok: true, id: existing });
    const [linked] = await q<{ meeting_id: string; from_text: string }>("select meeting_id, from_text from public.tasks where id = $1", [existing]);
    expect(linked).toEqual({ meeting_id: meeting, from_text: "Index the deposition exhibits" });
    // Linked once: a second link is refused, and the same words are now that task.
    expect(await ask(meeting, "Index the deposition exhibits", { linkTo: existing })).toMatchObject({ ok: false, message: "That task is already linked to a meeting, or was deleted." });
    expect(await ask(meeting, "Index the deposition exhibits")).toMatchObject({ ok: false, existing: { id: existing } });
    // A task on another matter can't take the meeting's words.
    const [{ id: lease }] = await q<{ id: string }>(
      `insert into public.tasks (workspace_id, title, assignee_id, client_id, matter_id, created_by) values ($1, 'Review the renewal notice', $2, $3, $4, $2) returning id`,
      [SEED.firmId, dana, SEED.clients.bellhaven, SEED.matters.leaseRenewal],
    );
    expect(await ask(meeting, "Review the renewal notice", { linkTo: lease })).toEqual({
      ok: false,
      message: "That task is on another matter. Link a task on the meeting's matter, or make a new one.",
    });
    // Other words with a similar task can be made new anyway.
    await q(`insert into public.tasks (workspace_id, title, assignee_id, client_id, matter_id, created_by) values ($1, 'Call opposing counsel', $2, $3, $4, $2)`, [
      SEED.firmId,
      dana,
      SEED.clients.bellhaven,
      SEED.matters.contractDispute,
    ]);
    expect(await ask(meeting, "Call opposing counsel")).toMatchObject({ ok: false, similar: expect.any(Object) });
    expect(await ask(meeting, "Call opposing counsel", { anyway: true })).toMatchObject({ ok: true });
  });

  it("takes the note it came from, and refuses a colleague's private note", async () => {
    const meeting = await meetingOf("Kickoff: Bellhaven contract dispute");
    const saved = await as(sam, () => saveNote({ meetingId: meeting, noteId: null, body: "Draft the tolling agreement", visibility: "private" }));
    expect(saved.ok).toBe(true);
    const noteId = (saved as { id: string }).id;
    expect(await as(dana, () => ask(meeting, "Draft the tolling agreement", { noteId }))).toEqual({ ok: false, message: "The owner, the meeting or the note was removed. Check it and try again." });
    expect(await as(sam, () => ask(meeting, "Draft the tolling agreement", { noteId }))).toMatchObject({ ok: true });
  });

  it("asks for the words, a title and a due date, and refuses a meeting the person can't open", async () => {
    const meeting = await meetingOf("Preliminary conference");
    expect(await ask(meeting, "   ")).toEqual({ ok: false, message: "Select the words the task comes from." });
    expect(await ask(meeting, "Prepare the witness list", { title: " " })).toEqual({ ok: false, field: "title", message: "Give the task a title." });
    expect(await ask(meeting, "Prepare the witness list", { dueAt: "Monday" })).toEqual({ ok: false, field: "dueAt", message: "Choose when it's due." });
    const walled = await as(dana, () => meetingOf("Ridgeway diligence review"));
    expect(await as(priya, () => ask(walled, "Pull the cap table"))).toEqual({ ok: false, message: "That meeting can't be found." });
  });
});
