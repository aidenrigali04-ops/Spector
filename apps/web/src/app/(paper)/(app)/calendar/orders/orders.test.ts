import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * M2 Calendar, slice 7b: an amended scheduling order prepared, read, approved and rejected through Calendar's actions,
 * against a local Postgres with the seeded firm (Marrow & Lisle LLP). Dana owns the firm and organizes the matter's
 * events; Priya, a paralegal, prepares orders and is walled off the Ridgeway acquisition. Every event is invented.
 */

vi.setConfig({ testTimeout: 20_000 });

let db: SpectorDb | null = null;
const { dana, priya } = SEED.people;
const NAMES: Record<string, string> = { [dana]: "Dana Okafor", [priya]: "Priya Natarajan" };
let who: string = dana;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: NAMES[who],
    role: who === dana ? "owner" : "paralegal",
    firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));

const actions = await import("./actions");
const { matterOrders } = await import("@/server/calendar/orders");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
const MATTER = SEED.matters.contractDispute;
let dir: string;
let hearing: string;
let reply: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const dayOf = async (id: string) =>
  (await q<{ day: string }>("select to_char(private.deadline_due(e), 'YYYY-MM-DD') as day from public.events e where id = $1", [id]))[0]!.day;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-calendar-orders-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  [{ id: hearing }] = await q<{ id: string }>(
    `insert into public.events (workspace_id, kind, title, matter_id, organizer_id, created_by, all_day, starts_at, ends_at, time_zone)
     values ($1, 'hearing', 'Pretrial hearing', $2, $3, $3, false, '2027-05-11T14:00:00Z', '2027-05-11T15:00:00Z', 'America/New_York') returning id`,
    [SEED.firmId, MATTER, dana],
  );
  [{ id: reply }] = await q<{ id: string }>(
    `insert into public.events (workspace_id, kind, title, matter_id, organizer_id, created_by, responsible_id, all_day, start_date, end_date, time_zone)
     values ($1, 'deadline', 'Pretrial memorandum due', $2, $3, $3, $3, true, '2027-05-25', '2027-05-26', 'America/New_York') returning id`,
    [SEED.firmId, MATTER, dana],
  );
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

const ORDER = { matterId: MATTER, title: "Amended scheduling order", orderDate: "2027-04-20", amends: "Scheduling order of Mar 2", kind: "supersedes" as const };

describe("an amended scheduling order", () => {
  it("is prepared by a paralegal, waits, and lands whole when the attorney who may change every event approves it", async () => {
    who = priya;
    const made = await actions.prepareScheduleChange({
      ...ORDER,
      changes: [
        { event: hearing, date: "2027-06-08" },
        { event: reply, date: "2027-06-22" },
        { title: "Expert disclosures due", date: "2027-07-01" },
      ],
    });
    expect(made).toMatchObject({ ok: true });
    const id = (made as { id: string }).id;

    const seen = (await matterOrders(MATTER))!;
    expect(seen.movable.find((m) => m.id === hearing)).toMatchObject({ day: "2027-05-11", mayChange: false });
    const waiting = seen.changes.find((c) => c.id === id)!;
    expect(waiting).toMatchObject({ state: "pending", preparedBy: { id: priya, name: "Priya Natarajan" }, mayApply: false, mayReject: true });
    expect(waiting.rows.map((r) => [r.title, r.oldDate, r.newDate, r.adds])).toEqual([
      ["Pretrial hearing", "2027-05-11", "2027-06-08", false],
      ["Pretrial memorandum due", "2027-05-25", "2027-06-22", false],
      ["Expert disclosures due", null, "2027-07-01", true],
    ]);
    await expect(actions.applyScheduleChange(id)).resolves.toEqual({
      ok: false,
      message: "Only someone who may change every event approves the order. You may not change: Pretrial hearing, Pretrial memorandum due.",
    });
    expect(await dayOf(hearing)).toBe("2027-05-11");

    who = dana;
    expect((await matterOrders(MATTER))!.changes.find((c) => c.id === id)).toMatchObject({ mayApply: true, mayReject: true });
    await expect(actions.applyScheduleChange(id)).resolves.toEqual({ ok: true });
    expect([await dayOf(hearing), await dayOf(reply)]).toEqual(["2027-06-08", "2027-06-22"]);
    const after = (await matterOrders(MATTER))!.changes.find((c) => c.id === id)!;
    expect(after).toMatchObject({ state: "applied", decidedBy: { id: dana, name: "Dana Okafor" }, mayApply: false, mayReject: false });
    // The new deadline is on the calendar, and its row points at it.
    const added = after.rows[2]!.eventId!;
    expect(await dayOf(added)).toBe("2027-07-01");
    await expect(actions.applyScheduleChange(id)).resolves.toEqual({ ok: false, message: "That order was already applied." });
  });

  it("flags an event changed after the order was prepared, refuses to apply it, and is rejected with a reason", async () => {
    who = priya;
    const made = await actions.prepareScheduleChange({ ...ORDER, title: "Second amended order", changes: [{ event: hearing, date: "2027-06-15" }] });
    const id = (made as { id: string }).id;
    await q("update public.events set title = 'Pretrial hearing (in person)' where id = $1", [hearing]);
    who = dana;
    const waiting = (await matterOrders(MATTER))!.changes.find((c) => c.id === id)!;
    expect(waiting.rows[0]).toMatchObject({ changed: true });
    await expect(actions.applyScheduleChange(id)).resolves.toEqual({
      ok: false,
      // Named as the order lists it.
      message: "Changed since the order was prepared: Pretrial hearing. Prepare it again.",
    });
    expect(await dayOf(hearing)).toBe("2027-06-08");
    who = priya;
    await expect(actions.rejectScheduleChange(id, "Prepared against the old hearing.")).resolves.toEqual({ ok: true });
    expect((await matterOrders(MATTER))!.changes.find((c) => c.id === id)).toMatchObject({
      state: "rejected",
      decidedBy: { id: priya },
      decidedNote: "Prepared against the old hearing.",
    });
  });

  it("says what's wrong with an order that changes nothing, and keeps a walled matter out of reach", async () => {
    who = priya;
    await expect(actions.prepareScheduleChange({ ...ORDER, changes: [{ event: hearing, date: "2027-06-08" }] })).resolves.toEqual({
      ok: false,
      message: "Nothing changes: give at least one new date or new deadline.",
    });
    await expect(actions.prepareScheduleChange({ ...ORDER, title: "x".repeat(301), changes: [] })).resolves.toMatchObject({ ok: false });
    await expect(actions.prepareScheduleChange({ ...ORDER, matterId: SEED.matters.ridgewayAcquisition, changes: [{ title: "Closing", date: "2027-06-01" }] })).resolves.toEqual({
      ok: false,
      message: "That matter can't be found.",
    });
    await expect(matterOrders(SEED.matters.ridgewayAcquisition)).resolves.toBeNull();
  });

  it("says when the matter has more events than the form lists", async () => {
    who = dana;
    expect(await matterOrders(MATTER)).toMatchObject({ moreMovable: false });
    await db!.asServer((x) =>
      x.query(
        `insert into public.events (workspace_id, organizer_id, created_by, kind, title, matter_id, all_day, start_date, end_date, time_zone)
         select $1, $2, $2, 'hearing', 'Later hearing ' || n, $3, true, date '2028-01-01' + n, date '2028-01-02' + n, 'America/New_York' from generate_series(1, 500) n`,
        [SEED.firmId, dana, MATTER],
      ),
    );
    const seen = (await matterOrders(MATTER))!;
    expect(seen.moreMovable).toBe(true);
    expect(seen.movable).toHaveLength(500);
  });
});
