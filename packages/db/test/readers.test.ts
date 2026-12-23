import { READ_PAGE_SPAN_MAX, READ_PAGE_TEXT_MAX, READER_NAMES, type ReadRow, type ReaderName, type ScopedRead } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { ReadCursorError, readRecordPageSpan, readScoped, SEED, type Queryable, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * F track, slice 1: scoped readers. Bellhaven has two matters Dana and Priya can open (the contract dispute, the
 * lease renewal) and a walled one only Sam is on. Ridgeway's one matter is walled against Priya. Another firm has
 * its own member. Every fact below is made up.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const bellhaven = SEED.clients.bellhaven;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;
const walled = "5eed0000-0000-4000-8000-0000000a7799";
const outsider = "5eed0000-0000-4000-8000-00000000077e";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1272";
const recordA = "5eed0000-0000-4000-8000-0000000ec0a1";
const recordLease = "5eed0000-0000-4000-8000-0000000ec0a2";
const WINDOW = { from: "2031-03-03", days: 7 };

const PREFERENCE = "Reach Mr. Okafor by email only; no calls before 10 a.m.";
const CLIENT_WIDE = "Annual check-in held; nothing new to report.";
const OFFER = "The supplier offered $40,000 to settle.";
const DIAGNOSIS = "The warehouse manager was treated for a torn rotator cuff.";
const DISPUTE_NOTE = "Called the supplier's counsel about the delivery log.";
const STRATEGY = "Hold the renewal until the landlord answers on the roof.";
const WALLED_NOTE = "Internal review of the purchasing manager's emails.";
const PRIVATE_TITLE = "Partner review of the Ridgeway bid";
const DISPUTE_PRIVATE_TITLE = "Prepare the witness, privately";

let pg: TestPg;
let db: SpectorDb;
const as = (userId: string) => ({ userId, firmId });
type Read = Extract<ScopedRead, { sections: unknown }>;
const read = async (who: string, scope: { matterId: string } | { clientId: string }, opts: Parameters<typeof readScoped>[3] = {}) => {
  const r = await readScoped(db, as(who), scope, { ...WINDOW, ...opts });
  if (r.status === "not_found") throw new Error("not found");
  return r;
};
const rowsOf = (r: Read, reader: ReaderName): ReadRow[] => {
  const s = r.sections[reader];
  return s?.status === "ok" ? s.rows : [];
};
const text = (r: unknown) => JSON.stringify(r);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outsider@example.com");
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.query("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Bellhaven internal review', 'walled', $4)", [
    walled,
    firmId,
    bellhaven,
    sam,
  ]);
  await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'lead', $3) on conflict do nothing", [walled, firmId, sam]);

  const note = async (matter: string | null, body: string, marked: string | null = null) =>
    (
      await pg.query<{ id: string }>(
        `insert into public.activities (workspace_id, kind, client_id, matter_id, body, marked, created_by)
         values ($1, 'note', $2, $3, $4, $5, $6) returning id::text as id`,
        [firmId, bellhaven, matter, body, marked, dana],
      )
    ).rows[0]!.id;
  const pref = await note(null, PREFERENCE);
  await pg.query("insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by) values ($1, 'client', $2, $3, $4)", [firmId, bellhaven, pref, dana]);
  await note(null, CLIENT_WIDE);
  await note(dispute, OFFER, "offer");
  await note(dispute, DIAGNOSIS, "medical");
  await note(dispute, DISPUTE_NOTE);
  await note(lease, STRATEGY, "strategy");
  await note(walled, WALLED_NOTE);

  const task = (matter: string | null, title: string) =>
    pg.query("insert into public.tasks (workspace_id, title, assignee_id, client_id, matter_id, created_by) values ($1, $2, $3, $4, $5, $3)", [firmId, title, dana, bellhaven, matter]);
  await task(dispute, "Dispute: request the delivery log");
  await task(dispute, "Dispute: draft the demand letter");
  await task(dispute, "Dispute: calendar the reply date");
  await task(lease, "Lease: read the renewal clause");
  await task(null, "Client-wide: send the engagement survey");

  const event = (o: { matter: string; client: string; title: string; organizer: string; visibility?: string; kind?: string; at: string }) =>
    pg.query(
      `insert into public.events (workspace_id, kind, title, client_id, matter_id, organizer_id, created_by, visibility, all_day, starts_at, ends_at, time_zone)
       values ($1, $2::public.event_kind, $3, $4, $5, $6, $6, $7, false, $8::timestamptz, $8::timestamptz + interval '1 hour', 'America/New_York')`,
      [firmId, o.kind ?? "meeting", o.title, o.client, o.matter, o.organizer, o.visibility ?? "default", o.at],
    );
  await event({ matter: dispute, client: bellhaven, title: "Dispute: call with the supplier", organizer: dana, at: "2031-03-04T15:00:00Z" });
  await event({ matter: dispute, client: bellhaven, title: DISPUTE_PRIVATE_TITLE, organizer: sam, visibility: "private", at: "2031-03-05T15:00:00Z" });
  await event({ matter: lease, client: bellhaven, title: "Lease: hearing on the renewal", organizer: dana, kind: "hearing", at: "2031-03-04T18:00:00Z" });
  await event({ matter: ridgeway, client: SEED.clients.ridgeway, title: PRIVATE_TITLE, organizer: sam, visibility: "private", at: "2031-03-06T15:00:00Z" });
  await event({ matter: dispute, client: bellhaven, title: "Dispute: outside the window", organizer: dana, at: "2031-05-04T15:00:00Z" });
  for (const [matter, title] of [[lease, "Lease: notice of renewal due"], [dispute, "Dispute: answer due"]] as const)
    await pg.query(
      `insert into public.events (workspace_id, kind, title, client_id, matter_id, organizer_id, created_by, responsible_id, all_day, start_date, end_date, time_zone)
       values ($1, 'deadline', $2, $3, $4, $5, $5, $5, true, '2031-03-05', '2031-03-06', 'America/New_York')`,
      [firmId, title, bellhaven, matter, dana],
    );

  const doc = (matter: string | null, title: string) =>
    pg.query("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5)", [firmId, bellhaven, matter, title, dana]);
  await doc(dispute, "F1 dispute memo");
  await doc(lease, "F1 lease memo");
  const agreement = (matter: string | null, title: string) =>
    pg.query("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5)", [firmId, bellhaven, matter, title, dana]);
  await agreement(dispute, "F1 dispute engagement letter");
  await agreement(lease, "F1 lease engagement letter");

  const record = async (id: string, matter: string, name: string, pages: number) => {
    await pg.query(
      `insert into public.evidence_files (id, workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, kind, received_on, status, page_count, uploaded_by)
       values ($1, $2, $3, $4, $5, 1000, 'application/pdf', $6, 'other', '2031-02-01', 'ready', $7, $8)`,
      [id, firmId, matter, name, id.replaceAll("-", "").padEnd(64, "0"), `records/${id}.pdf`, pages, dana],
    );
    for (let n = 1; n <= pages; n++) {
      await pg.query("insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality) values ($1, $2, $3, $4, $5, 'layer', 'ok')", [
        id,
        firmId,
        matter,
        n,
        n === 2 ? "x".repeat(READ_PAGE_TEXT_MAX + 500) : `${name}, page ${n}`,
      ]);
    }
  };
  await record(recordA, dispute, "Delivery log", 8);
  await record(recordLease, lease, "Lease as signed", 2);
});

describe("what a matter read gives", () => {
  it("gives the matter's own rows from every reader, each with a source, a revision and a time", async () => {
    const r = await read(dana, { matterId: dispute });
    expect(r.status).toBe("ok");
    expect(r.scope).toEqual({ kind: "matter", clientId: bellhaven, matterId: dispute });
    expect(Object.keys(r.sections).sort()).toEqual([...READER_NAMES].sort());
    for (const name of READER_NAMES) {
      const s = r.sections[name]!;
      expect(s.status, name).toBe("ok");
      expect(Number.isNaN(Date.parse(s.retrievedAt))).toBe(false);
      for (const row of rowsOf(r, name)) {
        expect(row.source.id.length).toBeGreaterThan(0);
        if (row.source.kind !== "busy") expect(row.revision, `${name} revision`).toMatch(/^\d/);
      }
    }
    expect(rowsOf(r, "client").map((x) => x.value.name)).toEqual(["Bellhaven Marine Supply Inc."]);
    expect(rowsOf(r, "matter").map((x) => x.source.id)).toEqual([dispute]);
    expect(rowsOf(r, "tasks").every((x) => typeof x.value.assigneeName === "string" && (x.value.assigneeName as string).length > 0)).toBe(true);
    expect(rowsOf(r, "tasks").map((x) => x.value.title).sort()).toEqual(["Dispute: calendar the reply date", "Dispute: draft the demand letter", "Dispute: request the delivery log"]);
    expect(rowsOf(r, "docs").map((x) => x.value.title)).toContain("F1 dispute memo");
    expect(rowsOf(r, "records").map((x) => x.value.name)).toEqual(["Delivery log"]);
  });

  it("only the communication preference crosses matters", async () => {
    const d = await read(dana, { matterId: dispute });
    const bodies = rowsOf(d, "activity").map((x) => x.value.body);
    expect(bodies.sort()).toEqual([DIAGNOSIS, DISPUTE_NOTE, OFFER, PREFERENCE].sort());
    const crossing = rowsOf(d, "activity").filter((x) => x.value.crossesMatters);
    expect(crossing.map((x) => [x.value.body, x.value.role])).toEqual([[PREFERENCE, "communication_preference"]]);

    const l = await read(dana, { matterId: lease });
    expect(rowsOf(l, "activity").map((x) => x.value.body).sort()).toEqual([PREFERENCE, STRATEGY].sort());
    const all = text(l);
    for (const leak of [OFFER, DIAGNOSIS, DISPUTE_NOTE, CLIENT_WIDE, WALLED_NOTE, "Dispute:", "F1 dispute", "Delivery log"]) expect(all).not.toContain(leak);
    expect(text(d)).not.toContain("Lease:");
    expect(text(d)).not.toContain(STRATEGY);
  });

  it("a note pinned to the client but written on one matter does not cross", async () => {
    const pinned = (await pg.query<{ id: string }>("select activity_id::text as id from public.record_pins where object = 'client' and record_id = $1", [bellhaven])).rows[0]!.id;
    const onDispute = (await pg.query<{ id: string }>("select id::text as id from public.activities where body = $1", [DISPUTE_NOTE])).rows[0]!.id;
    await pg.query("update public.record_pins set activity_id = $2 where object = 'client' and record_id = $1", [bellhaven, onDispute]);
    try {
      const l = await read(dana, { matterId: lease }, { readers: ["activity"] });
      expect(rowsOf(l, "activity").map((x) => x.value.body)).toEqual([STRATEGY]);
    } finally {
      await pg.query("update public.record_pins set activity_id = $2 where object = 'client' and record_id = $1", [bellhaven, pinned]);
    }
  });

  it("a client read gives the client-wide rows and names only the matters the member can open", async () => {
    const r = await read(priya, { clientId: bellhaven });
    expect(r.status).toBe("ok");
    expect(r.gaps).toEqual([]);
    expect(rowsOf(r, "activity").map((x) => x.value.body).sort()).toEqual([CLIENT_WIDE, PREFERENCE].sort());
    expect(rowsOf(r, "activity").some((x) => x.value.crossesMatters)).toBe(false);
    expect(rowsOf(r, "tasks").map((x) => x.value.title)).toEqual(["Client-wide: send the engagement survey"]);
    expect(rowsOf(r, "matter").map((x) => x.source.id).sort()).toEqual([dispute, lease].sort());
    expect(r.sections.records!.status).toBe("empty");
    const all = text(r);
    for (const leak of [OFFER, DIAGNOSIS, STRATEGY, WALLED_NOTE, "internal review", "Dispute: request"]) expect(all).not.toContain(leak);
  });
});

describe("who is refused, and how", () => {
  it("another firm, a walled matter, a missing one and a deleted one all read as not found, alike", async () => {
    const nf = { status: "not_found" };
    expect(await readScoped(db, { userId: outsider, firmId: otherFirm }, { matterId: dispute })).toEqual(nf);
    expect(await readScoped(db, { userId: outsider, firmId }, { matterId: dispute })).toEqual(nf);
    expect(await readScoped(db, { userId: outsider, firmId }, { clientId: bellhaven })).toEqual(nf);
    expect(await readScoped(db, as(priya), { matterId: ridgeway })).toEqual(nf);
    expect(await readScoped(db, as(priya), { matterId: walled })).toEqual(nf);
    expect(await readScoped(db, as(dana), { matterId: "5eed0000-0000-4000-8000-00000000dead" })).toEqual(nf);
    expect(await readScoped(db, as(dana), { matterId: "not-an-id" })).toEqual(nf);
    expect(await readRecordPageSpan(db, as(priya), { matterId: ridgeway, recordId: recordA, from: 1 })).toEqual(nf);
    expect(await readRecordPageSpan(db, { userId: outsider, firmId: otherFirm }, { matterId: dispute, recordId: recordA, from: 1 })).toEqual(nf);
  });
});

describe("gaps are named", () => {
  it("with the calendar switched off, the read is partial and says so", async () => {
    const r = await read(dana, { matterId: dispute }, { off: ["calendar"] });
    expect(r.status).toBe("partial");
    expect(r.gaps).toEqual([{ reader: "calendar", reason: "off" }]);
    expect(r.sections.calendar).toMatchObject({ status: "unavailable", reason: "off" });
    expect(r.sections.tasks!.status).toBe("ok");
  });

  it("a reader that fails is a gap, never an empty answer, and the others still answer", async () => {
    const failing: SpectorDb = {
      ...db,
      asMember: (userId, fn) =>
        db.asMember(userId, (q) =>
          fn({
            query: (sql: string, params?: unknown[]) => (sql.includes("public.events") ? Promise.reject(new Error("calendar is down")) : q.query(sql, params)),
          } as Queryable),
        ),
    };
    const r = await readScoped(failing, as(dana), { matterId: dispute }, WINDOW);
    if (r.status === "not_found") throw new Error("not found");
    expect(r.status).toBe("partial");
    expect(r.gaps).toEqual([{ reader: "calendar", reason: "failed" }]);
    expect(r.sections.calendar!.status).toBe("unavailable");
    expect(r.sections.activity!.status).toBe("ok");
  });

  it("empty is its own answer, and every reader off is unavailable", async () => {
    const quiet = await read(dana, { matterId: ridgeway }, { readers: ["tasks", "records"] });
    expect(quiet.status).toBe("ok");
    expect(quiet.sections.tasks!.status).toBe("empty");
    expect(quiet.gaps).toEqual([]);
    const down = await read(dana, { matterId: dispute }, { readers: ["tasks", "docs"], off: ["tasks", "docs"] });
    expect(down.status).toBe("unavailable");
  });
});

describe("the calendar", () => {
  it("gives the matter's events in the window and nothing from another matter", async () => {
    const r = await read(dana, { matterId: dispute }, { readers: ["calendar"] });
    const events = rowsOf(r, "calendar").filter((x) => !x.value.busyOnly);
    // The seed's own repeating events on the matter may sit in the window too.
    expect(events.map((x) => x.value.title)).toContain("Dispute: call with the supplier");
    expect(events.map((x) => x.value.title)).not.toContain("Dispute: outside the window");
    const due = events.find((x) => x.value.title === "Dispute: answer due")!;
    expect(due.value).toMatchObject({ kind: "deadline", allDay: true, startDate: "2031-03-05", responsibleId: dana, doneAt: null });
    expect(events.map((x) => x.value.title)).not.toContain("Lease: notice of renewal due");
    expect(events.every((x) => x.source.kind === "event" && x.revision !== null)).toBe(true);
    expect(text(r)).not.toContain("Lease:");
  });

  it("a busy-only entry says whose calendar and when, and no title, guest, client or matter", async () => {
    // Priya is not on Ridgeway and was not invited to Sam's private preparation: both show only as Sam being busy.
    const r = await read(priya, { matterId: dispute }, { readers: ["calendar"] });
    const busy = rowsOf(r, "calendar").filter((x) => x.value.busyOnly);
    const when = busy.map((x) => `${x.value.memberId} ${x.value.startsAt}`);
    expect(when).toContain(`${sam} 2031-03-05T15:00:00.000000Z`);
    expect(when).toContain(`${sam} 2031-03-06T15:00:00.000000Z`);
    // The lease hearing, which Priya can read, takes Dana's time too: on this matter's read it is a time and no more.
    expect(when).toContain(`${dana} 2031-03-04T18:00:00.000000Z`);
    expect(r.sections.calendar).toMatchObject({ status: "ok", truncated: false });
    expect(busy.every((b) => typeof b.value.memberName === "string" && (b.value.memberName as string).length > 0)).toBe(true);
    for (const b of busy) {
      expect(Object.keys(b.value).sort()).toEqual(["allDay", "busyOnly", "endDate", "endsAt", "memberId", "memberName", "recurrence", "skips", "startDate", "startsAt"]);
      expect(b.revision).toBeNull();
      expect(b.source.href).toBeNull();
    }
    const all = text(r);
    for (const leak of [PRIVATE_TITLE, DISPUTE_PRIVATE_TITLE, "Ridgeway", ridgeway, SEED.clients.ridgeway, "Lease:", lease]) expect(all).not.toContain(leak);
  });

  it("a changed occurrence of a deleted series is gone with it, and a live series names its skips", async () => {
    const series = "5eed0000-0000-4000-8000-0000000e5e01";
    const moved = "5eed0000-0000-4000-8000-0000000e5e02";
    await pg.query(
      `insert into public.events (id, workspace_id, kind, title, client_id, matter_id, organizer_id, created_by, all_day, starts_at, ends_at, time_zone, recurrence)
       values ($1, $2, 'meeting', 'Dispute: weekly stand-up', $3, $4, $5, $5, false, '2031-02-25T14:00:00Z', '2031-02-25T14:30:00Z', 'America/New_York', 'FREQ=WEEKLY;BYDAY=TU')`,
      [series, firmId, bellhaven, dispute, dana],
    );
    await pg.query(
      `insert into public.events (id, workspace_id, kind, title, client_id, matter_id, organizer_id, created_by, all_day, starts_at, ends_at, time_zone, series_id, occurrence)
       values ($1, $2, 'meeting', 'Dispute: stand-up, moved', $3, $4, $5, $5, false, '2031-03-05T19:00:00Z', '2031-03-05T19:30:00Z', 'America/New_York', $6, '2031-03-04T14:00:00.000Z')`,
      [moved, firmId, bellhaven, dispute, dana, series],
    );
    const titles = async () => rowsOf(await read(dana, { matterId: dispute }, { readers: ["calendar"] }), "calendar").filter((x) => !x.value.busyOnly);
    const live = await titles();
    expect(live.map((x) => x.value.title)).toContain("Dispute: stand-up, moved");
    const parent = live.find((x) => x.source.id === series)!;
    expect(parent.value.recurrence).toBe("FREQ=WEEKLY;BYDAY=TU");
    expect((parent.value.skips as string[]).length).toBe(1);
    await pg.query("update public.events set deleted_at = now(), deleted_by = $2 where id = $1", [series, dana]);
    const after = (await titles()).map((x) => x.value.title);
    expect(after).not.toContain("Dispute: weekly stand-up");
    expect(after).not.toContain("Dispute: stand-up, moved");
  });

  it("pages the calendar soonest first, without repeats", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const s = (await read(dana, { matterId: dispute }, { readers: ["calendar"], limit: 1, cursor })).sections.calendar!;
      if (s.status !== "ok") throw new Error(s.status);
      const events = s.rows.filter((x) => !x.value.busyOnly);
      seen.push(...events.map((x) => x.source.id));
      if (cursor !== undefined) expect(s.rows.some((x) => x.value.busyOnly)).toBe(false);
      if (!s.nextCursor) break;
      cursor = s.nextCursor;
    }
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
    const all = rowsOf(await read(dana, { matterId: dispute }, { readers: ["calendar"] }), "calendar").filter((x) => !x.value.busyOnly);
    expect(seen).toEqual(all.map((x) => x.source.id));
  });
});

describe("agreements, docs and records", () => {
  it("an agreement gives its title, status and version, and nothing that signs", async () => {
    const r = await read(dana, { matterId: dispute }, { readers: ["agreements", "docs"] });
    const mine = rowsOf(r, "agreements").find((x) => x.value.title === "F1 dispute engagement letter")!;
    expect(mine.value.status).toBe("draft");
    expect(mine.revision).toBe("0");
    for (const row of rowsOf(r, "agreements")) expect(Object.keys(row.value).sort()).toEqual(["completedAt", "sentAt", "status", "title", "updatedAt"]);
    for (const row of rowsOf(r, "docs")) expect(Object.keys(row.value).sort()).toEqual(["ownerId", "ownerName", "title", "updatedAt"]);
    expect(text(r)).not.toMatch(/token|hash|content|link_path/i);
  });

  it("records give dated details; pages come in short, capped runs from the matter named", async () => {
    const r = await read(dana, { matterId: dispute }, { readers: ["records"] });
    expect(rowsOf(r, "records")[0]!.value).toEqual({ name: "Delivery log", kind: "other", receivedOn: "2031-02-01", documentDate: null, status: "ready", pageCount: 8, pagesFlagged: null });
    expect(text(r)).not.toMatch(/storage|sha256|page 1/);

    const span = await readRecordPageSpan(db, as(dana), { matterId: dispute, recordId: recordA, from: 1, to: 8 });
    if (span.status !== "ok") throw new Error(span.status);
    expect(span.rows.map((x) => x.value.page)).toEqual([1, 2, 3, 4, 5]);
    expect(span.rows.length).toBe(READ_PAGE_SPAN_MAX);
    expect((span.rows[1]!.value.text as string).length).toBe(READ_PAGE_TEXT_MAX);
    expect(span.rows[1]!.value.truncated).toBe(true);
    expect(span.rows[0]!.value.truncated).toBe(false);
    expect(span.rows[0]!.revision).toBe("1");

    expect((await readRecordPageSpan(db, as(dana), { matterId: dispute, recordId: recordA, from: 40 })).status).toBe("empty");
    // The lease's record asked for through the dispute: not found, though Dana can read both.
    expect(await readRecordPageSpan(db, as(dana), { matterId: dispute, recordId: recordLease, from: 1 })).toEqual({ status: "not_found" });
    expect(await readRecordPageSpan(db, as(dana), { matterId: dispute, recordId: recordA, from: 1 }, { off: ["records"] })).toMatchObject({ status: "unavailable", reason: "off" });
  });
});

describe("paging and reading only", () => {
  it("pages one reader with a cursor, without repeats, and refuses a cursor that isn't one", async () => {
    const first = await read(dana, { matterId: dispute }, { readers: ["tasks"], limit: 2 });
    const s1 = first.sections.tasks!;
    if (s1.status !== "ok" || !s1.nextCursor) throw new Error("no cursor");
    expect(s1.rows.length).toBe(2);
    const second = await read(dana, { matterId: dispute }, { readers: ["tasks"], limit: 2, cursor: s1.nextCursor });
    const s2 = second.sections.tasks!;
    if (s2.status !== "ok") throw new Error(s2.status);
    expect(s2.nextCursor).toBeNull();
    expect(new Set([...s1.rows, ...s2.rows].map((x) => x.source.id)).size).toBe(3);
    // Notes: the pinned preference comes once, on the first page only.
    const notes: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const s = (await read(dana, { matterId: dispute }, { readers: ["activity"], limit: 2, cursor })).sections.activity!;
      if (s.status !== "ok") throw new Error(s.status);
      notes.push(...s.rows.map((x) => x.value.body as string));
      if (!s.nextCursor) break;
      cursor = s.nextCursor;
    }
    expect(notes.sort()).toEqual([DIAGNOSIS, DISPUTE_NOTE, OFFER, PREFERENCE].sort());
    await expect(readScoped(db, as(dana), { matterId: dispute }, { readers: ["tasks"], cursor: "nonsense" })).rejects.toBeInstanceOf(ReadCursorError);
  });

  it("every statement a read runs is a select", async () => {
    const seen: string[] = [];
    const watching: SpectorDb = {
      ...db,
      asMember: (userId, fn) =>
        db.asMember(userId, (q) =>
          fn({
            query: (sql: string, params?: unknown[]) => {
              seen.push(sql);
              return q.query(sql, params);
            },
          } as Queryable),
        ),
    };
    await readScoped(watching, as(dana), { matterId: dispute }, WINDOW);
    await readScoped(watching, as(dana), { clientId: bellhaven }, WINDOW);
    await readRecordPageSpan(watching, as(dana), { matterId: dispute, recordId: recordA, from: 1 });
    expect(seen.length).toBeGreaterThan(16);
    for (const sql of seen) {
      expect(sql.trim().toLowerCase()).toMatch(/^(select|with)\b/);
      expect(sql).not.toMatch(/\b(insert|update|delete|truncate|merge|call)\b/i);
    }
    const repo = await import("../src/repo/readers");
    expect(Object.keys(repo).filter((k) => /^(write|save|create|update|delete|set|add|remove)/i.test(k))).toEqual([]);
  });
});
