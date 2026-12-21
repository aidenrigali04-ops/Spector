import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M4 Docs, Task 18: the firm's dictionary. Members read its words and add one; owners and admins
 * remove one; nobody writes the table directly; a word is one word, kept once per firm whatever its
 * case. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000004f1"; // owner
const ANA = "00000000-0000-4000-8000-0000000004f2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000004f3"; // attorney
const SAM = "00000000-0000-4000-8000-0000000004f4"; // paralegal
const OUTSIDER = "00000000-0000-4000-8000-0000000004ff"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestTx = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}

async function rejects(p: Promise<unknown>) {
  return p.then(
    () => {
      throw new Error("expected the statement to be refused");
    },
    (e: Error & { code?: string }) => e,
  );
}

const add = (tx: TestTx, ws: string, word: string | null) =>
  one<{ w: string }>("select public.firm_word_add($1, $2) as w", [ws, word], tx).then((r) => r.w);

const remove = (tx: TestTx, ws: string, word: string) =>
  one<{ r: boolean }>("select public.firm_word_remove($1, $2) as r", [ws, word], tx).then(
    (r) => r.r,
  );

/** The firm's words as the database holds them, outside any test's transaction. */
const wordsOf = async (ws: string, on: TestTx = db) =>
  (
    await on.query<{ word: string; added_by: string | null }>(
      "select word, added_by from public.firm_words where workspace_id = $1 order by lower(word)",
      [ws],
    )
  ).rows;

/** Within one signed-in transaction (asUser rolls back), carries on as someone else. */
const become = (tx: TestTx, user: string) =>
  tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

const setWords = async (ws: string, words: string[]) => {
  await db.query("delete from public.firm_words where workspace_id = $1", [ws]);
  for (const word of words)
    await db.query("insert into public.firm_words (workspace_id, word) values ($1, $2)", [
      ws,
      word,
    ]);
};

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, ANA, "ana.ruiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.cole@haleortiz.example");
  await createUser(db, OUTSIDER, "owner@otherfirm.example");
  firm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
      [RACHEL],
    )
  ).id;
  for (const [user, role] of [
    [ANA, "admin"],
    [PRIYA, "attorney"],
    [SAM, "paralegal"],
  ])
    await db.query(
      "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)",
      [firm, user, role],
    );
  otherFirm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id",
      [OUTSIDER],
    )
  ).id;
}, 120_000);

describe("the firm's dictionary", () => {
  it("takes a word from any member, once whatever its case, kept as first added", async () => {
    await setWords(firm, []);
    await asUser(db, SAM, async (tx) => {
      expect(await add(tx, firm, "Okafor")).toBe("Okafor");
      await become(tx, PRIYA);
      expect(await add(tx, firm, "  okafor ")).toBe("Okafor");
      expect(await add(tx, firm, "Brightwater")).toBe("Brightwater");
      expect(await wordsOf(firm, tx)).toEqual([
        { word: "Brightwater", added_by: PRIYA },
        { word: "Okafor", added_by: SAM },
      ]);
    });
  });

  it("is removed from by owners and admins only, whatever the case", async () => {
    await setWords(firm, ["Okafor", "Brightwater"]);
    await asUser(db, RACHEL, async (tx) => {
      expect(await remove(tx, firm, "OKAFOR")).toBe(true);
      expect(await remove(tx, firm, "Okafor")).toBe(false);
      await become(tx, ANA);
      expect(await remove(tx, firm, "brightwater")).toBe(true);
      expect(await wordsOf(firm, tx)).toEqual([]);
    });
    for (const user of [PRIYA, SAM, OUTSIDER]) {
      const refused = await asUser(db, user, (tx) => rejects(remove(tx, firm, "Okafor")));
      expect(refused.code, user).toBe("42501");
    }
    expect((await wordsOf(firm)).map((w) => w.word)).toEqual(["Brightwater", "Okafor"]);
  });

  it("takes nothing from outside the firm or signed out", async () => {
    await setWords(firm, []);
    const outside = await asUser(db, OUTSIDER, (tx) => rejects(add(tx, firm, "Okafor")));
    expect(outside.code).toBe("42501");
    for (const call of [
      (tx: TestTx) => add(tx, firm, "Okafor"),
      (tx: TestTx) => remove(tx, firm, "Okafor"),
    ]) {
      const anonymous = await asAnon(db, (tx) => rejects(call(tx)));
      expect(anonymous.code).toBe("42501");
    }
    expect(await wordsOf(firm)).toEqual([]);
  });

  it("refuses anything but one word of 1 to 64 characters", async () => {
    for (const word of [null, "", "   ", "two words", "tab\there", "x".repeat(65)]) {
      const refused = await asUser(db, PRIYA, (tx) => rejects(add(tx, firm, word)));
      expect(refused.code, String(word)).toBe("23514");
    }
    expect(await asUser(db, PRIYA, (tx) => add(tx, firm, "x".repeat(64)))).toBe("x".repeat(64));
    const direct = await rejects(
      db.query("insert into public.firm_words (workspace_id, word) values ($1, 'two words')", [
        firm,
      ]),
    );
    expect(direct.code).toBe("23514");
  });

  it("is read by the firm's members, and by nobody outside it", async () => {
    await setWords(firm, ["Okafor"]);
    await setWords(otherFirm, ["Lindqvist"]);
    for (const member of [RACHEL, ANA, PRIYA, SAM]) {
      const rows = await asUser(db, member, (tx) => tx.query("select word from public.firm_words"));
      expect(rows.rows, member).toEqual([{ word: "Okafor" }]);
    }
    const outside = await asUser(db, OUTSIDER, (tx) =>
      tx.query("select word from public.firm_words"),
    );
    expect(outside.rows).toEqual([{ word: "Lindqvist" }]);
    const anonymous = await asAnon(db, (tx) =>
      rejects(tx.query("select word from public.firm_words")),
    );
    expect(anonymous.code).toBe("42501");
    await setWords(otherFirm, []);
  });

  it("is written by nobody directly, not even the owner", async () => {
    await setWords(firm, ["Okafor"]);
    for (const statement of [
      "update public.firm_words set word = 'Changed'",
      "delete from public.firm_words",
    ]) {
      const direct = await asUser(db, RACHEL, (tx) => rejects(tx.query(statement)));
      expect(direct.code, statement).toBe("42501");
    }
    const insert = await asUser(db, RACHEL, (tx) =>
      rejects(
        tx.query("insert into public.firm_words (workspace_id, word) values ($1, 'Lindqvist')", [
          firm,
        ]),
      ),
    );
    expect(insert.code).toBe("42501");
    expect((await wordsOf(firm)).map((w) => w.word)).toEqual(["Okafor"]);
  });

  it("goes with its firm, and keeps a word whose adder left", async () => {
    const gone = "00000000-0000-4000-8000-0000000004f9";
    await createUser(db, gone, "former@haleortiz.example");
    await db.query(
      "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')",
      [firm, gone],
    );
    await setWords(firm, []);
    await db.query(
      "insert into public.firm_words (workspace_id, word, added_by) values ($1, 'Okafor', $2)",
      [firm, gone],
    );
    await db.query("delete from public.workspace_members where user_id = $1", [gone]);
    await db.query("delete from auth.users where id = $1", [gone]);
    expect(await wordsOf(firm)).toEqual([{ word: "Okafor", added_by: null }]);
  });
});
