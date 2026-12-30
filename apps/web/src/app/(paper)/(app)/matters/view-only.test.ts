import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { conversationShares, createConversation, createWorkflowRun, fileCheck, fileConversation, getWorkflowRun, openLocalDb, seedLocalFirm, SEED, setConversationShares, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A matter shared with somebody to view, through the pages' own actions: each says so in the same words, a change to
 * many leaves it as it is, and what's their own still works. Against a local Postgres on disk with the seeded firm. The
 * guard itself is proven table by table in packages/db/test/view-only.test.ts. Most tests
 * write the share themselves; the last ones give it, change it and ask for more as the pages do.
 *
 * Dana owns the firm and leads the matter. Alex is an attorney on no matter's team.
 */

let db: SpectorDb | null = null;
const { dana, sam } = SEED.people;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00";
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [ALEX]: "attorney" };
let signedIn: string = dana;

const viewer = () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" } });
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/member", async (original) => ({ ...(await original<typeof import("@/lib/member")>()), requireMember: async () => ({ userId: signedIn, firmId: SEED.firmId, role: ROLES[signedIn] }) }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({ administers: (role: string) => role === "owner" || role === "admin", getViewer: async () => viewer() }));

const { addPerson, createMatter, unlinkPerson } = await import("../clients/connect-actions");
const { saveProperty } = await import("../clients/property-actions");
const { bulkDelete, bulkUpdate } = await import("../clients/bulk-actions");
const { logActivity, pinNote } = await import("../clients/activity-actions");
const { createTask, editTask, setTaskDone } = await import("../clients/task-actions");
const { createWaitingItem } = await import("../clients/follow-through-actions");
const { deleteRecord, setFollowing } = await import("../clients/record-actions");
const { addParty, checkConflicts, moveMatter } = await import("./actions");
const { viewOnly } = await import("@/server/crm/view-only");
const docs = await import("../docs/actions");
const { saveDocumentText } = await import("@/server/docs/save");
const { lockDocument } = await import("@/server/docs/locks");
const { changeComments } = await import("@/server/docs/comments");
const { changeShares } = await import("@/server/docs/shares");
const { listRecentDocuments } = await import("@/server/docs/queries");
const { parseDocsHomeQuery } = await import("@spector/core/docs");
const tables = await import("../review-tables/actions");
const records = await import("./[id]/records/actions");
const reviews = await import("./[id]/records/review-actions");
const calendar = await import("../calendar/actions");
const meetings = await import("../meetings/actions");
const { meetingDetail } = await import("@/server/meetings/queries");
const discovery = await import("./[id]/discovery/actions");
const offers = await import("./[id]/negotiations/actions");
const { theoryAction } = await import("./[id]/theory/actions");
const { agreementAction } = await import("../agreements/actions");
const invoices = await import("../invoices/actions");
const time = await import("../invoices/time/actions");
const { releaseAction } = await import("./[id]/outbox/actions");
const { inviteToPortal } = await import("@/server/portal/people");
const { sendIntakeForm } = await import("@/server/intake-links");
const { billableMattersOn } = await import("@/server/billing/invoices");
const { timeMattersOn } = await import("@/server/billing/time");
const { channelView, recordChannel } = await import("@/server/messages/channel");
const { findChannels } = await import("@/server/messages/channels");
const { followedThreads } = await import("@/server/messages/threads");
const { unreadConversations } = await import("@/server/messages/unreads");
const channels = await import("@/server/messages/channel-actions");
const { setTopic } = await import("@/server/messages/actions");
const { makeTask } = await import("@/server/messages/task-actions");
const { readConversation } = await import("@/server/messages/sidebar-actions");
const { filingTargets } = await import("../checks/actions");
const { approveFactAction } = await import("./[id]/actions");
const { addNoteFromChat } = await import("@/lib/client-notes-from-chat");
const { asViewer } = await import("@/server/sql");
const { workItemsOn } = await import("@/server/billing/time");
const { clientForAgreementOn } = await import("@/server/agreements/queries");
const { accessAction } = await import("../settings/access/actions");
const { accessPageOn, matterAccessOn } = await import("@/server/access");
const { inbox } = await import("@/server/notifications");
const { noticeText } = await import("@/components/shell/notifications");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const MATTER = "You can view this matter, not change it.";
const CLIENT = "You can view this client, not change it.";
let dir: string;
let n = 0;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = async <T,>(who: string, run: () => Promise<T>): Promise<T> => {
  signedIn = who;
  try {
    return await run();
  } finally {
    signedIn = dana;
  }
};

/** A client of its own with a matter only its team opens, which Dana leads. */
async function make(): Promise<{ client: string; matter: string }> {
  const client = (await q<{ id: string }>(
    "insert into public.clients (workspace_id, kind, name, status, responsible_id, created_by) values ($1, 'organization', $2, 'client', $3, $3) returning id",
    [SEED.firmId, `Marlowe Freight ${++n}`, dana]))[0]!.id;
  const made = await createMatter({ clientId: client, name: `Lease ${n}`, number: `V-${n}`, practiceArea: null, leadId: dana });
  if (!made.ok) throw new Error(made.message);
  return { client, matter: made.id };
}
const share = (at: { matter?: string; client?: string }, level: "viewer" | "member" = "viewer") =>
  q("insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, level, granted_by, created_at) values ($1, $2, $3, $4, $5, $6, now())", [
    SEED.firmId, ALEX, at.matter ?? null, at.client ?? null, level, dana,
  ]);
const held = async (m: string) => (await q<{ jurisdiction: string | null; gone: boolean }>("select jurisdiction, deleted_at is not null as gone from public.matters where id = $1", [m]))[0];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-view-only-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'alex@example.com')", [ALEX]);
  await q("insert into public.profiles (id, email, display_name) values ($1, 'alex@example.com', 'Alex Kim') on conflict (id) do update set display_name = 'Alex Kim'", [ALEX]);
  await q("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '1 day')", [SEED.firmId, ALEX]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

const task = (matter: string, assigneeId: string, title = "Call the clerk") =>
  ({ title, dueAt: null, reminder: "none" as const, assigneeId, target: { object: "matter" as const, id: matter } });

describe("what the page asks", () => {
  it("says who can only look, and who to ask", async () => {
    const { client, matter } = await make();
    await share({ matter });
    expect(await as(ALEX, () => viewOnly("matter", matter))).toEqual({ ask: "Dana Okafor", request: { matterId: matter, asked: false } });
    expect(await as(ALEX, () => viewOnly("client", client))).toEqual({ ask: "Dana Okafor", request: null });
    expect([await viewOnly("matter", matter), await viewOnly("client", client)]).toEqual([null, null]);
    // Nobody leads it, or is responsible for the client: whoever shared it.
    await q("update public.matters set lead_id = null where id = $1", [matter]);
    await q("update public.clients set responsible_id = null where id = $1", [client]);
    await q("update public.access_grants set granted_by = $2 where matter_id = $1", [matter, sam]);
    expect(await as(ALEX, () => viewOnly("matter", matter))).toMatchObject({ ask: "Sam Reyes" });
    expect(await as(ALEX, () => viewOnly("client", client))).toMatchObject({ ask: "Sam Reyes" });
    // Shared to work on as well: it's theirs to change.
    await share({ client }, "member");
    expect(await as(ALEX, () => viewOnly("matter", matter))).toBeNull();
    expect(await viewOnly("matter", "not-an-id")).toBeNull();
  });
});

describe("a matter somebody can view", () => {
  it("is refused in the same words wherever they'd change it", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const made = await createTask(task(matter, dana));
    if (!made.ok) throw new Error(made.message);
    const [t] = await q<{ id: string }>("select id from public.tasks where matter_id = $1", [matter]);
    const [note] = await q<{ id: string }>("insert into public.activities (workspace_id, matter_id, kind, body, created_by) values ($1, $2, 'note', 'Read first', $3) returning id", [SEED.firmId, matter, dana]);
    const [stage] = await q<{ now: string; next: string }>(
      `select m.intake_stage_id as now, (select s.id from public.pipeline_stages s where s.pipeline_id = c.pipeline_id and s.position > c.position order by s.position limit 1) as next
       from public.matters m join public.pipeline_stages c on c.id = m.intake_stage_id where m.id = $1`, [matter]);
    const target = { object: "matter" as const, id: matter };

    await as(ALEX, async () => {
      const said = {
        property: await saveProperty({ ...target, property: "jurisdiction", expected: null, value: "NY" }),
        task: await createTask(task(matter, ALEX)),
        edit: await editTask(t!.id, task(matter, dana, "Mine")),
        done: await setTaskDone(t!.id, true),
        pin: await pinNote(target, note!.id),
        party: await addParty({ matterId: matter, role: "witness", who: { kind: "organization", name: "Tidewater Freight" } }),
        another: await createMatter({ clientId: client, name: "Another", number: `V-${++n}`, practiceArea: null, leadId: ALEX }),
      };
      for (const [what, r] of Object.entries(said)) {
        expect([what, r]).toEqual([what, expect.objectContaining({ ok: false, message: what === "another" ? CLIENT : MATTER })]);
      }
      expect(await moveMatter({ id: matter, stageId: stage!.next, expectedStageId: stage!.now })).toEqual({ ok: false, reason: "view_only" });
      expect(await checkConflicts(matter)).toEqual({ ok: false, reason: "view_only" });
      expect(await deleteRecord(target)).toEqual({ ok: false, reason: "view_only" });
      // Theirs: following it, for what they hear of.
      expect(await setFollowing(target, true)).toEqual({ ok: true });
    });
    expect(await held(matter)).toEqual({ jurisdiction: null, gone: false });
    expect(await q("select title, completed_at from public.tasks where matter_id = $1", [matter])).toEqual([{ title: "Call the clerk", completed_at: null }]);
  });

  it("leaves its client as it is too, and who its contacts are", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const [ines] = await q<{ id: string }>("insert into public.people (workspace_id, client_id, first_name, created_by) values ($1, $2, 'Ines', $3) returning id", [SEED.firmId, client, dana]);
    await as(ALEX, async () => {
      expect(await saveProperty({ object: "client", id: client, property: "industry", expected: null, value: "Freight" })).toEqual({ ok: false, reason: "invalid", message: CLIENT });
      expect(await unlinkPerson({ clientId: client, personId: ines!.id })).toEqual({ ok: false, message: CLIENT });
      expect(await addPerson({ clientId: client, firstName: "Omar", roles: [] })).toEqual({ ok: false, message: CLIENT });
    });
    expect(await q("select first_name from public.people where client_id = $1", [client])).toEqual([{ first_name: "Ines" }]);
  });

  it("isn't given to them to work on, and whoever tries is told what to do first", async () => {
    const { matter } = await make();
    await share({ matter });
    const FIRST = "They can view this matter, not work on it. Share it with them to work on first.";
    expect(await createTask(task(matter, ALEX))).toEqual({ ok: false, message: FIRST });
  });
});

describe("a change to many", () => {
  it("does the ones they work on, leaves the ones they view, and says how many", async () => {
    const [seen, own, other] = [await make(), await make(), await make()];
    await share({ matter: seen.matter });
    await share({ matter: own.matter }, "member");
    const set = (ids: string[]) => as(ALEX, () => bulkUpdate({ object: "matter", target: { ids }, property: "jurisdiction", value: "NY" }));
    expect(await set([seen.matter, own.matter])).toMatchObject({ ok: true, changed: 1, viewed: 1, undo: [{ before: null, ids: [own.matter] }] });
    expect([(await held(seen.matter))!.jurisdiction, (await held(own.matter))!.jurisdiction]).toEqual([null, "NY"]);
    expect(await set([seen.matter])).toMatchObject({ ok: true, changed: 0, unchanged: 0, viewed: 1, undo: [] });
    // Everybody else's changes are as they were.
    expect(await bulkUpdate({ object: "matter", target: { ids: [seen.matter, other.matter] }, property: "jurisdiction", value: "NJ" })).toMatchObject({ ok: true, changed: 2 });

    const gone = await as(ALEX, () => bulkDelete({ object: "matter", target: { ids: [seen.matter, own.matter] } }));
    expect(gone).toMatchObject({ ok: true, deleted: { ids: [own.matter] }, refused: [{ id: seen.matter, reason: "view_only" }] });
    expect([(await held(seen.matter))!.gone, (await held(own.matter))!.gone]).toEqual([false, true]);
  });

  it("does the same for clients", async () => {
    const [seen, own] = [await make(), await make()];
    await share({ client: seen.client });
    await share({ client: own.client }, "member");
    const set = await as(ALEX, () => bulkUpdate({ object: "client", target: { ids: [seen.client, own.client] }, property: "industry", value: "Freight" }));
    expect(set).toMatchObject({ ok: true, changed: 1, viewed: 1 });
    expect(await q("select id from public.clients where industry = 'Freight' and id = any($1::uuid[])", [[seen.client, own.client]])).toEqual([{ id: own.client }]);
  });
});

it("a wait and a note say it too", async () => {
  const { matter } = await make();
  await share({ matter });
  await as(ALEX, async () => {
    const wait = await createWaitingItem({ matterId: matter, expectedResult: "Signed lease", counterparty: "Acme", ownerId: dana, reviewOn: "2027-01-15" });
    const note = await logActivity({ kind: "note", target: { object: "matter", id: matter }, body: "Spoke to them" });
    expect([wait, note]).toEqual([{ ok: false, message: MATTER }, { ok: false, message: MATTER }]);
  });
});

describe("its documents and records", () => {
  const ANCHOR = { quote: "Rent", prefix: "", suffix: " is due", from: 1, to: 5 };
  const id = async (made: Promise<{ id: string } | { error: string }>) => {
    const r = await made;
    if ("error" in r) throw new Error(r.error);
    return r.id;
  };

  it("a document is read, and what would change it says so", async () => {
    const [seen, own] = [await make(), await make()];
    await share({ matter: seen.matter });
    await share({ matter: own.matter }, "member");
    const doc = await id(docs.createDocument({ clientId: seen.client, matterId: seen.matter, templateId: null }));
    const theirs = await as(ALEX, () => id(docs.createDocument({ clientId: own.client, matterId: own.matter, templateId: null })));
    const me = { userId: ALEX };
    await as(ALEX, async () => {
      const view_only = { error: "view_only" };
      expect(await docs.renameDocument(doc, "Mine")).toEqual(view_only);
      expect(await docs.moveDocument(doc, { clientId: own.client, matterId: own.matter })).toEqual(view_only);
      expect(await docs.moveDocument(theirs, { clientId: seen.client, matterId: seen.matter })).toEqual(view_only);
      expect(await docs.copyDocument(doc)).toEqual(view_only);
      expect(await docs.removeDocument(doc)).toEqual(view_only);
      expect(await docs.createDocument({ clientId: seen.client, matterId: seen.matter, templateId: null })).toEqual(view_only);
      expect(await docs.starDocument(doc, true)).toEqual({ ok: true });
      expect(await docs.renameDocument(theirs, "Still mine")).toEqual({ title: "Still mine" });
      // The editor's own calls answer as they do to anybody a document is shared with as a viewer.
      const content = { type: "doc", content: [{ type: "paragraph" }] };
      expect(await saveDocumentText(doc, { schema: 99, revision: 0, attempt: crypto.randomUUID(), content }, me)).toEqual({ error: "read_only" });
      expect(await lockDocument(doc, { op: "acquire" }, me)).toEqual({ error: "read_only" });
      expect(await changeComments(doc, { op: "add", anchor: ANCHOR, body: "A word" }, me)).toEqual({ error: "read_only" });
    });
    expect(await docs.removeDocument(doc)).toEqual({ ok: true });
    expect(await as(ALEX, () => docs.restoreDocument(doc))).toEqual({ error: "view_only" });
    expect(await docs.restoreDocument(doc)).toEqual({ ok: true });
    // A comment is assigned to somebody who works on the matter.
    expect(await changeComments(doc, { op: "add", anchor: ANCHOR, body: "Can you look? @Alex Kim", assignee: ALEX }, { userId: dana })).toEqual({ error: "cant_work" });
  });

  it("the Docs home says which ones", async () => {
    const [seen, own] = [await make(), await make()];
    await share({ matter: own.matter }, "member");
    const mine = await id(docs.createDocument({ clientId: own.client, matterId: own.matter, templateId: null }));
    const look = await id(docs.createDocument({ clientId: own.client, matterId: own.matter, templateId: null }));
    const doc = await id(docs.createDocument({ clientId: seen.client, matterId: seen.matter, templateId: null }));
    const flags = () => as(ALEX, async () => Object.fromEntries((await listRecentDocuments(parseDocsHomeQuery(new URLSearchParams()))).docs.map((d) => [d.id, d.readOnly])));
    // Shared as a viewer of one document, with no share to view anywhere else.
    await q("update public.access_grants set revoked_at = now(), revoked_by = $2 where grantee_id = $1 and level = 'viewer'", [ALEX, dana]);
    await changeShares(look, { op: "share", person: ALEX, role: "viewer" }, { userId: dana });
    expect(await flags()).toMatchObject({ [mine]: false, [look]: true });
    await share({ matter: seen.matter });
    expect(await flags()).toMatchObject({ [mine]: false, [look]: true, [doc]: true });
  });

  it("a review table and a record say it in the matter's words", async () => {
    const { matter } = await make();
    await share({ matter });
    const table = await tables.createReviewTable({ matterId: matter, name: "Lease terms" });
    if (!table.ok) throw new Error(table.message);
    const file = (await q<{ id: string }>(
      "insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, status, page_count, uploaded_by) values ($1, $2, 'Lease.pdf', repeat('b', 64), 100, 'application/pdf', 'x/lease.pdf', 'ready', 1, $3) returning id", [SEED.firmId, matter, dana]))[0]!.id;
    const waiting = (await q<{ id: string }>(
      "insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, status, uploaded_by) values ($1, $2, 'Next.pdf', repeat('c', 64), 100, 'application/pdf', 'x/next.pdf', 'queued', $3) returning id", [SEED.firmId, matter, dana]))[0]!.id;
    const broken = (await q<{ id: string }>(
      "insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, status, failure, uploaded_by) values ($1, $2, 'Fax.pdf', repeat('d', 64), 100, 'application/pdf', 'x/fax.pdf', 'failed', 'Spector couldn''t finish reading this record.', $3) returning id", [SEED.firmId, matter, dana]))[0]!.id;
    const page = (await q<{ id: string }>(
      "insert into public.evidence_pages (workspace_id, matter_id, file_id, page_no, text, text_source, quality) values ($1, $2, $3, 1, 'Rent is due. Rent is due.', 'layer', 'ok') returning id", [SEED.firmId, matter, file]))[0]!.id;
    const faint = (await q<{ id: string }>(
      "insert into public.evidence_pages (workspace_id, matter_id, file_id, page_no, text, text_source, quality, quality_reason) values ($1, $2, $3, 2, '', 'none', 'unreadable', 'Fax too faint') returning id", [SEED.firmId, matter, file]))[0]!.id;
    const no = { ok: false, message: MATTER };
    await as(ALEX, async () => {
      expect(await tables.createReviewTable({ matterId: matter, name: "Mine" })).toEqual(no);
      expect(await tables.renameReviewTable(table.id, "Mine")).toEqual(no);
      expect(await tables.addReviewQuestion(table.id, { question: "When is rent due?", answerType: "text", choices: null })).toEqual(no);
      expect(await tables.addReviewDocuments(table.id, [file])).toEqual(no);
      expect(await records.removeMatterRecord(file)).toEqual(no);
      expect(await records.comparePageWithImage({ pageId: page, revision: 1, start: 0, end: 12, outcome: "matches" })).toEqual(no);
      expect(await records.correctPageText({ pageId: page, revision: 1, text: "Rent was due.", reason: "Misread" })).toEqual(no);
      expect(await records.typeInPage({ pageId: faint, revision: 1, text: "Received by the clerk." })).toEqual(no);
      expect(await records.choosePassage({ pageId: page, revision: 1, quote: "Rent is due.", start: 0, end: 12 })).toEqual(no);
      expect(await records.startMatterRecord(waiting)).toEqual(no);
      expect(await records.readMatterRecordAgain(broken)).toEqual(no);
      expect(await reviews.startMatterReview(matter)).toEqual(no);
    });
    const review = await reviews.startMatterReview(matter);
    if (!review.ok) throw new Error(review.message);
    const going = review.view.review.id;
    expect(await as(ALEX, () => reviews.continueMatterReview(going))).toEqual(no);
    expect(await reviews.continueMatterReview(going)).toMatchObject({ ok: true, view: { review: { counts: { analyzed: 1, excluded: 1 } } } });
    const again = await reviews.startMatterReview(matter);
    if (!again.ok) throw new Error(again.message);
    const failed = again.view.review.id;
    await q("update public.record_review_pages set outcome = 'failed', failure = 'Not read', decided_at = now() where review_id = $1 and outcome <> 'excluded'", [failed]);
    expect(await as(ALEX, () => reviews.retryMatterReview(failed))).toEqual(no);
    expect(await reviews.retryMatterReview(failed)).toMatchObject({ ok: true, view: { review: { counts: { pending: 1, failed: 0, excluded: 1 } } } });
    expect(await tables.addReviewQuestion(table.id, { question: "When is rent due?", answerType: "text", choices: null })).toMatchObject({ ok: true });
    // Somebody who works on the matter may type it in, once.
    expect(await records.typeInPage({ pageId: faint, revision: 1, text: "Received by the clerk." })).toEqual({ ok: true });
    expect(await records.typeInPage({ pageId: faint, revision: 1, text: "Received again." })).toMatchObject({ ok: false });
    expect(await records.removeMatterRecord(file)).toEqual({ ok: true });
    expect(await as(ALEX, () => records.restoreMatterRecord(file))).toEqual(no);
  });
});

describe("its dates, meetings and case work", () => {
  const no = { ok: false, message: MATTER };
  const FIRST = "They can view this matter, not work on it. Share it with them to work on first.";
  const at = { startsAt: "2027-03-02T15:00:00.000Z", endsAt: "2027-03-02T16:00:00.000Z", timeZone: "America/New_York" };
  const event = (matterId: string, title: string, more: Record<string, unknown> = {}) => ({ kind: "meeting", title, allDay: false, ...at, matterId, ...more });
  const session = (matterId: string, title: string) => ({ title, date: "2027-03-02", start: "10:00", end: "11:00", timeZone: "America/New_York", matterId, clientId: null });
  const made = async (r: Promise<{ ok: true; id: string } | { ok: false; message: string }>) => {
    const x = await r;
    if (!x.ok) throw new Error(x.message);
    return x.id;
  };

  it("an event is answered, not made or changed, and a deadline isn't theirs to be responsible for", async () => {
    const { matter } = await make();
    await share({ matter });
    const walk = await made(calendar.createEvent(event(matter, "Site walk", { guestIds: [ALEX] })));
    await as(ALEX, async () => {
      expect(await calendar.createEvent(event(matter, "Mine"))).toEqual(no);
      expect(await calendar.respond(walk, "yes")).toMatchObject({ ok: true });
    });
    expect(await q("select response from public.event_guests where event_id = $1 and user_id = $2", [walk, ALEX])).toEqual([{ response: "yes" }]);
    expect(await calendar.createEvent(event(matter, "Answer due", { kind: "deadline", responsibleId: ALEX }))).toEqual({ ok: false, message: FIRST });
    expect((await q<{ title: string }>("select title from public.events where matter_id = $1", [matter])).map((e) => e.title)).toEqual(["Site walk"]);
  });

  it("a meeting is read, and their private notes stay theirs", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const call = await made(meetings.createMeeting(session(matter, "Strategy call")));
    const quiet = await made(calendar.createEvent(event(matter, "No page yet", { guestIds: [ALEX] })));
    await as(ALEX, async () => {
      expect(await meetings.createMeeting(session(matter, "Mine"))).toMatchObject(no);
      expect(await meetings.addParticipant(call, { name: "Ines Reyes" })).toMatchObject({ ok: false });
      expect(await meetings.openMeetingForEvent(quiet, null)).toMatchObject({ ok: false, message: expect.stringContaining("Ask someone who works on the matter") });
      const note = { meetingId: call, noteId: null, body: "Ask about the dock", doc: null };
      expect(await meetings.saveNote({ ...note, visibility: "matter" })).toEqual({ ok: false, message: `${MATTER} Your own notes on this meeting stay private.` });
      expect(await meetings.saveNote({ ...note, visibility: "private" })).toMatchObject({ ok: true });
      expect(await meetings.openMemoInDocs(call)).toMatchObject(no);
      expect(await meetings.shareMeeting(call, { title: "Strategy call", withPlace: true, recap: "", hold: false, attempt: crypto.randomUUID(), clientId: client, matterId: matter })).toEqual(no);
      expect(await meetingDetail(call)).toMatchObject({ mine: false, viewOnly: { ask: "Dana Okafor" }, notes: [{ body: "Ask about the dock" }] });
    });
    expect(await meetings.shareMeeting(call, { title: "Strategy call", withPlace: true, recap: "", hold: false, attempt: crypto.randomUUID(), clientId: client, matterId: matter })).toEqual({ ok: true });
    expect(await as(ALEX, () => meetings.unshareMeeting(call))).toEqual(no);
    // Whoever runs it reads no private notes, and it's theirs to run.
    expect(await meetingDetail(call)).toMatchObject({ mine: true, viewOnly: null, notes: [] });
  });

  it("a meeting they organized before is no longer theirs to run", async () => {
    const { matter } = await make();
    await share({ matter }, "member");
    const theirs = await as(ALEX, () => made(meetings.createMeeting(session(matter, "Weekly call"))));
    expect(await as(ALEX, () => meetingDetail(theirs))).toMatchObject({ mine: true, viewOnly: null });
    await q("update public.access_grants set revoked_at = now(), revoked_by = $2 where grantee_id = $1 and matter_id = $3", [ALEX, dana, matter]);
    await share({ matter });
    await as(ALEX, async () => {
      expect(await meetingDetail(theirs)).toMatchObject({ mine: false, viewOnly: { ask: "Dana Okafor" } });
      expect(await meetings.setMeetingState(theirs, "canceled")).toMatchObject({ ok: false });
    });
    expect(await q("select state from public.meeting_sessions where id = $1", [theirs])).toEqual([{ state: "scheduled" }]);
  });

  it("discovery, offers and the case theory say it in the matter's words", async () => {
    const { matter } = await make();
    await share({ matter });
    const set = { direction: "received" as const, kind: "interrogatories" as const, title: "First set", servedOn: "2027-01-04", responseDueOn: "2027-02-03" };
    const talks = { title: "Lease buyout", counterparty: "Harbor Point" };
    const ask = { op: "add_assumption" as const, matter_id: matter, question: "Did they give notice?", state: "unknown" as const };
    await as(ALEX, async () => {
      expect(await discovery.newDiscoverySet(matter, set)).toEqual(no);
      expect(await offers.newNegotiation(matter, talks)).toEqual(no);
      expect(await theoryAction(matter, ask)).toMatchObject(no);
    });
    expect(await discovery.newDiscoverySet(matter, set)).toMatchObject({ ok: true });
    expect(await offers.newNegotiation(matter, talks)).toMatchObject({ ok: true });
    expect(await theoryAction(matter, ask)).toMatchObject({ ok: true });
    // Work inside them, and giving it to somebody who only views.
    const own = (await q<{ id: string }>("select id from public.discovery_sets where matter_id = $1", [matter]))[0]!.id;
    const talk = (await q<{ id: string }>("select id from public.negotiations where matter_id = $1", [matter]))[0]!.id;
    expect(await discovery.newDiscoveryItem(own, { number: 1, body: "State the notice given." })).toMatchObject({ ok: true });
    const item = (await q<{ id: string }>("select id from public.discovery_items where set_id = $1", [own]))[0]!.id;
    expect(await discovery.assignItem(item, ALEX)).toEqual({ ok: false, message: FIRST });
    await as(ALEX, async () => {
      expect(await discovery.recordResponse(item, { body: "None." })).toEqual(no);
      expect(await offers.logEntry(talk, { kind: "offer", madeBy: "ours", amountCents: 100_000, source: "Letter" })).toEqual(no);
    });
  });
});

describe("what leaves the firm, and money", () => {
  const no = { ok: false, message: MATTER };
  const today = "2026-12-14";
  const hour = (matterId: string) => ({ matterId, workDate: today, minutes: 60, narrative: "Read the lease", billable: "billable" as const });
  const travel = (matterId: string) => ({ matterId, incurredOn: today, expenseType: "travel" as const, description: "Ferry", quantity: 1, unitCents: 2_000, billable: true });

  it("an agreement, an invoice, time and a package say it in the matter's words", async () => {
    const { client, matter } = await make();
    const title = "Fee agreement";
    const made = await agreementAction("create_agreement", { template_id: null, client_id: client, matter_id: matter, title });
    if (!made.ok) throw new Error(made.message);
    const agreement = (made.data as { agreement_id: string }).agreement_id;
    const draft = await invoices.createInvoiceDraft(matter);
    if (!draft.ok) throw new Error(draft.message);
    await share({ matter });
    await as(ALEX, async () => {
      expect(await agreementAction("rename_agreement", { agreement_id: agreement, title: "Changed" })).toMatchObject(no);
      expect(await agreementAction("create_agreement", { template_id: null, client_id: client, matter_id: matter, title })).toMatchObject({ ok: false, message: expect.stringMatching(/^You can view this (matter|client), not change it\.$/) });
      expect(await agreementAction("delete_agreement", { agreement_id: agreement })).toMatchObject(no);
      expect(await invoices.createInvoiceDraft(matter)).toEqual(no);
      expect(await invoices.deleteInvoiceDraft(draft.id)).toEqual(no);
      expect(await time.saveTimeEntry(null, null, hour(matter))).toEqual(no);
      expect(await time.saveExpense(null, null, travel(matter), null)).toEqual(no);
    });
    expect(await q("select title, deleted_at from public.agreements where id = $1", [agreement])).toEqual([{ title, deleted_at: null }]);
    expect(await time.saveTimeEntry(null, null, hour(matter))).toMatchObject({ ok: true });
    expect(await time.saveExpense(null, null, travel(matter), null)).toMatchObject({ ok: true });
  });

  it("nor do they bill or record time from a list that offers it", async () => {
    const [viewed, worked] = [await make(), await make()];
    await share({ matter: viewed.matter });
    await share({ matter: worked.matter }, "member");
    const offered = (who: string) => as(who, () => asViewer(async (x) => [await billableMattersOn(x, SEED.firmId), await timeMattersOn(x, SEED.firmId)].map((l) => l.map((m) => m.id))));
    for (const ids of await offered(ALEX)) {
      expect(ids).toContain(worked.matter);
      expect(ids).not.toContain(viewed.matter);
    }
    for (const ids of await offered(dana)) expect(ids).toEqual(expect.arrayContaining([worked.matter, viewed.matter]));
  });

  it("time and expenses of theirs from before are shown as somebody else's to change", async () => {
    const [was, still] = [await make(), await make()];
    for (const { matter } of [was, still]) await share({ matter }, "member");
    await as(ALEX, async () => {
      for (const { matter } of [was, still]) {
        expect(await time.saveTimeEntry(null, null, hour(matter))).toMatchObject({ ok: true });
        expect(await time.saveExpense(null, null, travel(matter), null)).toMatchObject({ ok: true });
      }
    });
    await q("update public.access_grants set level = 'viewer' where matter_id = $1", [was.matter]);
    const mine = await as(ALEX, () => asViewer((x) => workItemsOn(x, SEED.firmId, { from: today, to: today, person: ALEX })));
    expect(mine.map((w) => [w.matterId === was.matter ? "was" : "still", w.kind, w.viewOnly]).sort()).toEqual([["still", "expense", false], ["still", "time", false], ["was", "expense", true], ["was", "time", true]]);
  });

  it("New agreement lists the client's matters they work on", async () => {
    const { client, matter } = await make();
    const second = await createMatter({ clientId: client, name: "Sublease", number: `V-${n}b`, practiceArea: null, leadId: dana });
    if (!second.ok) throw new Error(second.message);
    await share({ matter });
    await share({ matter: second.id }, "member");
    const offered = (who: string) => as(who, () => asViewer((x, v) => clientForAgreementOn(x, v as never, client))).then((c) => c!.matters.map((m) => m.id).sort());
    expect(await offered(ALEX)).toEqual([second.id]);
    expect(await offered(dana)).toEqual([matter, second.id].sort());
  });

  it("a run of proposed steps is theirs to read, not to decide", async () => {
    const { matter } = await make();
    await share({ matter });
    const made = await createWorkflowRun(db!, { userId: dana, firmId: SEED.firmId }, { matterId: matter, title: "After the call", items: [{ kind: "note.create", requiredRole: "member", payload: { body: "They agreed" }, sources: [] } as never] });
    if (made.status !== "ok") throw new Error(made.status);
    const read = (who: string) => getWorkflowRun(db!, { userId: who, firmId: SEED.firmId }, made.id);
    expect(await read(ALEX)).toMatchObject({ viewOnly: true, proposals: [{ canApprove: false }] });
    expect(await read(dana)).toMatchObject({ viewOnly: false, proposals: [{ canApprove: true }] });
  });

  it("the portal and intake forms of a client they view say it in the client's words", async () => {
    const { client, matter } = await make();
    await share({ matter });
    // Both have their address from the firm's published brand.
    await q("insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'marrow-lisle', 'Marrow & Lisle LLP', $2)", [SEED.firmId, dana]);
    await as(ALEX, async () => {
      expect(await inviteToPortal(client, "Ines Reyes", "ines@example.test")).toEqual({ ok: false, message: CLIENT });
      expect(await sendIntakeForm(client)).toEqual({ ok: false, message: CLIENT });
    });
    expect(await inviteToPortal(client, "Ines Reyes", "ines@example.test")).toMatchObject({ ok: true });
    expect(await sendIntakeForm(client)).toMatchObject({ ok: true });
  });

  it("a package to send isn't made", async () => {
    const { client, matter } = await make();
    const doc = (await q<{ id: string }>("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Demand', $4, $4, $4) returning id", [SEED.firmId, client, matter, dana]))[0]!.id;
    await share({ matter });
    const pack = { op: "create" as const, matter_id: matter, kind: "client_message", title: "Demand", purpose: "To send it", document_id: doc };
    expect(await as(ALEX, () => releaseAction(matter, pack))).toMatchObject(no);
    expect(await releaseAction(matter, pack)).toMatchObject({ ok: true });
  });
});

describe("its channel, and chats about it", () => {
  const no = { ok: false, error: MATTER };
  const DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Call the landlord" }] }] });
  const say = (channel: string) => asViewer(async (x) => (await x.query<{ id: string; at: string }>("select m.id, m.created_at::text as at from public.message_post($1, $2::jsonb, 'Call the landlord', gen_random_uuid()) m", [channel, DOC])).rows[0]!);

  it("the channel is read, says it's theirs to look at, and refuses in the matter's words", async () => {
    const { client, matter } = await make();
    await share({ matter }, "member");
    const channel = (await recordChannel("matter", matter))!;
    const own = await as(ALEX, () => say(channel));
    const said = await say(channel);
    await asViewer((x) => x.query("select public.message_reply($1, $2::jsonb, 'Call the landlord', gen_random_uuid(), null, false)", [own.id, DOC]));
    expect(await as(ALEX, () => channelView(channel))).toMatchObject({ canPost: true, onlyView: null });
    await q("update public.access_grants set level = 'viewer' where matter_id = $1", [matter]);
    // Sam works on it too, and isn't in its channel.
    await q("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'member', $4, now())", [SEED.firmId, sam, matter, dana]);
    await q("delete from public.channel_members where channel_id = $1 and user_id = $2", [channel, sam]);

    expect(await channelView(channel)).toMatchObject({ canPost: true, onlyView: null });
    await as(ALEX, async () => {
      expect(await channelView(channel)).toMatchObject({ canPost: false, onlyView: "matter", manages: false, joined: true });
      expect((await unreadConversations()).places.find((p) => p.id === channel)).toMatchObject({ canPost: false, onlyView: "matter", unread: 1 });
      expect((await followedThreads()).threads.find((t) => t.channelId === channel)).toMatchObject({ canPost: false, onlyView: "matter" });
      // What they've read is theirs.
      expect(await readConversation(channel, { message: said.id })).toMatchObject({ ok: true });
      expect((await unreadConversations()).places.map((p) => p.id)).not.toContain(channel);
      expect(await setTopic(channel, "Landlord")).toEqual(no);
      expect(await channels.addPeople(channel, [sam])).toEqual(no);
      expect(await makeTask(said.id, said.at, { id: crypto.randomUUID(), title: "Call the landlord", ownerId: ALEX, dueAt: null })).toEqual(no);
      // Leaving is theirs; coming back isn't.
      expect(await channels.leaveChannel(channel)).toMatchObject({ ok: true });
      expect(await channels.joinChannel(channel)).toEqual(no);
      const listed = (await findChannels({ words: "", show: "matters", after: null })).channels;
      expect(listed.find((c) => c.id === channel)).toMatchObject({ joined: false, onlyView: true });
      const clients = (await recordChannel("client", client))!;
      expect(await channelView(clients)).toMatchObject({ canPost: false, onlyView: "client" });
      expect(await channels.joinChannel(clients)).toEqual({ ok: false, error: CLIENT });
    });
    expect((await findChannels({ words: "", show: "matters", after: null })).channels.find((c) => c.id === channel)).toMatchObject({ onlyView: false });
  });

  it("a chat of their own is theirs, and isn't shared from there", async () => {
    const { matter } = await make();
    await share({ matter }, "member");
    const alex = { userId: ALEX, firmId: SEED.firmId };
    const chat = async (matterId: string | null) => {
      const made = await createConversation(db!, alex, { matterId });
      if (!("id" in made)) throw new Error("not made");
      return made.id;
    };
    const before = await chat(matter);
    expect(await setConversationShares(db!, alex, before, { firm: false, members: [dana] })).toBe("ok");
    expect(await conversationShares(db!, alex, before)).toEqual({ firm: false, members: [dana] });
    await q("update public.access_grants set level = 'viewer' where matter_id = $1", [matter]);

    const now = await chat(matter);
    expect(await setConversationShares(db!, alex, now, { firm: false, members: [dana] })).toBe("view_only");
    expect(await conversationShares(db!, alex, now)).toEqual({ firm: false, members: [], viewOnly: true });
    // Refused, it's as it was; ended, it's nobody else's.
    expect(await setConversationShares(db!, alex, before, { firm: true, members: [] })).toBe("view_only");
    expect(await conversationShares(db!, alex, before)).toEqual({ firm: false, members: [dana], viewOnly: true });
    expect(await setConversationShares(db!, alex, before, { firm: false, members: [] })).toBe("ok");
    // One nobody else reads goes on the matter; one that's shared doesn't.
    expect(await fileConversation(db!, alex, await chat(null), matter)).toBe("ok");
    const shared = await chat(null);
    expect(await setConversationShares(db!, alex, shared, { firm: true, members: [] })).toBe("ok");
    expect(await fileConversation(db!, alex, shared, matter)).toBe("view_only");
  });

  it("nothing it says is kept on the matter, and it says why", async () => {
    const { client, matter } = await make();
    await share({ matter });
    const alex = { userId: ALEX, firmId: SEED.firmId };
    const made = await createConversation(db!, alex, { matterId: matter });
    if (!("id" in made)) throw new Error("not made");
    const answer = (await q<{ id: string }>("insert into public.messages (conversation_id, workspace_id, role, content) values ($1, $2, 'assistant', '{}'::jsonb) returning id", [made.id, SEED.firmId]))[0]!.id;
    await as(ALEX, async () => {
      expect(await approveFactAction(matter, { kind: "other", label: "Rent", value: "$4,000 a month", quote: "" })).toEqual({ ok: false, error: MATTER });
      const note = await addNoteFromChat(db!, alex, client, new Request("http://localhost/", { method: "POST", body: JSON.stringify({ body: "Rent is $4,000", conversationId: made.id, messageId: answer }) }));
      expect([note.status, await note.json()]).toEqual([403, { error: MATTER }]);
    });
  });

  it("a check isn't filed on it, nor offered to be", async () => {
    const [viewed, worked] = [await make(), await make()];
    await share({ matter: viewed.matter });
    await share({ matter: worked.matter }, "member");
    const run = `wrun_view_${viewed.matter}`;
    await q("insert into public.verification_runs (workspace_id, task, spector_model, status, created_by, run_ref) values ($1, 'cite_check', 'auto', 'completed', $2, $3)", [SEED.firmId, ALEX, run]);
    const alex = { userId: ALEX, firmId: SEED.firmId };
    expect(await fileCheck(db!, alex, run, viewed.matter)).toBe("view_only");
    expect(await fileCheck(db!, alex, run, worked.matter)).toBe("ok");
    const offered = (await as(ALEX, () => filingTargets())).map((t) => t.id);
    expect(offered).toContain(worked.matter);
    expect(offered).not.toContain(viewed.matter);
    expect((await filingTargets()).map((t) => t.id)).toContain(viewed.matter);
  });
});

describe("giving it, changing it, and asking for more", () => {
  const act = async (who: string, input: Parameters<typeof accessAction>[0]) => as(who, () => accessAction(input));
  const access = (matter: string) => asViewer((x) => matterAccessOn(x, matter, SEED.firmId)).then((a) => a!);
  const sharedWith = async (matter: string) => (await access(matter)).shares.find((s) => s.granteeId === ALEX)!;
  const latest = async (who: string) => {
    const said = await as(who, () => inbox({ unread: false, limit: 1 }));
    return said[0] ? `${said[0].actorName} ${noticeText(said[0])}` : null;
  };

  it("Dana shares it to view; Alex asks to work on it; Dana approves, and each hears of it", async () => {
    const { matter } = await make();
    const name = `Lease ${n}`;
    expect(await act(dana, { op: "share_matter", matter_id: matter, grantee_id: ALEX, until: "2031-06-30", level: "viewer" })).toMatchObject({ ok: true });
    expect(await latest(ALEX)).toBe(`Dana Okafor shared ${name} with you to view until June 30, 2031`);
    expect(await as(ALEX, () => createTask(task(matter, ALEX)))).toMatchObject({ ok: false, message: MATTER });

    expect(await act(ALEX, { op: "request", matter_id: matter, note: "To draft the reply" })).toMatchObject({ ok: true });
    expect(await as(ALEX, () => viewOnly("matter", matter))).toMatchObject({ request: { asked: true } });
    expect(await latest(dana)).toBe(`Alex Kim asked to work on ${name}`);
    const [request] = (await access(matter)).requests;
    expect(request).toMatchObject({ requesterId: ALEX, toWork: true, walled: false, note: "To draft the reply" });
    // It begins from the last day they have.
    expect(new Date(request!.sharedUntil!).toISOString().slice(0, 10)).toBe("2031-07-01");

    expect(await act(dana, { op: "decide", request_id: request!.id, approve: true, until: "2031-06-30", level: "member" })).toMatchObject({ ok: true, data: "shared" });
    expect(await latest(ALEX)).toBe(`Dana Okafor let you work on ${name} until June 30, 2031`);
    expect(await as(ALEX, () => createTask(task(matter, ALEX)))).toMatchObject({ ok: true });
    expect(await as(ALEX, () => viewOnly("matter", matter))).toBeNull();
  });

  it("declined, Alex hears which matter, and can ask again", async () => {
    const { matter } = await make();
    await share({ matter });
    await act(ALEX, { op: "request", matter_id: matter, note: null });
    await act(dana, { op: "decide", request_id: (await access(matter)).requests[0]!.id, approve: false, until: null, level: "member" });
    expect(await latest(ALEX)).toBe(`Dana Okafor declined your request to work on Lease ${n}`);
    expect(await as(ALEX, () => viewOnly("matter", matter))).toMatchObject({ request: { asked: false } });
    const page = await as(ALEX, () => asViewer((x) => accessPageOn(x, { id: ALEX, firmId: SEED.firmId, admin: false })));
    expect(page.mine[0]).toMatchObject({ toWork: true, status: "declined", matterLabel: `V-${n} · Lease ${n}` });
    expect(page.myShares.find((s) => s.matterId === matter)).toMatchObject({ level: "viewer" });
  });

  it("narrowed, their open tasks are listed and given to somebody who works on it", async () => {
    const { matter } = await make();
    expect(await act(dana, { op: "share_matter", matter_id: matter, grantee_id: ALEX, until: null, level: "member" })).toMatchObject({ ok: true });
    expect(await createTask(task(matter, ALEX, "Pull the exhibits"))).toMatchObject({ ok: true });
    const worked = await sharedWith(matter);
    expect(worked).toMatchObject({ level: "member" });
    expect(worked.left).toBeUndefined();
    expect(await act(dana, { op: "set_level", grant_id: worked.id, level: "viewer" })).toEqual({ ok: true, data: { left: 1 } });
    expect(await latest(ALEX)).toBe(`Dana Okafor changed your share of Lease ${n} to view only`);
    // The one it took the place of is gone.
    expect(await act(dana, { op: "set_level", grant_id: worked.id, level: "member" })).toMatchObject({ ok: false, error: "conflict" });
    const viewed = await sharedWith(matter);
    expect(viewed).toMatchObject({ level: "viewer", left: [{ kind: "task", title: "Pull the exhibits", dueOn: null }] });
    const ids = viewed.left!.map((w) => w.id);
    expect((await access(matter)).team.map((p) => p.name)).toEqual(["Dana Okafor"]);
    // Neither back to Alex, nor to somebody else who can only view it.
    expect(await act(dana, { op: "give_tasks", grant_id: viewed.id, to: ALEX, task_ids: ids })).toMatchObject({ ok: false });
    expect(await act(dana, { op: "share_matter", matter_id: matter, grantee_id: sam, until: null, level: "viewer" })).toMatchObject({ ok: true });
    expect(await act(dana, { op: "give_tasks", grant_id: viewed.id, to: sam, task_ids: ids })).toMatchObject({ ok: false, message: expect.stringContaining("not work on it") });
    // Nor to somebody who can't open it.
    expect(await act(dana, { op: "give_tasks", grant_id: viewed.id, to: SEED.people.priya, task_ids: ids })).toMatchObject({ ok: false, message: `Priya Natarajan can't open Lease ${n}. Choose somebody who works on it.` });
    // Only whoever may change the share gives them on.
    expect(await act(ALEX, { op: "give_tasks", grant_id: viewed.id, to: dana, task_ids: ids })).toMatchObject({ ok: false });
    expect(await act(dana, { op: "give_tasks", grant_id: viewed.id, to: dana, task_ids: ids })).toEqual({ ok: true, data: { given: 1 } });
    expect((await sharedWith(matter)).left).toEqual([]);
    const review = (await asViewer((x) => accessPageOn(x, { id: dana, firmId: SEED.firmId, admin: true }))).review!;
    expect(review.grants.find((g) => g.shareId === viewed.id)).toMatchObject({ how: "share", level: "viewer", personId: ALEX });
    expect(await act(dana, { op: "set_level", grant_id: viewed.id, level: "member" })).toEqual({ ok: true, data: { left: 0 } });
    expect(await latest(ALEX)).toBe(`Dana Okafor let you work on Lease ${n}`);
  });

  it("a client's matters are shared to view the same way", async () => {
    const { client, matter } = await make();
    expect(await act(dana, { op: "share_client", client_id: client, grantee_id: ALEX, until: null, level: "viewer" })).toMatchObject({ ok: true });
    expect(await latest(ALEX)).toBe(`Dana Okafor shared the matters of Marlowe Freight ${n} with you to view`);
    expect(await as(ALEX, () => viewOnly("matter", matter))).toMatchObject({ ask: "Dana Okafor" });
    const wide = { op: "share_matter" as const, matter_id: matter, grantee_id: ALEX, until: null };
    expect(await act(dana, { ...wide, level: "owner" as never })).toMatchObject({ ok: false, error: "invalid" });
    expect(await act(dana, { ...wide, level: "member" })).toMatchObject({ ok: true });
    expect(await as(ALEX, () => viewOnly("matter", matter))).toBeNull();
  });

  it("somebody who left and joined again isn't listed as having it, and can be given it", async () => {
    const REI = "5eed0000-0000-4000-8000-0000000be100";
    const joins = () => q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [SEED.firmId, REI]);
    await q("insert into auth.users (id, email) values ($1, 'rei@example.com')", [REI]);
    await q("insert into public.profiles (id, email, display_name) values ($1, 'rei@example.com', 'Rei Tan') on conflict (id) do update set display_name = 'Rei Tan'", [REI]);
    await joins();
    const { matter } = await make();
    const given = { op: "share_matter", matter_id: matter, grantee_id: REI, until: "2031-06-30", level: "member" } as const;
    expect(await act(dana, given)).toMatchObject({ ok: true });
    const listed = async () => {
      const a = await access(matter);
      return { shared: a.shares.some((s) => s.granteeId === REI), offered: a.candidates.some((c) => c.id === REI) };
    };
    expect(await listed()).toEqual({ shared: true, offered: false });

    await q("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, REI]);
    await joins();
    expect(await listed()).toEqual({ shared: false, offered: true });
    expect(await act(dana, given)).toMatchObject({ ok: true });
    expect(await listed()).toEqual({ shared: true, offered: false });
  });
});
