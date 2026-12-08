import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M4 Docs: a document's page setup (paper size, orientation, margins in inches, pageless), kept on
 * the document and saved by whoever may edit it. Hale & Ortiz LLP is synthetic; every name is
 * invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000e1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000e2"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000ef"; // owner of another firm

const DEFAULT = {
  size: "letter",
  orientation: "portrait",
  margins: { top: 1, right: 1, bottom: 1, left: 1 },
  pageless: false,
};
const LEGAL_LANDSCAPE = {
  size: "legal",
  orientation: "landscape",
  margins: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 },
  pageless: false,
};

let db: TestPg;
let firm: string;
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

const seedDoc = async (title: string) =>
  (
    await one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, title, owner_id, created_by) values ($1, $2, $3, $4, $4) returning id",
      [firm, acme, title, RACHEL],
    )
  ).id;

const setup = (tx: TestTx, doc: string, value: unknown) =>
  one<{ s: unknown }>(
    "select public.document_page_setup($1, $2::jsonb) as s",
    [doc, JSON.stringify(value)],
    tx,
  ).then((r) => r.s);

const storedSetup = async (doc: string) =>
  (
    await one<{ page_setup: unknown }>("select page_setup from public.documents where id = $1", [
      doc,
    ])
  ).page_setup;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  firm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
      [RACHEL],
    )
  ).id;
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')",
    [firm, PRIYA],
  );
  await db.query(
    "insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1)",
    [OUTSIDER],
  );
  acme = (
    await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id",
      [firm, RACHEL],
    )
  ).id;
}, 60_000);

describe("page setup", () => {
  it("a new document is Letter, portrait, with 1-inch margins, on pages", async () => {
    const d = await seedDoc("Default page");
    expect(await storedSetup(d)).toEqual(DEFAULT);
    await asUser(db, RACHEL, async (tx) => {
      const created = await one<{ id: string }>(
        "select public.document_create($1, $2, null, 'Made here', null) as id",
        [firm, acme],
        tx,
      );
      const row = await one<{ page_setup: unknown }>(
        "select page_setup from public.documents where id = $1",
        [created.id],
        tx,
      );
      expect(row.page_setup).toEqual(DEFAULT);
    });
  });

  it("any member of the firm saves it, and it says who changed the document and when", async () => {
    const d = await seedDoc("Legal pages");
    await db.query(
      "update public.documents set updated_at = now() - interval '1 day' where id = $1",
      [d],
    );
    await asUser(db, PRIYA, async (tx) => {
      expect(await setup(tx, d, LEGAL_LANDSCAPE)).toEqual(LEGAL_LANDSCAPE);
      const row = await one<{
        page_setup: unknown;
        updated_by: string;
        fresh: boolean;
        revision: number;
      }>(
        "select page_setup, updated_by, updated_at > now() - interval '1 minute' as fresh, revision from public.documents where id = $1",
        [d],
        tx,
      );
      expect(row.page_setup).toEqual(LEGAL_LANDSCAPE);
      expect(row.updated_by).toBe(PRIYA);
      expect(row.fresh).toBe(true);
      // Not a save of the text: a save that read the text before this still lands.
      expect(row.revision).toBe(0);
      // Pageless keeps the size and margins it had, for when the pages come back.
      const pageless = { ...LEGAL_LANDSCAPE, pageless: true };
      expect(await setup(tx, d, pageless)).toEqual(pageless);
    });
  });

  it("refuses a size, orientation or margin that isn't sane, and margins that leave under an inch of text", async () => {
    const d = await seedDoc("Checked page");
    const bad: [string, unknown][] = [
      ["an unknown size", { ...DEFAULT, size: "tabloid" }],
      ["an unknown orientation", { ...DEFAULT, orientation: "sideways" }],
      ["a margin under a quarter inch", { ...DEFAULT, margins: { ...DEFAULT.margins, top: 0.2 } }],
      ["a margin over four inches", { ...DEFAULT, margins: { ...DEFAULT.margins, bottom: 4.5 } }],
      ["a negative margin", { ...DEFAULT, margins: { ...DEFAULT.margins, left: -1 } }],
      ["a margin as text", { ...DEFAULT, margins: { ...DEFAULT.margins, right: "1" } }],
      ["a missing margin", { ...DEFAULT, margins: { top: 1, right: 1, bottom: 1 } }],
      ["an extra margin", { ...DEFAULT, margins: { ...DEFAULT.margins, gutter: 1 } }],
      ["pageless as text", { ...DEFAULT, pageless: "yes" }],
      ["a missing field", { size: "letter", orientation: "portrait", margins: DEFAULT.margins }],
      ["an extra field", { ...DEFAULT, color: "#fff" }],
      ["not an object", [1, 2]],
      // Letter is 8.5 inches wide: 3.9 + 3.9 leaves 0.7 of text.
      [
        "less than an inch of text across",
        { ...DEFAULT, margins: { top: 1, right: 3.9, bottom: 1, left: 3.9 } },
      ],
      // Letter on its side is 8.5 inches tall: 4 + 3.75 leaves 0.75 of text.
      [
        "less than an inch of text down",
        {
          ...DEFAULT,
          orientation: "landscape",
          margins: { top: 4, right: 1, bottom: 3.75, left: 1 },
        },
      ],
    ];
    for (const [what, value] of bad) {
      await asUser(db, RACHEL, async (tx) => {
        const refused = await rejects(setup(tx, d, value));
        expect(refused.code, what).toBe("23514");
      });
    }
    // Just an inch of text, and A4's own width, are fine.
    await asUser(db, RACHEL, async (tx) => {
      const inch = { ...DEFAULT, margins: { top: 1, right: 3.75, bottom: 1, left: 3.75 } };
      expect(await setup(tx, d, inch)).toEqual(inch);
      const a4 = {
        ...DEFAULT,
        size: "a4",
        margins: { top: 0.25, right: 0.25, bottom: 0.25, left: 0.25 },
      };
      expect(await setup(tx, d, a4)).toEqual(a4);
    });
    // The check holds for the server too, not only the function.
    const direct = await rejects(
      db.query("update public.documents set page_setup = $2::jsonb where id = $1", [
        d,
        JSON.stringify({ ...DEFAULT, size: "tabloid" }),
      ]),
    );
    expect(direct.code).toBe("23514");
    expect(await storedSetup(d)).toEqual(DEFAULT);
  });

  it("Make a copy keeps the page setup", async () => {
    const d = await seedDoc("Copied page");
    await asUser(db, RACHEL, async (tx) => {
      await setup(tx, d, LEGAL_LANDSCAPE);
      const copied = await one<{ id: string }>("select public.document_copy($1) as id", [d], tx);
      const row = await one<{ title: string; page_setup: unknown }>(
        "select title, page_setup from public.documents where id = $1",
        [copied.id],
        tx,
      );
      expect(row).toEqual({ title: "Copy of Copied page", page_setup: LEGAL_LANDSCAPE });
    });
  });

  it("another firm's member, and a document in the trash, get not_found", async () => {
    const d = await seedDoc("Their page");
    await asUser(db, OUTSIDER, async (tx) => {
      const refused = await rejects(setup(tx, d, LEGAL_LANDSCAPE));
      expect(refused.code).toBe("P0002");
    });
    expect(await storedSetup(d)).toEqual(DEFAULT);

    const removed = await seedDoc("Removed page");
    await db.query(
      "update public.documents set deleted_at = now(), deleted_by = $2 where id = $1",
      [removed, RACHEL],
    );
    await asUser(db, RACHEL, async (tx) => {
      const refused = await rejects(setup(tx, removed, LEGAL_LANDSCAPE));
      expect(refused.code).toBe("P0002");
    });
  });

  it("is a member's to call; an anonymous visitor may call it, as every public function, and is refused inside", async () => {
    const granted = await one<{ anon: boolean; authenticated: boolean }>(
      "select has_function_privilege('anon', 'public.document_page_setup(uuid, jsonb)', 'execute') as anon, has_function_privilege('authenticated', 'public.document_page_setup(uuid, jsonb)', 'execute') as authenticated",
    );
    expect(granted).toEqual({ anon: true, authenticated: true });
    const d = await seedDoc("Not theirs");
    const refused = await rejects(asAnon(db, (tx) => setup(tx, d, LEGAL_LANDSCAPE)));
    expect(refused.code).toBe("42501");
    expect(await storedSetup(d)).toEqual(DEFAULT);
  });
});
