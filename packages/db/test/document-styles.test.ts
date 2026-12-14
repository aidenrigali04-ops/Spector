import { SPECTOR_STYLES, parseStyles, type DocStyles } from "@spector/core/docs";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M4 Docs, Task 15: the firm's default paragraph styles. Members read them; owners and admins save and
 * clear them, through the functions only; a new document starts with a copy, unless its template has
 * its own; a later change never touches a document that exists. Hale & Ortiz LLP is synthetic; every
 * name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000f1"; // owner
const ANA = "00000000-0000-4000-8000-0000000000f2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000f3"; // attorney
const SAM = "00000000-0000-4000-8000-0000000000f4"; // paralegal
const OUTSIDER = "00000000-0000-4000-8000-0000000000ff"; // owner of another firm

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;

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

/** Spector's styles with Heading 1 changed: what a firm might keep. */
const firmStyles = (size = 22): DocStyles => {
  const styles = parseStyles(SPECTOR_STYLES);
  styles.heading1 = { font: "Georgia", size, bold: true, italic: false, color: "#1155cc" };
  return styles;
};

const save = (tx: TestTx, ws: string, styles: unknown) =>
  one<{ s: unknown }>(
    "select public.document_style_defaults_save($1, $2::jsonb) as s",
    [ws, JSON.stringify(styles)],
    tx,
  ).then((r) => r.s);

const clear = (tx: TestTx, ws: string) =>
  one<{ c: boolean }>("select public.document_style_defaults_clear($1) as c", [ws], tx).then(
    (r) => r.c,
  );

const create = (tx: TestTx, template: string | null = null) =>
  one<{ id: string }>(
    "select public.document_create($1, $2, null, 'Engagement letter', $3) as id",
    [firm, acme, template],
    tx,
  ).then((r) => r.id);

const stylesOf = async (doc: string, on: TestTx = db) =>
  (
    await one<{ styles: unknown }>(
      "select content #> '{attrs,styles}' as styles from public.documents where id = $1",
      [doc],
      on,
    )
  ).styles;

const storedDefaults = async (ws: string, on: TestTx = db) =>
  (
    await on.query<{ styles: unknown; updated_by: string | null }>(
      "select styles, updated_by from public.document_style_defaults where workspace_id = $1",
      [ws],
    )
  ).rows[0];

/** Within one signed-in transaction (asUser rolls back), carries on as someone else. */
const become = (tx: TestTx, user: string) =>
  tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

/** The firm's defaults as the server sets them, outside any test's transaction. */
const setDefaults = async (ws: string, styles: DocStyles | null) => {
  await db.query("delete from public.document_style_defaults where workspace_id = $1", [ws]);
  if (styles)
    await db.query(
      "insert into public.document_style_defaults (workspace_id, styles) values ($1, $2::jsonb)",
      [ws, JSON.stringify(styles)],
    );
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
  acme = (
    await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id",
      [firm, RACHEL],
    )
  ).id;
}, 120_000);

describe("the firm's default styles", () => {
  it("are saved and cleared by owners and admins", async () => {
    await setDefaults(firm, null);
    await asUser(db, RACHEL, async (tx) => {
      expect(await save(tx, firm, firmStyles(22))).toEqual(firmStyles(22));
      expect(await storedDefaults(firm, tx)).toEqual({
        styles: firmStyles(22),
        updated_by: RACHEL,
      });
      await become(tx, ANA);
      expect(await save(tx, firm, firmStyles(24))).toEqual(firmStyles(24));
      expect(await storedDefaults(firm, tx)).toEqual({ styles: firmStyles(24), updated_by: ANA });
      expect(await clear(tx, firm)).toBe(true);
      expect(await storedDefaults(firm, tx)).toBeUndefined();
      await become(tx, RACHEL);
      expect(await clear(tx, firm)).toBe(false);
    });
  });

  it("are refused to everyone else in the firm, outside it and signed out", async () => {
    await setDefaults(firm, firmStyles(22));
    for (const user of [PRIYA, SAM, OUTSIDER]) {
      const refused = await asUser(db, user, (tx) => rejects(save(tx, firm, firmStyles(30))));
      expect(refused.code, user).toBe("42501");
      const notCleared = await asUser(db, user, (tx) => rejects(clear(tx, firm)));
      expect(notCleared.code, user).toBe("42501");
    }
    for (const call of [
      (tx: TestTx) => save(tx, firm, firmStyles(30)),
      (tx: TestTx) => clear(tx, firm),
    ]) {
      const anonymous = await asAnon(db, (tx) => rejects(call(tx)));
      expect(anonymous.code).toBe("42501");
    }
    expect((await storedDefaults(firm))?.styles).toEqual(firmStyles(22));
  });

  it("are read by the firm's members, and by nobody outside it", async () => {
    await setDefaults(firm, firmStyles());
    await setDefaults(otherFirm, firmStyles(40));
    for (const member of [RACHEL, ANA, PRIYA, SAM]) {
      const rows = await asUser(db, member, (tx) =>
        tx.query("select workspace_id from public.document_style_defaults"),
      );
      expect(rows.rows, member).toEqual([{ workspace_id: firm }]);
    }
    const outside = await asUser(db, OUTSIDER, (tx) =>
      tx.query("select workspace_id from public.document_style_defaults"),
    );
    expect(outside.rows).toEqual([{ workspace_id: otherFirm }]);
    const anonymous = await asAnon(db, (tx) =>
      rejects(tx.query("select workspace_id from public.document_style_defaults")),
    );
    expect(anonymous.code).toBe("42501");
    await setDefaults(otherFirm, null);
  });

  it("are written by nobody directly, not even the owner", async () => {
    await setDefaults(firm, firmStyles(22));
    for (const statement of [
      "update public.document_style_defaults set styles = styles",
      "delete from public.document_style_defaults",
    ]) {
      const direct = await asUser(db, RACHEL, (tx) => rejects(tx.query(statement)));
      expect(direct.code, statement).toBe("42501");
    }
    const insert = await asUser(db, OUTSIDER, (tx) =>
      rejects(
        tx.query(
          "insert into public.document_style_defaults (workspace_id, styles) values ($1, $2::jsonb)",
          [otherFirm, JSON.stringify(firmStyles())],
        ),
      ),
    );
    expect(insert.code).toBe("42501");
    expect((await storedDefaults(firm))?.styles).toEqual(firmStyles(22));
    expect(await storedDefaults(otherFirm)).toBeUndefined();
  });

  it("are refused unless they're the six styles in the editor's shape", async () => {
    const styles = (change: (s: Record<string, Record<string, unknown>>) => void) => {
      const s = JSON.parse(JSON.stringify(SPECTOR_STYLES)) as Record<
        string,
        Record<string, unknown>
      >;
      change(s);
      return s;
    };
    const bad = [
      null,
      "styles",
      [],
      {},
      styles((s) => delete s.title),
      styles((s) => (s.heading4 = s.heading3!)),
      styles((s) => (s.normal = "plain" as never)),
      styles((s) => delete s.normal!.color),
      styles((s) => (s.normal!.underline = true)),
      styles((s) => (s.normal!.size = 5)),
      styles((s) => (s.normal!.size = 97)),
      styles((s) => (s.normal!.size = "12")),
      styles((s) => (s.normal!.bold = "true")),
      styles((s) => (s.normal!.italic = null)),
      styles((s) => (s.normal!.font = "Comic Sans MS")),
      styles((s) => (s.normal!.font = 4)),
      styles((s) => (s.normal!.color = "#CC0000")),
      styles((s) => (s.normal!.color = "red")),
      // Over 4 KB.
      styles((s) => (s.normal!.font = "Arial".padEnd(5000, " "))),
    ];
    for (const value of bad) {
      const refused = await asUser(db, RACHEL, (tx) => rejects(save(tx, firm, value)));
      expect(refused.code, JSON.stringify(value)?.slice(0, 80)).toBe("23514");
    }
    // Every font and colour the editor offers fits, at the smallest and largest sizes.
    const fits = styles((s) => {
      s.normal = { font: "var(--font-sans)", size: 6, bold: false, italic: true, color: "#000000" };
      s.title = { font: "Times New Roman", size: 96, bold: true, italic: false, color: "#ffffff" };
      s.subtitle = { font: "Courier New", size: 10.5, bold: false, italic: false, color: null };
    });
    expect(await asUser(db, RACHEL, (tx) => save(tx, firm, fits))).toEqual(fits);
    expect(parseStyles(fits)).toEqual(fits);
  });
});

describe("a new document's styles", () => {
  it("are a copy of the firm's defaults, and none stored (Spector's) when it has none", async () => {
    await setDefaults(firm, null);
    await asUser(db, RACHEL, async (tx) => {
      await become(tx, PRIYA);
      expect(await stylesOf(await create(tx), tx)).toBeNull();

      await become(tx, RACHEL);
      await save(tx, firm, firmStyles(22));
      await become(tx, PRIYA);
      const styled = await create(tx);
      // The rest of a new document is as it was.
      const content = await one<{ content: unknown }>(
        "select content from public.documents where id = $1",
        [styled],
        tx,
      );
      expect(content.content).toEqual({
        type: "doc",
        attrs: { styles: firmStyles(22) },
        content: [{ type: "paragraph" }],
      });

      // A later change, or clearing them, leaves the documents that exist as they are.
      await become(tx, ANA);
      await save(tx, firm, firmStyles(30));
      expect(await stylesOf(styled, tx)).toEqual(firmStyles(22));
      await become(tx, SAM);
      const later = await create(tx);
      expect(await stylesOf(later, tx)).toEqual(firmStyles(30));
      await become(tx, ANA);
      await clear(tx, firm);
      expect(await stylesOf(later, tx)).toEqual(firmStyles(30));
      expect(await stylesOf(styled, tx)).toEqual(firmStyles(22));
      await become(tx, SAM);
      expect(await stylesOf(await create(tx), tx)).toBeNull();
    });
  });

  it("are a template's own when it has them, and the firm's when it doesn't", async () => {
    await setDefaults(firm, firmStyles(22));
    const own = { ...firmStyles(18), normal: { ...SPECTOR_STYLES.normal, font: "Arial" } };
    const template = async (name: string, attrs: Record<string, unknown>) =>
      (
        await one<{ id: string }>(
          `insert into public.document_templates (workspace_id, name, source, content)
           values ($1, $2, 'firm', $3::jsonb) returning id`,
          [firm, name, JSON.stringify({ type: "doc", attrs, content: [{ type: "paragraph" }] })],
        )
      ).id;
    const withStyles = await template("Styled letter", { headingNumbering: "legal", styles: own });
    const withAttrs = await template("Numbered letter", { headingNumbering: "legal" });
    // A Spector starter, found by name: on a real Postgres every table is emptied before the file runs, the
    // migration's starters too, so a stand-in with the same name takes its place.
    await db.query(
      `insert into public.document_templates (name, source, content, body_text)
       select 'Mutual NDA', 'spector', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, 'Mutual NDA'
       where not exists (select 1 from public.document_templates where source = 'spector' and name = 'Mutual NDA')`,
    );
    const spectorStarter = (
      await one<{ id: string }>(
        "select id from public.document_templates where source = 'spector' and name = 'Mutual NDA'",
      )
    ).id;

    await asUser(db, PRIYA, async (tx) => {
      expect(await stylesOf(await create(tx, withStyles), tx)).toEqual(own);
      const numbered = await one<{ attrs: unknown }>(
        "select content -> 'attrs' as attrs from public.documents where id = $1",
        [await create(tx, withAttrs)],
        tx,
      );
      expect(numbered.attrs).toEqual({ headingNumbering: "legal", styles: firmStyles(22) });
      // A Spector starter has no styles of its own.
      const starter = await create(tx, spectorStarter);
      expect(await stylesOf(starter, tx)).toEqual(firmStyles(22));
    });
  });

  it("never come from another firm's defaults", async () => {
    await setDefaults(firm, null);
    await setDefaults(otherFirm, firmStyles(40));
    await asUser(db, PRIYA, async (tx) => {
      expect(await stylesOf(await create(tx), tx)).toBeNull();
    });
    await setDefaults(otherFirm, null);
  });
});
