import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addFact,
  claimRecordProcessing,
  fileRecord,
  finishRecordProcessing,
  listFacts,
  listFactVersions,
  openLocalDb,
  pageReadings,
  recordPageText,
  searchRecordPages,
  seedLocalFirm,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SOURCE_FAILED_COPY } from "@/lib/fact-sheet-copy";
import type { WaitingItem } from "./crm/follow-through";

/**
 * A merge is live a few minutes before its migrations are, so for those minutes the new code (the site's, S1 to S23, and
 * the client portal's) reads the old database. The workspace has to keep working: its frame on every page, a client's
 * record, and a matter with what it's waiting for.
 */

let db: SpectorDb | null = null;
const DANA = { userId: SEED.people.dana, firmId: SEED.firmId, firmName: SEED.firmName, role: "owner", name: "Dana Whitfield", email: "dana@example.com" };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => DANA, requireMember: async () => DANA, foundationOn: () => true }));

const { getViewerOrNull } = await import("./viewer");
const { inquiriesForClient } = await import("./intake");
const { formChoices, formsAt, moreAnswers } = await import("./intake-forms");
const { answerIntakeLink, clientIntake, openIntakeLink, sendIntakeForm } = await import("./intake-links");
const { matterFollowThrough, waitingList } = await import("./crm/follow-through");
const { inbox, unreadCount } = await import("./notifications");
const { reviewPart } = await import("@/app/(paper)/(app)/clients/follow-through-actions");
const { matterClosing } = await import("./crm/closing");
const { closeMatter } = await import("@/app/(paper)/(app)/matters/[id]/closing/actions");
const { factSourceRecords, linkFactSource } = await import("@/app/(paper)/(app)/matters/[id]/actions");
const { moveMatter } = await import("@/app/(paper)/(app)/matters/actions");
const { findOnPages, findRecords } = await import("./crm/records");
const { leadShutOut } = await import("./crm/matter-lead");
const { saveProperty } = await import("@/app/(paper)/(app)/clients/property-actions");
const { bulkRevert, bulkUpdate } = await import("@/app/(paper)/(app)/clients/bulk-actions");
const { addReviewDocuments, addReviewQuestion, createReviewTable, linkReviewSource, listSourcePages, saveReviewCell } = await import("@/app/(paper)/(app)/review-tables/actions");
const { getReviewTableOn } = await import("./review-tables/queries");
const { asViewer } = await import("./sql");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const INQUIRY = "00000000-0000-4000-8000-0000000be401";
let dir: string;
const server = (sql: string, params: unknown[] = []) => db!.asServer((q) => q.query(sql, params));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-before-migrations-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await server("update public.workspaces set trial_started_at = now() where id = $1", [SEED.firmId]);
  await server(
    `insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client, source)
     select $1, workspace_id, id, kind, name, 'A lease that ends in June.', false, false, 'profile' from public.clients where id = $2`,
    [INQUIRY, SEED.clients.bellhaven],
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** The firm's database as it is until `name`'s migration is pushed: only the ones before it. */
async function before(name: string): Promise<SpectorDb> {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  const at = files.findIndex((f) => f.endsWith(`_${name}.sql`));
  expect(at).toBeGreaterThan(0);
  const older = join(dir, `before-${name}`);
  mkdirSync(older);
  for (const f of files.slice(0, at)) copyFileSync(join(MIGRATIONS, f), join(older, f));
  const opened = await openLocalDb(join(dir, name), older);
  await seedLocalFirm(opened);
  return opened;
}

// First, on the database as it is: the next one takes a column away.
describe("the intake form on either side of the firm's own forms", () => {
  /** A client sent the form who answers it, and someone new who fills it in at the firm's link. */
  async function throughIntake() {
    const { ridgeway } = SEED.clients;
    await server("delete from public.brand_kits where workspace_id = $1", [SEED.firmId]);
    await server("insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'marrow-lisle', 'Marrow & Lisle LLP', $2)", [SEED.firmId, SEED.people.dana]);
    const sent = await sendIntakeForm(ridgeway);
    if (!sent.ok) throw new Error(sent.message);
    const token = sent.link.path.split("/").at(-1)!;
    const said = async () => {
      const { waiting, ...rest } = (await clientIntake(ridgeway))!;
      return { ...rest, waiting: waiting && { by: waiting.by, form: waiting.form } };
    };
    const waiting = await said();
    const opened = (await openIntakeLink("marrow-lisle", token))!;
    const more = (await moreAnswers("marrow-lisle", { version: null, others: [{ name: "Tidewater Freight", role: "Their carrier" }] }, ["Tidewater Freight"]))!;
    const answered = await answerIntakeLink("marrow-lisle", token, { id: "00000000-0000-4000-8000-0000000be4a1", summary: "A late shipment.", otherParties: ["Tidewater Freight"] }, more);
    const [inquiry] = await inquiriesForClient(ridgeway);
    // Not left for the tests after this one to find.
    await server("delete from public.notifications where kind = 'inquiry'");
    return { choices: await formChoices(), forms: await formsAt("marrow-lisle"), waiting, name: "name" in opened && opened.name, answered: answered.ok, after: await said(), kept: { summary: inquiry!.summary, form: inquiry!.form, answers: inquiry!.answers }, roles: inquiry!.partyRoles };
  }

  it("is sent, answered and read the same before them", async () => {
    const after = await throughIntake();
    expect(after).toMatchObject({ choices: [], forms: [], waiting: { open: true, forms: [], waiting: { form: null } }, answered: true, after: { waiting: null }, kept: { summary: "A late shipment.", form: null, answers: [] } });
    expect(after.roles).toEqual({ "Tidewater Freight": "Their carrier" });
    const now = db!;
    const older = await before("intake_forms");
    try {
      db = older;
      expect((await server("select to_regclass('public.intake_forms') as forms")).rows).toEqual([{ forms: null }]);
      // All but who each person is, which has nowhere to go yet.
      expect(await throughIntake()).toEqual({ ...after, roles: {} });
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("the workspace on either side of the site's migrations", () => {
  it("after them: the trial's days and where an inquiry came from", async () => {
    expect(await getViewerOrNull()).toMatchObject({ id: SEED.people.dana, firm: { id: SEED.firmId }, trialDaysLeft: 7 });
    expect(await inquiriesForClient(SEED.clients.bellhaven)).toMatchObject([{ id: INQUIRY, source: "profile" }]);
  });

  it("before them: the same screens, with no trial and every inquiry from the form", async () => {
    await server("alter table public.workspaces drop column trial_started_at cascade");
    await server("alter table public.intake_inquiries drop column source cascade");
    expect(await getViewerOrNull()).toMatchObject({ id: SEED.people.dana, firm: { id: SEED.firmId }, trialDaysLeft: null });
    expect(await inquiriesForClient(SEED.clients.bellhaven)).toMatchObject([{ id: INQUIRY, source: "form", summary: "A lease that ends in June." }]);
  });
});

describe("a matter on either side of the client portal's requests", () => {
  /** Something asked for and received, then accepted: what the matter, the waiting list and the notices say throughout. */
  async function throughReview() {
    const { contractDispute } = SEED.matters;
    const as = (sql: string, params: unknown[]) => db!.asMember(SEED.people.dana, (q) => q.query(sql, params));
    const parts = (items: WaitingItem[]) => items.filter((w) => w.expectedResult === "Signed lease").flatMap((w) => w.parts.map(({ review, asked }) => ({ review, asked })));
    const look = async () => ({
      matter: parts((await matterFollowThrough(contractDispute))!.waiting),
      open: parts((await waitingList({ tab: "open" })).items),
      closed: parts((await waitingList({ tab: "closed" })).items),
      notices: (await inbox({ unread: false })).map((n) => ({ kind: n.kind, object: n.object, record: n.recordName, reply: n.reply })),
      unread: await unreadCount(),
    });
    await as(
      `insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, owner_id, review_on, created_by)
       values ($1, $2, 'Signed lease', 'The landlord', $3, current_date + 7, $3)`,
      [SEED.firmId, contractDispute, SEED.people.dana],
    );
    await as("insert into public.waiting_item_parts (workspace_id, item_id, label, received_at) select workspace_id, id, 'Signed lease', now() from public.waiting_items where expected_result = 'Signed lease'", []);
    const received = await look();
    const [part] = (await as("select id from public.waiting_item_parts where label = 'Signed lease'", [])).rows as { id: string }[];
    expect(await reviewPart(part!.id, "accepted", "")).toEqual({ ok: true });
    return { received, accepted: await look() };
  }

  it("says the same and takes the same review before them, with nothing asked of the client", async () => {
    const after = await throughReview();
    const [pending, accepted] = (["pending", "accepted"] as const).map((review) => [{ review, asked: null }]);
    expect(after.received).toMatchObject({ matter: pending, open: pending, closed: [] });
    expect(after.accepted).toMatchObject({ matter: [], open: [], closed: accepted });
    expect(after.received.notices.length).toBeGreaterThan(0);

    const now = db!;
    const older = await before("portal_requests");
    try {
      db = older;
      expect((await server("select to_regclass('public.portal_requests') as requests")).rows).toEqual([{ requests: null }]);
      expect(await throughReview()).toEqual(after);
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("a matter's closing, and the search of its records, before their migrations", () => {
  it("their pages say they're on their way, and its stage closes it as before", async () => {
    const now = db!;
    const older = await before("closing_a_matter");
    try {
      db = older;
      await server(
        `update public.matters set status = 'open', conflicts_status = 'cleared', conflicts_checked_at = now(), engagement_status = 'signed',
           practice_area = 'Litigation', fee_terms = 'hourly', lead_id = $2 where id = $1`,
        [SEED.matters.contractDispute, SEED.people.dana],
      );
      expect(await matterClosing(SEED.matters.contractDispute)).toBe("not_yet");
      expect(await matterClosing("00000000-0000-4000-8000-0000000be4ff")).toBeNull();
      expect(await closeMatter(SEED.matters.contractDispute)).toEqual({ ok: false, message: "The matter didn't close. Try again." });
      // Its stage still closes it and opens it again, as it does until the migration is there.
      const stage = (kind: string) =>
        older
          .asServer((q) => q.query<{ id: string }>("select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.kind::text = $2", [SEED.firmId, kind]))
          .then((r) => r.rows[0]!.id);
      const [open, closed] = [await stage("open"), await stage("closed")];
      expect(await moveMatter({ id: SEED.matters.contractDispute, stageId: closed, expectedStageId: open })).toEqual({ ok: true });
      expect(await moveMatter({ id: SEED.matters.contractDispute, stageId: open, expectedStageId: closed })).toEqual({ ok: true });
      expect(await findRecords("lumbar", {})).toBe("not_yet");
      expect(await findOnPages("00000000-0000-4000-8000-0000000be4ff", "lumbar", 1)).toBe("not_yet");
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("choosing who leads a matter, before leads join its team", () => {
  it("saves one matter's lead, many matters' and Undo as before, and says nothing it can't know", async () => {
    const now = db!;
    const older = await before("lead_on_the_team");
    try {
      db = older;
      const { sam, dana } = SEED.people;
      const { contractDispute, leaseRenewal } = SEED.matters;
      const leads = async () => (await server("select id, lead_id from public.matters where id = any($1::uuid[]) order by id", [[contractDispute, leaseRenewal]])).rows;
      await server("update public.matters set lead_id = $2 where id = any($1::uuid[])", [[contractDispute, leaseRenewal], dana]);
      const at = await leads();

      expect(await saveProperty({ object: "matter", id: leaseRenewal, property: "lead_id", expected: dana, value: sam })).toEqual({ ok: true, value: sam });
      expect(await leadShutOut(leaseRenewal)).toBeNull();

      const set = await bulkUpdate({ object: "matter", target: { ids: [contractDispute, leaseRenewal] }, property: "lead_id", value: sam });
      const undo = [{ before: dana, ids: [contractDispute] }];
      expect(set).toEqual({ ok: true, changed: 1, unchanged: 1, skipped: 0, joined: 0, refused: { ids: [], names: [] }, undo });
      expect(await bulkRevert({ object: "matter", property: "lead_id", value: sam, undo })).toEqual({ ok: true, count: 1, skipped: 0, kept: 0 });
      expect(await saveProperty({ object: "matter", id: leaseRenewal, property: "lead_id", expected: sam, value: dana })).toEqual({ ok: true, value: dana });
      expect(await leads()).toEqual(at);
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("a record's pages, before the number printed on them has a place", () => {
  /** A record of two pages, read with their numbers: what each page, search and a citation read again say. */
  async function throughReading() {
    const { contractDispute } = SEED.matters;
    const filed = await fileRecord(db!, DANA, contractDispute, { name: "Smith production.pdf", sha256: "5".repeat(64), bytes: 100 });
    if (filed.outcome !== "filed") throw new Error(filed.outcome);
    await claimRecordProcessing(db!, filed.id);
    await writeRecordPages(db!, filed.id, [
      { pageNo: 1, text: "The estoppel letter.", textSource: "layer", quality: "ok", printedPage: "SMITH 000122", unshown: "struck out" },
      { pageNo: 2, text: "Signed by both.", textSource: "layer", quality: "ok" },
    ]);
    await finishRecordProcessing(db!, filed.id);
    const { text, textSource, printedPage } = (await recordPageText(db!, DANA, filed.id, 1))!;
    return {
      page: { text, textSource, printedPage },
      unshown: (await server("select unshown from public.evidence_pages where file_id = $1 order by page_no", [filed.id])).rows,
      found: (await searchRecordPages(db!, DANA, contractDispute, "estoppel")).map((h) => ({ pageNo: h.pageNo, text: h.text, printedPage: h.printedPage })),
      now: [...(await pageReadings(db!, DANA, [{ fileId: filed.id, pageNo: 1 }, { fileId: filed.id, pageNo: 2 }])).values()].map((p) => ({ quality: p.quality, revision: p.revision, printedPage: p.printedPage })),
      again: await writeRecordPages(db!, filed.id, [{ pageNo: 2, text: "Again.", textSource: "layer", quality: "ok", printedPage: "SMITH 000123" }]).then(() => "written", (e: { code?: string }) => e.code),
    };
  }

  it("are kept, found and cited as before, without the number", async () => {
    const after = await throughReading();
    expect(after).toMatchObject({ page: { printedPage: "SMITH 000122" }, found: [{ pageNo: 1, printedPage: "SMITH 000122" }], now: [{ printedPage: "SMITH 000122" }, { printedPage: null }], again: "23505" });
    const now = db!;
    const older = await before("printed_page");
    try {
      db = older;
      const none = { printedPage: null };
      expect(await throughReading()).toEqual({ ...after, page: { ...after.page, ...none }, found: after.found.map((h) => ({ ...h, ...none })), now: after.now.map((p) => ({ ...p, ...none })) });
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("the fact sheet, before a fact can be linked to a passage", () => {
  it("lists its facts and their history as it did, and says a source couldn't be linked", async () => {
    const matter = SEED.matters.contractDispute;
    const now = db!;
    const older = await before("fact_record_source");
    try {
      db = older;
      expect(await addFact(older, DANA, matter, { kind: "key_date", label: "Dock closed", value: "May 2, 2026" })).toBe("ok");
      const fact = (await listFacts(older, DANA, matter)).find((f) => f.label === "Dock closed")!;
      expect(fact).toMatchObject({ source: null, sourceQuote: null });
      expect((await listFactVersions(older, DANA, matter)).filter((v) => v.factId === fact.id)).toMatchObject([{ cause: "created", source: null }]);
      expect(await factSourceRecords(matter)).toMatchObject({ ok: true });
      const passage = { pageId: fact.id, start: 0, end: 4, quote: "Dock" };
      expect(await linkFactSource({ matterId: matter, factId: fact.id, expectedVersion: fact.versionId, passage })).toEqual({ ok: false, error: SOURCE_FAILED_COPY });
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});

describe("a review table, before a passage can be linked behind an emoji", () => {
  it("opens and links as it did, and never keeps words nobody selected", async () => {
    const matter = SEED.matters.contractDispute;
    const now = db!;
    const older = await before("passage_places");
    try {
      db = older;
      const text = "Sam: the dock is shut. \u{1F6A2} Dana: until May 2.";
      const filed = await fileRecord(older, DANA, matter, { name: "Texts.pdf", sha256: "6".repeat(64), bytes: 100 });
      if (filed.outcome !== "filed") throw new Error(filed.outcome);
      await writeRecordPages(older, filed.id, [{ pageNo: 1, text, textSource: "layer", quality: "ok" }]);
      const table = await createReviewTable({ matterId: matter, name: "Texts" });
      if (!table.ok) throw new Error(table.message);
      const question = await addReviewQuestion(table.id, { question: "Until when?", answerType: "text", choices: null });
      if (!question.ok) throw new Error(question.message);
      expect(await addReviewDocuments(table.id, [filed.id])).toMatchObject({ ok: true });
      const read = async () => (await asViewer((q, v) => getReviewTableOn(q, v.firm.id, table.id)))!;
      const row = (await read()).documents[0]!.id;
      expect(await saveReviewCell(row, question.id, "May 2")).toMatchObject({ ok: true });
      const pages = await listSourcePages(row);
      if (!pages.ok) throw new Error(pages.message);
      const link = (quote: string) => linkReviewSource(row, question.id, { pageId: pages.pages[0]!.id, start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, quote });
      expect(await link("the dock is shut")).toMatchObject({ ok: true });
      expect(await link("until May 2")).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't be matched/) });
      expect((await read()).cells[0]!.source).toMatchObject({ quote: "the dock is shut", stale: false });
    } finally {
      db = now;
      await older.close();
    }
  }, 120_000);
});
