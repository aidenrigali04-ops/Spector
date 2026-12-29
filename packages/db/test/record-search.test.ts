import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  correctRecordPageText,
  failRecordProcessing,
  fileRecord,
  findInRecord,
  finishRecordProcessing,
  listRecordPages,
  removeRecord,
  restoreRecord,
  searchRecords,
  SEED,
  updateRecordDetails,
  writeRecordPages,
  type FoundRecord,
  type PageToWrite,
  type RecordSearch,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Firm setup slice 5: finding a matter's records by what their pages say, or by name. Somebody outside a wall gets
 * the very same answer as if the record behind it weren't there.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId };
const samM = { userId: sam, firmId: SEED.firmId };
const priyaM = { userId: priya, firmId: SEED.firmId };
const contract = SEED.matters.contractDispute; // open to the firm
const lease = SEED.matters.leaseRenewal; // its team: Dana and Priya
const ridgeway = SEED.matters.ridgewayAcquisition; // walled: Dana and Sam

let pg: TestPg;
let db: SpectorDb;
let made = 0;

const page = (pageNo: number, text: string, more: Partial<PageToWrite> = {}): PageToWrite => ({ pageNo, text, textSource: "layer", quality: "ok", ...more });

async function file(matter: string, name: string): Promise<string> {
  const r = await fileRecord(db, danaM, matter, { name, sha256: (++made).toString(16).padStart(64, "0"), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  return r.id;
}
async function record(matter: string, name: string, pages: PageToWrite[]): Promise<string> {
  const id = await file(matter, name);
  await claimRecordProcessing(db, id);
  await writeRecordPages(db, id, pages);
  await finishRecordProcessing(db, id);
  return id;
}

const names = (s: RecordSearch) => s.records.map((r) => r.name);
const marked = (r: FoundRecord, i = 0) => r.best[i]!.words.map((w) => (w.found ? `[${w.text}]` : w.text)).join("");

/** How many pages a search reads, whoever's they are. */
const opened = (who: string, words: string, seqscan: "on" | "off" = "on") =>
  asUser(pg, who, async (tx) => {
    await tx.query(`set local enable_seqscan = ${seqscan}`);
    await tx.query("discard plans");
    // The count goes on from the searches before this one.
    const pages = async () => (await tx.query<{ n: number }>("select (seq_tup_read + idx_tup_fetch)::int as n from pg_stat_xact_user_tables where relname = 'evidence_pages'")).rows[0]!.n;
    const before = await pages();
    await tx.query("select public.search_records($1, $2)", [SEED.firmId, words]);
    return (await pages()) - before;
  });

const REPORTS = [
  "Weather station log", "Tide tables", "Dock inspection", "Crane service report", "Harbor master letter", "Fuel receipts", "Crew roster",
  "Cargo manifest", "Customs filing", "Insurance certificate", "Mooring agreement", "Radio transcript", "Engine overhaul", "Hull survey",
  "Safety drill record", "Storage lease", "Supplier quote", "Training certificates",
];

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  // Twenty records: eighteen that say nothing of the search below, and two that do.
  for (const name of REPORTS) await record(contract, `${name}.pdf`, [page(1, `${name}. Prepared for Bellhaven Marine Supply.`)]);
  await record(contract, "ER records.pdf", [
    page(1, "Emergency department note 03/03/2026. Lumbar strain after a rear-end collision. The patient was discharged home."),
    page(2, "Follow-up: lumbar pain improving with physical therapy.", { textSource: "ocr", quality: "low_confidence", qualityReason: "Some words are illegible" }),
    page(3, "", { textSource: "none", quality: "unreadable", qualityReason: "Too faint" }),
    page(4, "Signed HIPAA authorization."),
  ]);
  await record(lease, "Chiropractor bills.pdf", [page(1, "Billing for spinal adjustment, lumbar region.")]);
  await record(ridgeway, "Diligence summary.pdf", [
    page(1, "The seller settled a lumbar injury claim. Zanthor escrow, hip replacement."),
    page(2, "", { textSource: "none", quality: "unreadable", qualityReason: "Too faint" }),
  ]);
}, 180_000);

describe("finding records by what they say", () => {
  it("finds the record among twenty, with its best pages first and the words marked", async () => {
    const found = await searchRecords(db, danaM, "lumbar strain", { matterId: contract });
    expect(found).toMatchObject({ total: 1, pages: 1 });
    expect(found.records[0]).toMatchObject({
      name: "ER records.pdf",
      status: "ready",
      byName: false,
      pages: 1,
      matter: { id: contract, name: "Bellhaven contract dispute" },
      client: { name: "Bellhaven Marine Supply Inc." },
      best: [{ page: 1, quality: "ok", unshown: false }],
    });
    expect(marked(found.records[0]!)).toContain("[Lumbar] [strain] after a rear-end collision");

    const both = await searchRecords(db, danaM, "lumbar", { matterId: contract });
    expect(both.records[0]).toMatchObject({ pages: 2, best: [{ page: 2, quality: "low_confidence" }, { page: 1, quality: "ok" }] });
  });

  it("searches every matter the person can open, and only those", async () => {
    expect(names(await searchRecords(db, danaM, "lumbar")).sort()).toEqual(["Chiropractor bills.pdf", "Diligence summary.pdf", "ER records.pdf"]);
    expect(names(await searchRecords(db, samM, "lumbar")).sort()).toEqual(["Diligence summary.pdf", "ER records.pdf"]); // not on the lease's team
    expect(names(await searchRecords(db, priyaM, "lumbar")).sort()).toEqual(["Chiropractor bills.pdf", "ER records.pdf"]); // outside the wall
  });

  it("reads quotes, OR, a minus and an unfinished last word", async () => {
    const on = async (words: string) => names(await searchRecords(db, danaM, words));
    expect(await on('"rear-end collision"')).toEqual(["ER records.pdf"]);
    expect(await on('"collision rear"')).toEqual([]);
    expect((await on("collision OR spinal")).sort()).toEqual(["Chiropractor bills.pdf", "ER records.pdf"]);
    expect((await on("lumbar -collision -injury")).sort()).toEqual(["Chiropractor bills.pdf", "ER records.pdf"]); // page 2 of the ER records
    expect((await on('lumbar -"rear-end" -injur*')).sort()).toEqual(["Chiropractor bills.pdf", "ER records.pdf"]);
    expect((await on("lumb")).sort()).toEqual(["Chiropractor bills.pdf", "Diligence summary.pdf", "ER records.pdf"]);
    expect(await on("fracture or spina")).toEqual(["Chiropractor bills.pdf"]);
    expect(await on('"physical ther*"')).toEqual(["ER records.pdf"]);
    expect([await on("pain lumbar"), await on("\u201cpain lumbar\u201d")]).toEqual([["ER records.pdf"], []]);
    expect(await on("discharged hom")).toEqual(["ER records.pdf"]);
    // With only words to leave out there's nothing to look for, not in the names either.
    for (const nothing of ["", "   ", "*", "'", "\\", "!()&|:*", '"', '""', "fracture", "-lumbar", "-the", "OR", "or -lumbar"]) expect(await on(nothing)).toEqual([]);
  });

  it("tries the last word as the start of a longer one only when no page has it as it is", async () => {
    // Dana can open a page that says "hip", so the HIPAA form isn't what was asked for.
    expect(names(await searchRecords(db, danaM, "hip"))).toEqual(["Diligence summary.pdf"]);
    expect(names(await searchRecords(db, danaM, "hipa"))).toEqual(["ER records.pdf"]);
  });

  it("finds a record by its name, at the start of a word, whatever its state", async () => {
    const waiting = await file(contract, "MRI_lumbar-spine 2026.pdf");
    const lumbar = await searchRecords(db, danaM, "lumbar", { matterId: contract });
    expect(lumbar.records.map((r) => [r.name, r.byName, r.pages, r.status])).toEqual([
      ["MRI_lumbar-spine 2026.pdf", true, 0, "queued"],
      ["ER records.pdf", false, 2, "ready"],
    ]);
    const on = async (words: string) => names(await searchRecords(db, danaM, words, { matterId: contract }));
    expect(await on("spine mri")).toEqual(["MRI_lumbar-spine 2026.pdf"]);
    expect(await on("harbor mas")).toEqual(["Harbor master letter.pdf"]);
    expect(await on("the harbor")).toEqual(["Harbor master letter.pdf"]);
    expect(await on("spine -mri")).toEqual([]);
    // OR joins the two words beside it, in a name too, and what's left out counts for all of it.
    expect(await on("letter tide OR harbor")).toEqual(["Harbor master letter.pdf"]);
    expect(await on("harbor OR tide -letter")).toEqual(["Tide tables.pdf"]);
    expect(await on("arbor")).toEqual([]); // inside a word, not at its start
    expect(await on("pdf")).toEqual([]); // every name ends so
    await updateRecordDetails(db, danaM, waiting, { name: "ACME0042 ledger.pdf" });
    expect(await on("ledger acme00")).toEqual(["ACME0042 ledger.pdf"]);
    await updateRecordDetails(db, danaM, waiting, { name: "Neck X-ray.pdf" });
    expect([await on("mri"), await on("neck x-ray")]).toEqual([[], ["Neck X-ray.pdf"]]);
    await removeRecord(db, danaM, waiting);
    expect(await on("neck")).toEqual([]);
  });

  it("goes through a long answer a screen at a time, and says how much there is", async () => {
    const first = await searchRecords(db, danaM, "bellhaven", { matterId: contract, limit: 10 });
    const rest = await searchRecords(db, danaM, "bellhaven", { matterId: contract, skip: 10, limit: 10 });
    expect([first.total, first.records.length, rest.total, rest.records.length]).toEqual([18, 10, 18, 8]);
    expect(new Set([...names(first), ...names(rest)]).size).toBe(18);
    expect(await searchRecords(db, danaM, "bellhaven", { matterId: contract, skip: 40 })).toMatchObject({ total: 18, records: [] });
  });

  it("says what it couldn't search", async () => {
    expect((await searchRecords(db, danaM, "fracture", { matterId: contract })).unread).toEqual({ pages: 1, waiting: 0, failed: 0 });
    const waiting = await file(contract, "Late arrival.pdf");
    const failed = await file(contract, "Damaged.pdf");
    await claimRecordProcessing(db, failed);
    await failRecordProcessing(db, failed, "The file is damaged");
    expect((await searchRecords(db, danaM, "fracture", { matterId: contract })).unread).toEqual({ pages: 1, waiting: 1, failed: 1 });
    for (const id of [waiting, failed]) await removeRecord(db, danaM, id);
    expect((await searchRecords(db, danaM, "fracture", { matterId: contract })).unread).toEqual({ pages: 1, waiting: 0, failed: 0 });
  });

  it("answers for a page that says one word 22,000 times", async () => {
    const id = await record(contract, "Glossary.pdf", [page(1, "contract ".repeat(22_000))]);
    const { records } = await searchRecords(db, danaM, "contract", { matterId: contract });
    expect(records.map((r) => [r.id, marked(r).slice(0, 21)])).toEqual([[id, "[contract] [contract]"]]);
    await removeRecord(db, danaM, id);
  }, 30_000);

  it("finds a page with more different words than the index has room for", async () => {
    const numbers = Array.from({ length: 25_000 }, (_, i) => String(100_000 + i * 7));
    const id = await record(contract, "Accounts.pdf", [page(1, numbers.join(" ")), page(2, "End of the list.")]);
    const on = async (words: string) => (await searchRecords(db, danaM, words, { matterId: contract })).records.map((r) => [r.id, r.best.map((b) => b.page)]);
    for (const words of [numbers.at(-1)!, "27499*", `${numbers[0]} -list`]) expect([words, await on(words)]).toEqual([words, [[id, [1]]]]);
    for (const words of ["100001", `${numbers[0]} list`]) expect([words, await on(words)]).toEqual([words, []]);
    await removeRecord(db, danaM, id);
  }, 30_000);

  it("goes through a matter's pages, and not through all its records for each of them", async () => {
    // Nobody has looked these tables over (analyze), as after a firm's first upload: Postgres takes them to be nearly empty.
    const matter = async (records: number) => {
      const { rows } = await pg.query<{ id: string }>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Ledgers', 'open', $3) returning id", [SEED.firmId, SEED.clients.bellhaven, dana]);
      const id = rows[0]!.id;
      await pg.query(
        `insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
         select $1, 'Statement ' || n || '.pdf', lpad(to_hex(n + 1000000), 64, '0'), 100, 'application/pdf', '', $2 from generate_series(1, $3::integer) n`,
        [id, dana, records],
      );
      await record(id, "Ledger.pdf", Array.from({ length: 400 }, (_, i) => page(i + 1, `Ledger page ${i + 1}.`)));
      return id;
    };
    const matters = [await matter(0), await matter(4000)];
    const quickest = [Infinity, Infinity];
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      expect(await searchRecords(db, danaM, "ledger", { matterId: matters[i % 2]! })).toMatchObject({ total: 1, pages: 400 });
      quickest[i % 2] = Math.min(quickest[i % 2]!, performance.now() - start);
    }
    expect(quickest[1]! / quickest[0]!).toBeLessThan(4);
  }, 60_000);

  it("is stopped after five seconds, so that no search keeps a connection to itself", async () => {
    const sent: string[] = [];
    const heard: SpectorDb = {
      ...db,
      asMember: (userId, fn) =>
        db.asMember(userId, (q) =>
          fn({
            query: (sql, params) => {
              sent.push(sql.match(/statement_timeout = '5s'|search_records|find_in_record/)?.[0] ?? sql);
              return q.query(sql, params);
            },
          }),
        ),
    };
    await searchRecords(heard, danaM, "lumbar");
    await findInRecord(heard, danaM, crypto.randomUUID(), "lumbar", 1);
    expect(sent).toEqual(["statement_timeout = '5s'", "search_records", "statement_timeout = '5s'", "find_in_record"]);
  });
});

describe("every word a page says", () => {
  /** What's marked on a page of its own, or null when the page isn't found. */
  const marks = async (text: string, words: string): Promise<string[] | null> => {
    const r = await pg.query<{ found: boolean | null; marks: string[] | null }>(
      `select private.all_words($1) @@ private.record_query($2) as found, (select array_agg(substr($1, p.at + 1, p.until - p.at) order by p.at, p.until) from private.found_places($1, $2) p) as marks`,
      [text, words],
    );
    const { found, marks: at } = r.rows[0]!;
    if (found && !at) throw new Error(`Found, and nothing marked, for ${words}`);
    return found ? at : null;
  };

  it.each<[string, Record<string, string[] | null>]>([
    ["Pt c/o neck/back pain x 2 yrs, prior to the accident.", { neck: ["neck"], back: ["back"], "neck pain": ["neck", "pain"], "neck/back": ["neck/back"], '"back pain"': ["back pain"] }],
    ["MRI: disc herniation at L4/L5 and C5/C6.", { L5: ["L5"], l4: ["L4"], "L4/L5": ["L4/L5"], "L4-L5": ["L4/L5"], "L5/L4": null }],
    ["Diagnosis: whiplash/concussion. History of alcohol/drug abuse.", { concussion: ["concussion"], "alcohol abuse": ["alcohol", "abuse"] }],
    ["Denies chest pain.Patient smokes daily.", { "patient smokes": ["Patient", "smokes"], '"pain patient"': ["pain.Patient"] }],
    ["Signed by Dr.Okafor on 03/02/2026.", { okafor: ["Okafor"], "Dr. Okafor": ["Dr", "Okafor"], "03/02/2026": ["03/02/2026"], "2026": ["2026"], "03/2026": null }],
    ["A rear-end collision.", { "rear-end": ["rear-end"], "rear end": ["rear", "end"], '"rear end"': ["rear-end"], rear: ["rear"] }],
    ["He was hit from the rear end of the car.", { "rear-end": ["rear end"] }],
    ["The patient's chart and the patients\u2019 bills.", { "patient's": ["patient", "patients"], patients: ["patient", "patients"], '"patient\'s chart"': ["patient's chart"] }],
    ["Se\u00f1or Pe\u00f1a met Zo\u00eb and Pen\u0303a.", { pena: ["Pe\u00f1a", "Pen\u0303a"], "PE\u00d1A": ["Pe\u00f1a", "Pen\u0303a"], zoe: ["Zo\u00eb"] }],
    ["A con\ufb01dential \ufb01le.", { confidential: ["con\ufb01dential"], file: ["\ufb01le"] }],
    ["Negligence, negligently, neglected.", { "negligen!": ["Negligence", "negligently"], "negligen*": ["Negligence", "negligently"], neglect: ["neglected"] }],
    ["The contract\u00b9 and the lease2 say what damages13 follow.\u00b3", { damages: ["damages"], "damages13": ["damages13"], '"contract and the lease say"': ["contract\u00b9 and the lease2 say"], '"what damages follow"': ["what damages13 follow"], "follow3": null }],
    ["Paid $500\u00b2, then $1,200\u00b9 for Exhibit4 on the 2nd.", { "$500": ["500"], "$1,200.00": ["1,200"], "5002": null, exhibit: ["Exhibit"], "exhibit 4": ["Exhibit", "4"], "2nd": ["2nd"] }],
    ["Took 500mg at 5:30pm, or 5:45p.m.", { "500 mg": ["500", "mg"], '"500 mg at"': ["500mg at"], "500mg": ["500mg"], "5:30": ["5:30"], '"5:30 pm"': ["5:30pm"], '"5:45 pm"': ["5:45p.m."], '"5:45 p.m."': ["5:45p.m."] }],
    ["The 401k on June 4th, Exhibit12, ACME000123, a W2 and 800 mg.", { "401(k)": ["401k"], "401k": ["401k"], "June 4": ["June", "4"], '"June 4th"': ["June 4th"], '"exhibit 12"': ["Exhibit12"], Exhibit12: ["Exhibit12"], "W-2": ["W2"], "800mg": ["800 mg"], acme: null, ACME000123: ["ACME000123"] }],
    ["ACME0042 and Exhibit12 are due on the 21st, in 3days.", { "ACME004*": ["ACME0042"], '"acme0042 and exhibit1!"': ["ACME0042 and Exhibit12"], "21s*": ["21st"], "3d*": ["3days"], "exhibit2*": null, '"acme 004*"': null }],
    ["Under 42 U.S.C. \u00a7 1983, Acme, L.L.C. and J. Reyes, M.D. agree.", { "42 USC 1983": ["42", "U.S.C.", "1983"], '"42 U.S.C. 1983"': ["42 U.S.C. \u00a7 1983"], LLC: ["L.L.C."], "l.l.c.": ["L.L.C."], '"Reyes MD"': ["Reyes, M.D."], us: null }],
    ["See 42 U. S. C. \u00a7 1983 and J. R. Reyes. A plan B.", { "42 USC 1983": ["42", "U. S. C.", "1983"], '"42 U.S.C. 1983"': ["42 U. S. C. \u00a7 1983"], "JR Reyes": ["J. R.", "Reyes"], '"Reyes A plan"': ["Reyes. A plan"] }],
    ["At 4:00 a.m. M.D. Reyes came; at 6 p.m. J. R. Hale left.", { '"4:00 am"': ["4:00 a.m."], '"MD Reyes"': ["M.D. Reyes"], '"6 pm"': ["6 p.m."], '"JR Hale"': ["J. R. Hale"] }],
    ["28 USC 1331, the FDIC and US Bank. Call us; it is late.", { "28 U.S.C. 1331": ["28", "USC", "1331"], '"28 U.S.C. 1331"': ["28 USC 1331"], "F.D.I.C.": ["FDIC"], "U.S. Bank": ["US", "Bank", "us"], '"U.S. Bank"': ["US Bank"], "U.S.": null, "I.T.": null, "bank -U.S.": ["Bank"] }],
    ["42 U.S.C. \u00a7 1983 allows damages3 for medica-\ntion errors.", { '"42 U.S.C. 1983 allows damages"': ["42 U.S.C. \u00a7 1983 allows damages"], '"USC 1983 allows damages for medication errors"': ["U.S.C. \u00a7 1983 allows damages3 for medica-\ntion errors"], '"errors 42"': null }],
    ["From: +14155550123", { "+14155550123": ["14155550123"], "+14155550123 threat": null, "from w/5 +3 14155550123": ["14155550123"] }],
    ["Request for medical records.", { '"medical rec*"': ["medical records"], '"for medical rec!"': ["for medical records"], 'request -"medical rec*"': null, "\u201cmedical records\u201d": ["medical records"], "request -\u201cmedical records\u201d": null, 'request -"medical bill*"': ["Request"] }],
    ["The lens was scratched, an alias.", { lenses: ["lens"], aliases: ["alias"], "scratched \u0301": ["scratched"], "\u0301": null }],
    ["Kai of Hawai\u02bbi met O\u02bcBrien.", { "Hawai'i": ["Hawai\u02bbi"], "O'Brien": ["O\u02bcBrien"], "O\u02bcBrien": ["O\u02bcBrien"] }],
    ["The lumbar strain settled.", { "lumbar w/5 strain": ["lumbar", "strain"], "lumbar /p strain": ["lumbar", "strain"], "lumbar AND strain": ["lumbar", "strain"] }],
  ])("%s", async (text, asked) => {
    for (const [words, expected] of Object.entries(asked)) expect([words, await marks(text, words)]).toEqual([words, expected]);
  });

  it("reads an amount however it's written", async () => {
    const text = "Balance due: $1,200.50 to Mercy Hospital, paid $1200 and $500 on acct. 00123-A.";
    expect(await marks(text, "1200.50")).toEqual(["1,200.50"]);
    expect(await marks(text, "$1,200.50")).toEqual(["1,200.50"]);
    expect(await marks(text, "1,200")).toEqual(["1,200", "1200"]);
    expect(await marks(text, "$500.00")).toEqual(["500"]);
    expect(await marks(text, "00123-A")).toEqual(["00123-A"]);
    expect(await marks(text, "200.50")).toEqual(["200.50"]);
    expect(await marks(text, "$12,005.00")).toBeNull();
  });

  it("looks for a common word when it's asked for: by itself, or in quotes", async () => {
    const text = "The last will of Ruth Hale. A motion to dismiss was sent to the court.";
    expect(await marks(text, "will")).toEqual(["will"]);
    expect(await marks(text, "the")).toEqual(["The", "the"]);
    expect(await marks(text, '"last will"')).toEqual(["last will"]);
    // Together, and nowhere else: not every "to" on the page.
    expect(await marks(text, '"motion to dismiss"')).toEqual(["motion to dismiss"]);
    expect(await marks(text, '"motion for dismiss"')).toBeNull();
    // Next to other words it takes no page away.
    expect(await marks(text, "a motion by the court")).toEqual(["motion", "court"]);
    expect(await marks(text, '"not" motion')).toBeNull();
    // Ruled out, it counts in quotes only.
    expect(await marks(text, "motion -will")).toEqual(["motion"]);
    expect(await marks(text, 'motion -"will"')).toBeNull();
  });

  it("joins by OR only the two words beside it, and leaves a word out of the whole search", async () => {
    const text = "Cervical strain, seen by Reyes. Settlement reached.";
    expect(await marks(text, "Okafor lumbar OR cervical")).toBeNull();
    expect(await marks(text, "Reyes lumbar OR cervical")).toEqual(["Cervical", "Reyes"]);
    expect(await marks(text, "lumbar OR thoracic OR cervical reached")).toEqual(["Cervical", "reached"]);
    expect(await marks(text, "lumbar OR cervical -settlement")).toBeNull();
    expect(await marks(text, "cervical -settlement OR lumbar")).toBeNull();
    expect(await marks(text, "lumbar OR cervical -thoracic")).toEqual(["Cervical"]);
  });

  it("takes the accents off a long page without going through all of it for each", async () => {
    // private.fold compares every letter it's given with 575 others. Here it says how many it was given.
    const given = (text: string) =>
      pg.transaction(async (tx) => {
        await tx.exec(`savepoint as_it_was;
          create or replace function private.fold(t text) returns text language plpgsql immutable as $$
          begin perform set_config('test.given', (coalesce(nullif(current_setting('test.given', true), ''), '0')::int + length(t))::text, true); return lower(t); end $$`);
        await tx.query("select private.plain_words($1)", [text]);
        const { rows } = await tx.query<{ n: number }>("select coalesce(nullif(current_setting('test.given', true), ''), '0')::int as n");
        await tx.exec("rollback to savepoint as_it_was");
        return rows[0]!.n;
      });
    const page = "\u0414\u043e\u0433\u043e\u0432\u043e\u0440 \u5f20\u4e09. ".repeat(500);
    expect([await given(page), await given(`${page}Pe\u00f1a, Pe\u00f1a, Zo\u00eb`)]).toEqual([0, 2]);
  });

  it("takes the accents off all the words of a reading at once, and not off each", async () => {
    // It says how often it was asked. Word by word, a page in Russian took a search half a second.
    const page = "\u0414\u043e\u0433\u043e\u0432\u043e\u0440 \u0430\u0440\u0435\u043d\u0434\u044b\u00b2 \u0438 Pe\u00f1a. ".repeat(300);
    const { calls, places } = await pg.transaction(async (tx) => {
      await tx.exec(`savepoint as_it_was;
        alter function private.plain_words(text) rename to plain_words_as_built;
        create function private.plain_words(t text) returns text language plpgsql immutable as $$
        begin perform set_config('test.asked', (coalesce(nullif(current_setting('test.asked', true), ''), '0')::int + 1)::text, true); return private.plain_words_as_built(t); end $$`);
      const asked = async () => (await tx.query<{ n: number }>("select coalesce(nullif(current_setting('test.asked', true), ''), '0')::int as n")).rows[0]!.n;
      await tx.query("select count(*) from private.found_places('', $1)", ["\u0434\u043e\u0433\u043e\u0432\u043e\u0440 pena"]);
      const before = await asked();
      const { rows } = await tx.query<{ n: number }>("select count(*)::int as n from private.found_places($1, $2)", [page, "\u0434\u043e\u0433\u043e\u0432\u043e\u0440 pena"]);
      const calls = (await asked()) - 2 * before;
      await tx.exec("rollback to savepoint as_it_was");
      return { calls, places: rows[0]!.n };
    });
    expect(places).toBe(600);
    // There are four ways to read a page.
    expect(calls).toBeLessThan(10);
  });

  it("keeps every place of a common word on an ordinary page, and still reads its words another way", async () => {
    const line = "The tenant pays rent to the landlord on the first day of a month, and keeps its own roof, gutters and drains in good repair. ";
    const text = `${line.repeat(6)}See Smith v. Jones, 42 U.S.C. 1983 (9th Cir. 2019).\u00b3 ${line.repeat(7)}The defen-\ndant agreed on June 4th. ${line.repeat(22)}Paid by the guarantor1.`;
    // " the" stands there when some of its places are lost: then the page's text has to be read for a quote with it.
    const { rows } = await pg.query<{ lost: string[] }>("select array(select w from unnest(tsvector_to_array(private.all_words($1))) w where starts_with(w, ' ')) as lost", [text]);
    expect([text.match(/\bthe\b/gi)!.length, rows[0]!.lost]).toEqual([107, []]);

    const id = await record(contract, "Lease brief.pdf", [page(1, text)]);
    const found = async (words: string) => (await findInRecord(db, danaM, id, words, 1))!.spans.map((s) => text.slice(s.start, s.end));
    expect(await found("42 USC 1983")).toEqual(["42", "U.S.C.", "1983"]);
    expect(await found('"to the landlord on the first day"')).toHaveLength(35);
    // As far as a search reads, on both sides of a word that's printed another way.
    const cited = text.slice(text.indexOf("own roof, gutters and drains in good repair. See Smith"), text.indexOf(").\u00b3 The"));
    expect(await found(`"${cited.replace("U.S.C.", "USC").replace("9th", "9")}"`)).toEqual([cited]);
    expect(await found('"defendant agreed on June 4"')).toEqual(["defen-\ndant agreed on June 4"]);
    expect(await found('"by the guarantor"')).toEqual(["by the guarantor"]);
    expect(await found('"the good repair"')).toEqual([]);
    await removeRecord(db, danaM, id);
  });

  it("finds a word that a line breaks in two, whole and in its parts", async () => {
    // As a PDF's reader joins the lines, as a page is typed, and with a soft hyphen.
    for (const joint of ["\ufffe", "-\n", "\u00ad"]) {
      const text = `Given medica${joint}tion errors after a rear${joint}end collision.`;
      expect(await marks(text, "medications")).toEqual([`medica${joint}tion`]);
      expect(await marks(text, '"medication errors"')).toEqual([`medica${joint}tion errors`]);
      expect(await marks(text, "medicat*")).toEqual([`medica${joint}tion`]);
      expect(await marks(text, '"rear-end collision"')).toEqual([`rear${joint}end collision`]);
    }
  });

  it("finds and marks the same, whatever stands between the words", async () => {
    const words = ["medication", "will", "to", "rear", "end", "L4", "1,200.50", "03/03/2026", "Pe\u00f1a", "O'Brien", "patient's", "x", "5mgs", "\u65e5\u672c\u8a9e", "Dr", "\u00bd", "\u{1F9B4}"];
    const between = [" ", ", ", ".", "/", "-", "-\n", "\ufffe", "\u00ad", "\n", "\u00a0", "\u0002", "\u2026", "\u201d", "'", "(", "&", "\u0001"];
    // Every word next to every other, joined each way in turn: both are found, alone and together, and what's marked is what was asked.
    const cases = words.flatMap((a, i) => words.map((b, k) => ({ text: `${a}${between[(i * 5 + k) % between.length]}${b} end.`, a, b })));
    const said = (asked: string) => /[\p{L}\p{N}]/u.test(asked.replaceAll("\u00bd", "")); // a half and a bone are no words
    const r = await pg.query<{ text: string; asked: string; found: boolean; places: string[] | null }>(
      `select text, asked, coalesce(private.all_words(text) @@ private.record_query(asked), false) as found,
              (select array_agg(substr(text, p.at + 1, p.until - p.at)) from private.found_places(text, asked) p) as places
       from unnest($1::text[], $2::text[]) as x (text, asked)`,
      [cases.flatMap((c) => [c.text, c.text, c.text]), cases.flatMap((c) => [c.a, c.b, `"${c.a} ${c.b}"`])],
    );
    const wrong = r.rows.filter((x) => x.found !== (x.places !== null) || (said(x.asked) && !x.found) || x.places?.some((p) => !/^[\p{L}\p{N}].*[\p{L}\p{N}]$|^[\p{L}\p{N}]$/su.test(p)));
    expect(wrong).toEqual([]);
    expect(r.rows).toHaveLength(words.length ** 2 * 3);
  }, 30_000);
});

describe("what the file holds beside a page", () => {
  it("is found, told apart from the page, and comes after what pages say", async () => {
    const id = await record(contract, "Lease draft.docx", [
      page(1, "The rent is $500 a month.", { unshown: "Deleted: The penthouse rent is waived. Penthouse, penthouse, penthouse." }),
      page(2, "", { textSource: "none", quality: "blank", qualityReason: "Nothing on it", unshown: "Hidden: penthouse keys." }),
    ]);
    const other = await record(contract, "Lease.docx", [page(1, "The tenant takes the penthouse on the first of the month, with its keys, terrace, storage room and parking space.")]);
    const found = await searchRecords(db, danaM, "penthouse", { matterId: contract });
    expect(found.records.map((r) => [r.id, r.pages, r.best.map((b) => [b.page, b.unshown])])).toEqual([
      [other, 1, [[1, false]]],
      [id, 2, [[1, true], [2, true]]],
    ]);
    expect(marked(found.records[1]!, 1)).toBe("Hidden: [penthouse] keys.");
    expect(await findInRecord(db, danaM, id, "penthouse rent", 1)).toEqual({ pages: [1], revision: 1, spans: [], unshown: expect.arrayContaining([{ start: 13, end: 22 }]) });
    expect(await findInRecord(db, danaM, id, "rent", 1)).toMatchObject({ pages: [1], spans: [{ start: 4, end: 8 }], unshown: [{ start: 23, end: 27 }] });
    // Ruled out by the page, so not found by what's beside it.
    expect((await searchRecords(db, danaM, "penthouse -month", { matterId: contract })).records.map((r) => r.best.map((b) => b.page))).toEqual([[2]]);
    expect(await findInRecord(db, danaM, id, "penthouse -month", 1)).toEqual({ pages: [2], revision: 1, spans: [], unshown: [] });
    expect((await listRecordPages(db, danaM, id)).map((p) => p.unshown)).toEqual(["Deleted: The penthouse rent is waived. Penthouse, penthouse, penthouse.", "Hidden: penthouse keys."]);
    for (const r of [id, other]) await removeRecord(db, danaM, r);
  });

  it("is kept as it was read: nobody changes it, and a correction of the page leaves it", async () => {
    const id = await record(contract, "Side letter.docx", [page(1, "We agre.", { unshown: "Deleted: not" })]);
    const [p] = await listRecordPages(db, danaM, id);
    await expect(pg.query("update public.evidence_pages set unshown = null where id = $1", [p!.id])).rejects.toThrow(/never changes/);
    expect(await correctRecordPageText(db, danaM, { pageId: p!.id, revision: 1, text: "We agree.", reason: "A letter missing" })).toBe("saved");
    expect(await listRecordPages(db, danaM, id)).toMatchObject([{ text: "We agree.", unshown: "Deleted: not", textRevision: 2 }]);
    await removeRecord(db, danaM, id);
  });
});

describe("a colleague outside the wall", () => {
  it("gets the answer of a word nobody wrote, for the walled matter's words, its record's name and its address", async () => {
    const nobodyWrote = await searchRecords(db, priyaM, "qwertyuiop");
    expect(await searchRecords(db, samM, "zanthor")).toMatchObject({ total: 1, pages: 1 });
    expect(await searchRecords(db, priyaM, "zanthor")).toEqual(nobodyWrote);
    expect(await searchRecords(db, priyaM, "zant")).toEqual(nobodyWrote);
    expect(await searchRecords(db, priyaM, "diligence")).toEqual(nobodyWrote);
    expect(await searchRecords(db, priyaM, "ridgeway")).toEqual(nobodyWrote);
    const elsewhere = await searchRecords(db, priyaM, "zanthor", { matterId: ridgeway });
    expect(elsewhere).toEqual(await searchRecords(db, priyaM, "zanthor", { matterId: crypto.randomUUID() }));
    expect(elsewhere).toEqual({ total: 0, pages: 0, unread: { pages: 0, waiting: 0, failed: 0 }, records: [] });
  });

  it("isn't told by what's missing either: no place taken, no count, and no word read another way", async () => {
    // Dana's first place goes to the walled record; Priya's list starts with what Priya can open, and is one shorter.
    expect(await searchRecords(db, danaM, "lumbar", { limit: 1 })).toMatchObject({ total: 3 });
    const first = await searchRecords(db, priyaM, "lumbar", { limit: 1 });
    expect(first).toMatchObject({ total: 2, pages: 3 });
    expect(first.records).toHaveLength(1);
    // "hip" stands only behind the wall: for Priya no page has it, so it's read as the start of a word, as it would be
    // if the walled record didn't exist.
    expect(names(await searchRecords(db, priyaM, "hip"))).toEqual(["ER records.pdf"]);
  });

  it("isn't told by the time it takes: no page behind the wall is opened, and the index keeps each matter's words apart", async () => {
    const by = (words: string) => opened(priya, words, "off");
    expect(await by("lumbar")).toBeGreaterThan(0);
    for (const words of ["zanthor", "zanthor*", "lumbar zanthor", "lumbar -zanthor"]) expect([words, await by(words)]).toEqual([words, await by(words.replace("zanthor", "qwertyuiop"))]);
    const { rows } = await pg.query<{ shared: number; own: number }>(
      `select count(*) filter (where word not like p.matter_id || ' %')::int as shared, count(*)::int as own
       from public.evidence_pages p, unnest(tsvector_to_array(private.own_words(p.matter_id, p.search))) word`,
    );
    expect(rows[0]!.shared).toBe(0);
    expect(rows[0]!.own).toBeGreaterThan(100);
  });

  it("can't look inside the record, and learns nothing from asking", async () => {
    const id = (await searchRecords(db, danaM, "zanthor")).records[0]!.id;
    expect(await findInRecord(db, danaM, id, "zanthor", 1)).toMatchObject({ pages: [1] });
    expect(await findInRecord(db, priyaM, id, "zanthor", 1)).toBeNull();
    expect(await findInRecord(db, priyaM, crypto.randomUUID(), "zanthor", 1)).toBeNull();
  });

  it("nor can somebody at another firm, or a visitor", async () => {
    const stranger = "5eed0000-0000-4000-8000-00000000aaaa";
    await createUser(pg, stranger, "stranger@other.example");
    expect(await searchRecords(db, { userId: stranger, firmId: SEED.firmId }, "lumbar")).toMatchObject({ total: 0, unread: { pages: 0, waiting: 0, failed: 0 } });
    await expect(asAnon(pg, (tx) => tx.query("select public.search_records($1, 'lumbar')", [SEED.firmId]))).rejects.toThrow(/permission denied/);
    await expect(asAnon(pg, (tx) => tx.query("select public.find_in_record($1, 'lumbar')", [SEED.firmId]))).rejects.toThrow(/permission denied/);
    // A member asking for a firm that isn't theirs.
    const other = await asUser(pg, dana, (tx) => tx.query<{ found: { total: number } }>("select public.search_records($1, 'lumbar') as found", [crypto.randomUUID()]));
    expect(other.rows[0]!.found.total).toBe(0);
  });
});

describe("what a record's pages say now", () => {
  it("follows a correction: the new words are found, the old ones aren't", async () => {
    const id = await record(contract, "Orthopedic note.pdf", [page(1, "Diagnosis: torn rnuscle, left shoulder.")]);
    const [p] = await listRecordPages(db, danaM, id);
    expect(names(await searchRecords(db, danaM, "torn muscle"))).toEqual([]);
    expect(await correctRecordPageText(db, danaM, { pageId: p!.id, revision: 1, text: "Diagnosis: torn muscle, left shoulder.", reason: "Misread letters" })).toBe("saved");
    expect(names(await searchRecords(db, danaM, "torn muscle"))).toEqual(["Orthopedic note.pdf"]);
    expect(names(await searchRecords(db, danaM, "rnuscle"))).toEqual([]);
    // The places are in this reading of the page.
    expect(await findInRecord(db, danaM, id, "muscle", 1)).toEqual({ pages: [1], revision: 2, spans: [{ start: 16, end: 22 }], unshown: [] });
  });

  it("stops finding a removed record, and finds it again once it's restored", async () => {
    const id = await record(contract, "Old bill.pdf", [page(1, "Acupuncture sessions, twelve weeks.")]);
    expect(names(await searchRecords(db, danaM, "acupuncture"))).toEqual(["Old bill.pdf"]);
    await removeRecord(db, danaM, id);
    expect(names(await searchRecords(db, danaM, "acupuncture"))).toEqual([]);
    expect(await findInRecord(db, danaM, id, "acupuncture", 1)).toBeNull();
    await restoreRecord(db, danaM, id);
    expect(names(await searchRecords(db, danaM, "acupuncture"))).toEqual(["Old bill.pdf"]);
  });

  it("finds a page filed twice once, and still finds the copy when the first record is removed", async () => {
    const first = await record(contract, "First set.pdf", [page(1, "Podiatry consult notes.")]);
    const [original] = await listRecordPages(db, danaM, first);
    const second = await record(contract, "Second set.pdf", [
      page(1, "Cover letter."),
      page(2, "Podiatry consult notes.", { quality: "duplicate", qualityReason: "Same as page 1 of First set.pdf", duplicateOfPageId: original!.id }),
    ]);
    expect(await searchRecords(db, danaM, "podiatry")).toMatchObject({ total: 1, pages: 1, records: [{ name: "First set.pdf" }] });
    // The page it repeats is looked up by itself, and not every page there is gone through.
    const filler = await record(contract, "Filler.pdf", Array.from({ length: 500 }, (_, i) => page(i + 1, `Filler ${i + 1}.`)));
    expect(await opened(dana, "podiatry")).toBeLessThan(100);
    await removeRecord(db, danaM, filler);
    expect(await findInRecord(db, danaM, second, "podiatry", 2)).toEqual({ pages: [2], revision: 1, spans: [{ start: 0, end: 8 }], unshown: [] });
    await removeRecord(db, danaM, first);
    expect(await searchRecords(db, danaM, "podiatry")).toMatchObject({ total: 1, pages: 1, records: [{ name: "Second set.pdf", best: [{ page: 2, quality: "duplicate" }] }] });
  });

  it("finds nothing on a deleted matter", async () => {
    const id = await record(lease, "Dermatology.pdf", [page(1, "Dermatology referral.")]);
    expect(names(await searchRecords(db, danaM, "dermatology"))).toEqual(["Dermatology.pdf"]);
    await pg.query("update public.matters set deleted_at = now() where id = $1", [lease]);
    expect(names(await searchRecords(db, danaM, "dermatology"))).toEqual([]);
    expect(await findInRecord(db, danaM, id, "dermatology", 1)).toBeNull();
    await pg.query("update public.matters set deleted_at = null where id = $1", [lease]);
  });
});

describe("looking inside one record", () => {
  it("lists every page with the words, and where they are on the page asked for", async () => {
    const text = "Tab\there \u{1F9B4} bone scan.\nBone density: normal.\u0002 See <b>bone</b> notes.";
    const id = await record(contract, "Bone scans.pdf", [page(1, text), page(2, "Nothing here."), page(3, "Bones of the left hand.")]);
    const found = await findInRecord(db, danaM, id, "bone", 1);
    expect(found!.pages).toEqual([1, 3]);
    expect(found!.spans.map((s) => text.slice(s.start, s.end))).toEqual(["bone", "Bone", "bone"]);
    expect(await findInRecord(db, danaM, id, "bone", 2)).toEqual({ pages: [1, 3], revision: 1, spans: [], unshown: [] });
    expect(await findInRecord(db, danaM, id, "bone", 99)).toEqual({ pages: [1, 3], revision: null, spans: [], unshown: [] });
    expect(await findInRecord(db, danaM, id, "dens", 1)).toMatchObject({ pages: [1], spans: [{ start: text.indexOf("density"), end: text.indexOf(":") }] });
    expect(await findInRecord(db, danaM, id, "elbow", 1)).toEqual({ pages: [], revision: 1, spans: [], unshown: [] });
  });

  it("finds a passage longer than a search reads, wherever it's cut", async () => {
    const passage =
      "Defendant maintained the stairway in a dangerous condition for eleven weeks, ignored written complaints from three tenants, and removed the handrail two days before Plaintiff slipped on the seventh step, struck the landing below, and suffered a trimalleolar fracture that required surgery, plates, and nine months away from work.";
    const id = await record(contract, "Complaint.pdf", [page(1, `1. ${passage}`)]);
    const said = passage.split(" ");
    for (let from = 0; said.slice(from).join(" ").length > 200; from++) {
      const pasted = said.slice(from).join(" ");
      expect([pasted, names(await searchRecords(db, danaM, pasted, { matterId: contract })), (await findInRecord(db, danaM, id, pasted, 1))!.pages]).toEqual([pasted, ["Complaint.pdf"], [1]]);
    }
    await removeRecord(db, danaM, id);
  }, 30_000);
});

describe("a page with more words than the index keeps the places of", () => {
  const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().replace(/^(\d+)-(\d+)-(\d+).*/, "$2/$3/$1");
  // It keeps 255 places for a word: a statement of 150 rows with two dates each; a lease; and a word after 300 others with its stem.
  const statement = Array.from({ length: 150 }, (_, i) => `${day(i)} ${day(i)} POS PURCHASE ${1000 + i} HARBOR FUEL`).join("\n");
  const last = "This applies where the law requires a guarantor.";
  const terms = `${"The parties agree to the terms of the lease, and the landlord agrees to the rent. ".repeat(300)}${last}`;
  const denials = `${"He was lying. ".repeat(300)}It was a lie.`;
  // And none after the 16,383rd word.
  const long = `${"So it goes. ".repeat(5600)}${last}`;
  const texts = [statement, terms, denials, terms, long];
  let id: string;
  beforeAll(async () => {
    id = await record(contract, "Production.pdf", texts.map((text, i) => (i === 3 ? page(4, "The rent is due.", { unshown: text }) : page(i + 1, text))));
  }, 60_000);

  it.each<[string, Record<number, string[]>]>([
    ["05/10/2025", { 1: ["05/10/2025", "05/10/2025"] }],
    ["12/05/2025", {}], // each of its numbers is there, in other dates
    ['purchase -"05/10/2025"', {}],
    ['purchase -"12/05/2025" "1149 harbor"', { 1: [...Array.from({ length: 150 }, () => "PURCHASE"), "1149 HARBOR"] }],
    ['"applies where the law requires"', { 2: ["applies where the law requires"], 4: ["applies where the law requires"], 5: ["applies where the law requires"] }],
    ['"applies where the lease requires"', {}],
    ["guarant*", { 2: ["guarantor"], 4: ["guarantor"], 5: ["guarantor"] }],
    ["lie*", { 3: ["lie"] }],
    ['guarantor -"the law requires"', {}],
    ['guarantor -"the landlord requires" -goes', { 2: ["guarantor"], 4: ["guarantor"] }],
    ['guarantor -"rent is due"', { 2: ["guarantor"], 5: ["guarantor"] }], // the page says it, beside which the lease stands
  ])("is found by %s when its text says so, and only then", async (words, expected) => {
    const pages = Object.keys(expected).map(Number);
    const found = (await searchRecords(db, danaM, words, { matterId: contract })).records.find((r) => r.id === id);
    expect(found?.best.map((b) => b.page).sort() ?? []).toEqual(pages);
    for (const [i, b] of (found?.best ?? []).entries()) expect(marked(found!, i)).toContain(`[${expected[b.page]!.at(-1)!}]`);
    for (const pageNo of pages.length ? pages : [1]) {
      const inside = (await findInRecord(db, danaM, id, words, pageNo))!;
      const said = (pageNo === 4 ? inside.unshown : inside.spans).map((s) => texts[pageNo - 1]!.slice(s.start, s.end));
      expect([inside.pages, said]).toEqual([pages, expected[pageNo] ?? []]);
    }
  }, 20_000);
});

describe("any page, and any search", () => {
  // As a page prints it, and as somebody types it.
  const SAID = [
    ["contract1", "contract", "contracts"], ["damages\u00b3", "damages", "damage"], ["500mg", "500 mg", "500"], ["5:30pm", "5:30", "5:30 pm"], ["9:15a.m.", "9:15 am", "9:15 a.m."],
    ["U.S.C.", "USC", "U.S.C."], ["M.D.", "MD", "M.D."], ["medica-\ntion", "medication", "medications"], ["rear-\nend", "rear-end", "rear"], ["05/10/2025", "05/10/2025", "2025"],
    ["10/05/2025", "10/05/2025", "10"], ["$1,200.50", "1200.50", "$1,200"], ["$500", "$500.00", "500"], ["lens", "lenses", "lens"], ["lying", "lie", "lying"], ["2nd", "2nd", "2"],
    ["Exhibit12", "Exhibit 12", "12"], ["W2", "W-2", "W2"], ["401(k)", "401k", "401(k)"], ["USC", "U.S.C.", "USC"], ["us", "U.S.", "us"], ["it", "I.T.", "it"], ["DOE0042", "DOE0042", "doe0042"],
    ["the", "the", "the"], ["will", "will", "will"], ["patient's", "patients", "patient's"], ["Pe\u00f1a", "pena", "PE\u00d1A"], ["knee", "knees", "knee"], ["x", "x", "x"],
  ] as const;

  it("a page is found exactly when what was asked is in its text, or beside it, and what was ruled out isn't", async () => {
    let state = 5;
    const under = (n: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * n);
    };
    const some = (n: number) => Array.from({ length: n }, () => SAID[under(SAID.length)]!);
    const print = (said: (typeof SAID)[number][]) => said.map(([printed]) => printed + [" ", " ", ", ", ". ", "/"][under(5)]).join("");
    const pages = Array.from({ length: 14 }, (_, i) => {
      const said = some(3 + under(20));
      // Every seventh page says three of them more often than the index keeps places.
      const crowd = i % 7 === 6 ? some(3) : [];
      return { said, text: print(Array.from({ length: 300 }, () => crowd).flat()) + print(said), unshown: i % 4 === 1 ? print(some(12)) : "" };
    });
    const asked = Array.from({ length: 24 }, (_, i) => {
      const { said } = pages[under(pages.length)]!;
      const at = under(said.length);
      const [a = "x", b = "knee", c = "will"] = said.slice(at, at + 3).map((way) => way[1 + under(2)]!);
      return [`${a} ${b}`, `"${a} ${b}"`, `"${a} ${b} ${c}"`, `${a.slice(0, 4)}*`, `"${a} ${b.slice(0, 3)}*"`, `${a} zebra OR ${b}`, `${a} -${b}`, `${a} -"${b} ${c}"`][i % 8]!;
    });

    const matter = crypto.randomUUID();
    await pg.query("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Any page', 'open', $4)", [matter, SEED.firmId, SEED.clients.bellhaven, dana]);
    const id = await record(matter, "Any page.pdf", pages.map(({ text, unshown }, i) => page(i + 1, text, unshown ? { unshown } : {})));
    /** The pages whose text has it, told from the places alone. */
    const says = async (words: string, how: string): Promise<number[]> => {
      const { rows } = await pg.query<{ things: { needle: number; either: number; leave_out: boolean }[]; page: number; on: number[]; beside: number[] }>(
        `select (select coalesce(jsonb_agg(a), '[]') from private.asked($1, $2) a) as things, n::int as page,
                array(select needle from private.found_places(text, $1, $2, true)) as on, array(select needle from private.found_places(unshown, $1, $2, true)) as beside
         from unnest($3::text[], $4::text[]) with ordinality as p (text, unshown, n) order by n`,
        [words, how, pages.map((p) => p.text), pages.map((p) => p.unshown)],
      );
      return rows
        .filter(({ things, on, beside }) => {
          const wanted = things.filter((t) => !t.leave_out);
          const has = (places: number[], not: number[]) =>
            wanted.length > 0 &&
            wanted.every((t) => wanted.some((way) => way.either === t.either && places.includes(way.needle))) &&
            !things.some((t) => t.leave_out && not.includes(t.needle));
          return has(on, on) || has(beside, [...on, ...beside]);
        })
        .map((r) => r.page);
    };
    let full = 0;
    for (const words of asked) {
      const typed = await says(words, "typed");
      const expected = typed.length ? typed : await says(words, "starts");
      full += expected.length;
      expect([words, (await findInRecord(db, danaM, id, words, 1))!.pages, (await searchRecords(db, danaM, words, { matterId: matter })).pages]).toEqual([words, expected, expected.length]);
    }
    expect(full).toBeGreaterThan(40);
  }, 60_000);
});
