import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileRecord, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Review tables on the server (phase 5, slice 1): make a table on a matter, add questions and records, answer
 * four cells, and read them back as a reload would. Against a local Postgres with the real migrations and the
 * seeded firm (Marrow & Lisle): Dana and Sam are lawyers on the walled Ridgeway acquisition; Priya, a paralegal,
 * is outside the wall.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const actions = await import("@/app/(paper)/(app)/review-tables/actions");
const { getReviewTableOn, listReviewTablesOn, mattersForTablesOn } = await import("./queries");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ridgeway = SEED.matters.ridgewayAcquisition;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const files: string[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-review-tables-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, firmId))!,
    sam: (await memberOf(db, sam, firmId))!,
    priya: (await memberOf(db, priya, firmId))!,
  };
  for (const [name, c] of [
    ["Purchase agreement.pdf", "a"],
    ["Disclosure schedule.pdf", "b"],
  ] as const) {
    const r = await fileRecord(db, { userId: dana, firmId }, ridgeway, { name, sha256: c.repeat(64), bytes: 1000 });
    if (r.outcome !== "filed") throw new Error(r.outcome);
    files.push(r.id);
  }
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

const read = (id: string) => asViewer((q, v) => getReviewTableOn(q, v.firm.id, id));

describe("a review table filled in by hand", () => {
  let tableId: string;
  let questions: string[];

  it("is made on a matter, with questions and the matter's records as rows", async () => {
    as("dana");
    const made = await actions.createReviewTable({ matterId: ridgeway, name: "Diligence review" });
    if (!made.ok) throw new Error(made.message);
    tableId = made.id;

    const asked = [
      await actions.addReviewQuestion(tableId, { question: "Who are the parties?", answerType: "text", choices: null }),
      await actions.addReviewQuestion(tableId, { question: "Change of control?", answerType: "yes_no", choices: null }),
      await actions.addReviewQuestion(tableId, { question: "Governing law", answerType: "choice", choices: ["Delaware", "New York"] }),
    ];
    questions = asked.map((a) => (a.ok ? a.id : ""));
    expect(asked.every((a) => a.ok)).toBe(true);

    const addable = await actions.listAddableRecords(tableId);
    expect(addable.ok && addable.records.map((r) => r.name).sort()).toEqual(["Disclosure schedule.pdf", "Purchase agreement.pdf"]);
    expect(await actions.addReviewDocuments(tableId, [files[0]!, files[1]!, files[0]!])).toEqual({ ok: true, added: 2 });
    const again = await actions.listAddableRecords(tableId);
    expect(again.ok && again.records).toEqual([]);
  });

  it("keeps four answers by hand, and they read back with who answered", async () => {
    as("dana");
    const t = (await read(tableId))!;
    const [rowA, rowB] = t.documents.map((d) => d.id);
    const saves = [
      await actions.saveReviewCell(rowA!, questions[0]!, "Ridgeway Holdings LLC and Bluefin Corp"),
      await actions.saveReviewCell(rowA!, questions[1]!, "Yes"),
      await actions.saveReviewCell(rowB!, questions[1]!, "no"),
      await actions.saveReviewCell(rowB!, questions[2]!, "Delaware"),
    ];
    expect(saves.map((s) => s.ok && s.cell?.answer)).toEqual(["Ridgeway Holdings LLC and Bluefin Corp", "yes", "no", "Delaware"]);
    expect(saves.every((s) => s.ok && s.cell?.answeredByName === "Dana Okafor")).toBe(true);

    as("sam");
    const reloaded = (await read(tableId))!;
    expect(reloaded.name).toBe("Diligence review");
    expect(reloaded.questions.map((q) => q.question)).toEqual(["Who are the parties?", "Change of control?", "Governing law"]);
    expect(reloaded.documents.map((d) => d.name)).toEqual(["Purchase agreement.pdf", "Disclosure schedule.pdf"]);
    expect(reloaded.cells).toHaveLength(4);
    const list = await asViewer((q, v) => listReviewTablesOn(q, v.firm.id));
    expect(list.find((x) => x.id === tableId)).toMatchObject({ documents: 2, questions: 3, answered: 4, createdByName: "Dana Okafor" });
  });

  it("refuses an answer that doesn't fit, and clears a cell with an empty one", async () => {
    as("sam");
    const t = (await read(tableId))!;
    const rowA = t.documents[0]!.id;
    const bad = await actions.saveReviewCell(rowA, questions[2]!, "Texas");
    expect(bad).toEqual({ ok: false, message: "the answer is one of the question's choices" });
    expect(await actions.saveReviewCell(rowA, questions[1]!, "  ")).toEqual({ ok: true, cell: null });
    expect((await read(tableId))!.cells).toHaveLength(3);
  });

  it("doesn't exist for Priya, outside the wall", async () => {
    as("priya");
    expect(await read(tableId)).toBeNull();
    const list = await asViewer((q, v) => listReviewTablesOn(q, v.firm.id));
    expect(list.find((x) => x.id === tableId)).toBeUndefined();
    const matters = await asViewer((q, v) => mattersForTablesOn(q, v.firm.id));
    expect(matters.map((m) => m.id)).not.toContain(ridgeway);
    expect(await actions.createReviewTable({ matterId: ridgeway, name: "Peek" })).toMatchObject({ ok: false });
    expect(await actions.addReviewQuestion(tableId, { question: "Q", answerType: "text", choices: null })).toMatchObject({ ok: false });
    expect(await actions.listAddableRecords(tableId)).toEqual({ ok: true, records: [] });
    const rowA = (await (as("dana"), read(tableId)))!.documents[0]!.id;
    as("priya");
    expect(await actions.saveReviewCell(rowA, questions[0]!, "x")).toMatchObject({ ok: false });
    expect(await actions.renameReviewTable(tableId, "Mine")).toMatchObject({ ok: false });
  });
});
