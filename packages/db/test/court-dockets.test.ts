import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { docketNameWords, docketNumberKey, PostgresCourtDockets, serverQueryable, typedDocketNumber } from "../src";
import { copyLine, parseCsv } from "../scripts/case-index-lib";
import { COURT_FILE_COLUMNS, courtRow, DOCKET_FILE_COLUMNS, DOCKET_INDEXES, DOCKET_TABLE_COLUMNS, docketRow } from "../scripts/dockets-lib";
import { asAnon, asUser, createTestDb, createUser, type TestPg, testSpectorDb } from "./harness";

/** The federal courts' case list (migration 20270102000100): public court records, the server's alone. */

const TABLES = ["docket_courts", "court_dockets", "court_docket_releases"] as const;
const USER = "0000ee15-0000-4000-8000-000000000001";
const INSERTS: Record<(typeof TABLES)[number], string> = {
  docket_courts: "insert into public.docket_courts (id, name) values ('zzd', 'x')",
  court_dockets: "insert into public.court_dockets (id, court) values (999, 'zzd')",
  court_docket_releases: "insert into public.court_docket_releases (snapshot, dockets) values ('2026-01-01', 0)",
};
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? "error",
  );

// Rows as the bulk file writes them: every value quoted, a NULL bare. Constructed: no real case.
const q = (v: string | null) => (v === null ? "" : `"${v.replace(/"/g, '\\"')}"`);
const fileLine = (v: Record<string, string | null>) => DOCKET_FILE_COLUMNS.map((c) => q(v[c] ?? (c.startsWith("date_") || c === "pacer_case_id" ? null : ""))).join(",");
const DOCKETS: Record<string, string | null>[] = [
  { id: "101", court_id: "xxd", docket_number: "9:23-cv-01698", case_name: "Alder v. Birchwood Supply Co.", date_filed: "2023-09-15", date_terminated: "2024-02-01", assigned_to_str: "Pat Example", nature_of_suit: "Contract", pacer_case_id: "485095", filepath_ia_json: "https://archive.org/download/gov.uscourts.xxd.485095/gov.uscourts.xxd.485095.docket.json" },
  { id: "102", court_id: "xxd", docket_number: "9:23-cr-01698-PE", case_name: "United States v. Cedar", date_filed: "2023-10-01" },
  { id: "103", court_id: "xxb", docket_number: "23-01698", case_name: "Dogwood Holdings, Inc.", date_filed: "2023-03-03", date_terminated: "1984-05-21", pacer_case_id: "77" },
  { id: "104", court_id: "cax", docket_number: "22-1234", case_name: "Alder v. Birchwood Supply Co.", date_filed: "2022-05-05" },
  { id: "105", court_id: "xxd", docket_number: "1:19-cv-00007", case_name: "", case_name_full: "Alder, on behalf of a class, v. Elm Street Birchwood Partners LLC", date_filed: "2019-01-07" },
  { id: "108", court_id: "xxd", docket_number: "4:23-cv-01698", case_name: "U.S. Bank, N.A. v. Hazel-Ivy.com, Inc.", date_filed: "2023-12-01" },
  { id: "109", court_id: "xxd", docket_number: "9:23-cv-01698", case_name: "ALDER v. BIRCHWOOD SUPPLY CO." },
  { id: "106", court_id: "statect", docket_number: "Gen. 47,364", case_name: "Fir v. Gum" },
  { id: "107", court_id: "xxd", docket_number: "", case_name: "" },
];
const FILE = [DOCKET_FILE_COLUMNS.join(","), ...DOCKETS.map(fileLine)].join("\n") + "\n";
const COURTS = [
  ["xxd", "District Court, X.D. Example", "X.D. Ex.", "FD"],
  ["xxb", "Bankruptcy Court, X.D. Example", "Bankr. X.D. Ex.", "FB"],
  ["cax", "Court of Appeals for the Example Circuit", "Ex. Cir.", "F"],
  ["statect", "Example State Court", "Ex. Ct.", "SA"],
];

async function rowsOf(file: string): Promise<(string | null)[][]> {
  const federal = new Set(COURTS.flatMap((c) => (courtRow(c) ? [c[0]!] : [])));
  const out: (string | null)[][] = [];
  await parseCsv(
    (async function* () {
      yield file;
    })(),
    (header) => DOCKET_FILE_COLUMNS.map((c) => header.indexOf(c)),
    (v) => {
      const row = docketRow(v, federal);
      if (row) out.push(row);
    },
  );
  return out;
}

describe("a docket number as the list keys it", () => {
  it("reads the year and the sequence however the number is written", () => {
    for (const written of ["9:23-cv-01698", "23-cv-1698", "23cv1698", "1:23-CV-01698-ABC", " 9:23-cv-01698 "]) expect(docketNumberKey(written), written).toEqual({ key: "23-1698", type: "cv" });
    expect(docketNumberKey("23-01698")).toEqual({ key: "23-1698", type: "" });
    expect(docketNumberKey("2:19-bk-12345-ABC")).toEqual({ key: "19-12345", type: "bk" });
    expect(docketNumberKey("2023-1234")).toEqual({ key: "23-1234", type: "" });
    expect(docketNumberKey("3:20-cr-00045-2")).toEqual({ key: "20-45", type: "cr" });
  });

  it("keys a number not written that way by its own letters", () => {
    expect(docketNumberKey("Gen. 47,364")).toEqual({ key: "gen.47,364", type: "" });
    expect(docketNumberKey("")).toEqual({ key: "", type: "" });
  });

  it("reads a number as a person types it", () => {
    expect(docketNumberKey(typedDocketNumber("No. 22-451"))).toEqual({ key: "22-451", type: "" });
    expect(docketNumberKey(typedDocketNumber("Case No. 1:2023cv01698"))).toEqual({ key: "23-1698", type: "cv" });
    expect(docketNumberKey(typedDocketNumber("2:2019-cv-00123"))).toEqual({ key: "19-123", type: "cv" });
    expect(typedDocketNumber("2023-1234")).toBe("2023-1234");
  });

  it("leaves out the words of a name that say nothing", () => {
    expect(docketNameWords("Alder v. Birchwood Supply Co.")).toEqual(["alder", "birchwood", "supply"]);
    expect(docketNameWords("3M Co. v. Cedar Holdings, Inc.")).toEqual(["3m", "cedar", "holdings"]);
    expect(docketNameWords("Alder Co.")).toEqual(["alder", "co"]);
    expect(docketNameWords("In re The A")).toEqual(["in", "re", "the", "a"]);
    expect(docketNameWords(" . ")).toEqual([]);
  });
});

describe("the bulk file as rows", () => {
  it("keeps a federal court and drops a state one", () => {
    expect(COURTS.map((c) => courtRow(c)?.[0] ?? null)).toEqual(["xxd", "xxb", "cax", null]);
    expect(COURT_FILE_COLUMNS).toEqual(["id", "full_name", "citation_string", "jurisdiction"]);
  });

  it("keeps the federal dockets, keys each number, and drops a state case and an empty row", async () => {
    const rows = await rowsOf(FILE);
    expect(rows.map((r) => r[0])).toEqual(["101", "102", "103", "104", "105", "108", "109"]);
    expect(rows[0]).toEqual(["101", "xxd", "9:23-cv-01698", "23-1698", "Alder v. Birchwood Supply Co.", "2023-09-15", "2024-02-01", null, "Pat Example", "", "Contract", "", "", "485095", "https://archive.org/download/gov.uscourts.xxd.485095/gov.uscourts.xxd.485095.docket.json"]);
    expect(rows[4]![4]).toBe("Alder, on behalf of a class, v. Elm Street Birchwood Partners LLC");
    expect(rows.every((r) => r.length === DOCKET_TABLE_COLUMNS.length)).toBe(true);
  });

  it("drops a date that is not one and a PACER number that is not digits", () => {
    const row = docketRow(["9", "xxd", "1:20-cv-1", "A v. B", "", "0001-01-01", "nope", null, "", "", "", "", "", "x1", ""], new Set(["xxd"]));
    expect(row?.slice(5, 8)).toEqual([null, null, null]);
    expect(row?.[13]).toBeNull();
  });

  it("builds the indexes the migration writes", () => {
    const migration = readFileSync(join(__dirname, "..", "..", "..", "supabase", "migrations", "20270102000100_court_dockets.sql"), "utf8");
    for (const index of DOCKET_INDEXES) expect(migration).toContain(`${index};`);
  });
});

describe("the case list in the database", () => {
  let pg: TestPg;
  let dockets: PostgresCourtDockets;

  beforeAll(async () => {
    pg = await createTestDb();
    await createUser(pg, USER, "court-dockets@example.com");
    dockets = new PostgresCourtDockets(serverQueryable(testSpectorDb(pg)));
  });

  it("answers nothing until the list is loaded", async () => {
    expect(await dockets.search({ name: "Alder" })).toBeNull();
    expect(await dockets.docket(101)).toBeNull();
  });

  it("finds a case by its number, its name, its court and its year once loaded", async () => {
    for (const c of COURTS) {
      const row = courtRow(c);
      if (row) await pg.query("insert into public.docket_courts (id, name, citation, jurisdiction) values ($1, $2, $3, $4)", row);
    }
    for (const row of await rowsOf(FILE)) {
      await pg.query(`insert into public.court_dockets (${DOCKET_TABLE_COLUMNS.join(", ")}) values (${DOCKET_TABLE_COLUMNS.map((_, i) => `$${i + 1}`).join(", ")})`, row);
      expect(copyLine(row).split("\t")).toHaveLength(DOCKET_TABLE_COLUMNS.length);
    }
    await pg.query("insert into public.court_docket_releases (snapshot, dockets) values ('2026-12-31', 5)");

    // The civil case first when "cv" is written; every case of that year and sequence when it is not.
    const byNumber = await dockets.search({ number: "23-cv-1698" });
    expect(byNumber?.release).toEqual({ snapshot: "2026-12-31" });
    expect(byNumber?.dockets.map((d) => d.id)).toEqual([101, 108, 103, 102]);
    // The office as typed decides between two divisions' cases of one number.
    expect((await dockets.search({ number: "4:23-cv-01698" }))?.dockets.map((d) => d.id)).toEqual([108, 101, 103, 102]);
    expect((await dockets.search({ number: "No. 4:2023cv01698" }))?.dockets[0]?.id).toBe(108);
    // A name's dots and hyphens split it into words, as a person types them.
    expect((await dockets.search({ name: "U.S. Bank v. Hazel" }))?.dockets.map((d) => d.id)).toEqual([108]);
    expect((await dockets.search({ name: "us bank" }))?.dockets).toEqual([]);
    expect((await dockets.search({ name: "ivy.com" }))).toMatchObject({ more: false, dockets: [{ id: 108 }] });
    expect((await dockets.search({ number: "9:23-cr-01698" }))?.dockets[0]?.id).toBe(102);
    expect((await dockets.search({ number: "23-1698", court: "XXB" }))?.dockets.map((d) => d.id)).toEqual([103]);
    expect((await dockets.search({ number: "99-99999" }))?.dockets).toEqual([]);

    // 109 is a second copy of 101 with no PACER number: it is never shown beside it.
    // The name as typed is the shortest match; the longer caption holding the same words follows.
    const byName = await dockets.search({ name: "Alder v. Birchwood" });
    expect(byName?.dockets.map((d) => d.id)).toEqual([101, 104, 105]);
    expect((await dockets.search({ name: "Alder v. Birchwood", court: "cax" }))?.dockets.map((d) => d.id)).toEqual([104]);
    expect((await dockets.search({ name: "Alder Birchwood", year: 2019 }))?.dockets.map((d) => d.id)).toEqual([105]);
    expect((await dockets.search({ name: "Alder Zebra" }))?.dockets).toEqual([]);
    expect(await dockets.search({ name: " " })).toBeNull();

    expect(byName?.dockets[0]).toEqual({
      id: 101,
      court: "xxd",
      courtName: "District Court, X.D. Example",
      courtCitation: "X.D. Ex.",
      docketNumber: "9:23-cv-01698",
      caseName: "Alder v. Birchwood Supply Co.",
      dateFiled: "2023-09-15",
      dateTerminated: "2024-02-01",
      dateLastFiling: null,
      judge: "Pat Example",
      referredTo: "",
      natureOfSuit: "Contract",
      cause: "",
      juryDemand: "",
      filingsUrl: "https://www.courtlistener.com/docket/101/alder-v-birchwood-supply-co/",
      pacerUrl: "https://ecf.xxd.uscourts.gov/cgi-bin/DktRpt.pl?485095",
      archiveUrl: "https://archive.org/download/gov.uscourts.xxd.485095/gov.uscourts.xxd.485095.docket.json",
    });
    // An appeal has no PACER docket report link; a case with no PACER number has none either.
    expect(byName?.dockets[1]?.pacerUrl).toBeNull();
    expect((await dockets.docket(102))?.dockets[0]).toMatchObject({ caseName: "United States v. Cedar", pacerUrl: null, archiveUrl: null });
    expect((await dockets.docket(555))?.dockets).toEqual([]);
    // A closing date before the filing date is the source's mistake.
    expect((await dockets.docket(103))?.dockets[0]?.dateTerminated).toBeNull();
    // The courts the list knows, for a court a message names.
    const courts = await dockets.courts();
    expect(courts?.map((c) => c.id)).toContain("xxd");
    expect(courts?.find((c) => c.id === "xxd")).toMatchObject({ jurisdiction: "FD" });
    expect(await dockets.courts()).toBe(courts);
  });

  it("is the server's alone", async () => {
    for (const t of TABLES) {
      expect(await asUser(pg, USER, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asUser(pg, USER, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
    }
  });
});
