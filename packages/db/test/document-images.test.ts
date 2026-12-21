import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asAnon, asUser, createTestDb, createUser, seedTestFirm, type TestPg, type TestTx } from "./harness";

/**
 * Images in documents (M4 Slice 3, Task 19), on the seeded firm (Marrow & Lisle). The Ridgeway acquisition is
 * walled and Priya is walled off it, so its document's images are hers neither to see nor to add to. Dana, on
 * its team, does all of it. Another firm's owner sees none of it and can't copy an image across.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const OUTSIDER = "00000000-0000-4000-8000-0000000007a1";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const HASH = "a".repeat(64);

let pg: TestPg;
let secret: string; // a document on the walled matter
let open: string; // a document on Bellhaven's open matter
let other: string; // another document on the open matter
let theirs: string; // a document of the other firm
let secretImage: string; // a ready image in `secret`
let openImage: string; // a ready image in `open`
let pending: string; // an image in `open` Sam started and never finished

async function one<T>(sql: string, params: unknown[], on: TestTx = pg): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

/** The SQLSTATE a statement fails with, or "ok". */
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "no code",
  );

const add = (tx: TestTx, doc: string, type = "image/png", bytes = 1024, w = 640, h = 480) =>
  one<{ id: string; storage_path: string }>(
    "select * from public.document_image_add($1, $2, $3, $4, $5, $6)",
    [doc, type, bytes, HASH, w, h],
    tx,
  );

/** A ready image in `doc`, made as the server would make it. */
const stored = (doc: string, by: string) =>
  one<{ id: string }>(
    `insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height, uploaded_by, ready_at)
     values ($1, $2, 'image/png', 2048, $3, 800, 600, $4, now()) returning id`,
    [firm, doc, HASH, by],
  ).then((r) => r.id);

const visible = (tx: TestTx, ids: string[]) =>
  tx
    .query<{ id: string }>("select id from public.document_images where id = any($1::uuid[])", [ids])
    .then((r) => r.rows.map((x) => x.id).sort());

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert = (ws: string, client: string, matter: string | null, title: string, owner: string) =>
    one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id",
      [ws, client, matter, title, owner],
    ).then((r) => r.id);
  secret = await insert(firm, SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition, "Ridgeway SPA markup", dana);
  open = await insert(firm, SEED.clients.bellhaven, SEED.matters.contractDispute, "Bellhaven demand", dana);
  other = await insert(firm, SEED.clients.bellhaven, SEED.matters.contractDispute, "Bellhaven chronology", sam);

  await createUser(pg, OUTSIDER, "owner@northgate.example");
  const otherFirm = (
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Northgate Legal PLLC', $1) returning id",
      [OUTSIDER],
    )
  ).id;
  await pg.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing",
    [otherFirm, OUTSIDER],
  );
  const client = (
    await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Tamsin Holdings', $2) returning id",
      [otherFirm, OUTSIDER],
    )
  ).id;
  theirs = await insert(otherFirm, client, null, "Tamsin board pack", OUTSIDER);

  secretImage = await stored(secret, dana);
  openImage = await stored(open, dana);
  pending = (
    await one<{ id: string }>(
      `insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height, uploaded_by)
       values ($1, $2, 'image/jpeg', 512, $3, 10, 10, $4) returning id`,
      [firm, open, HASH, sam],
    )
  ).id;
});

describe("document images", () => {
  it("names every file by its firm, document and id, with the kind's extension", async () => {
    await asUser(pg, dana, async (tx) => {
      const png = await add(tx, open);
      expect(png.storage_path).toBe(`${firm}/${open}/${png.id}.png`);
      const kinds = await Promise.all(
        ["image/jpeg", "image/gif", "image/webp"].map((t) => add(tx, open, t)),
      );
      expect(kinds.map((k) => k.storage_path.split(".").pop())).toEqual(["jpg", "gif", "webp"]);
      const row = await one<{ uploaded_by: string; ready_at: string | null }>(
        "select uploaded_by, ready_at from public.document_images where id = $1",
        [png.id],
        tx,
      );
      expect(row).toEqual({ uploaded_by: dana, ready_at: null });
    });
  });

  it("refuses a kind, size or shape it doesn't take", async () => {
    const tries: [string, number, number, number, string][] = [
      ["image/svg+xml", 10, 10, 10, HASH],
      ["image/png", 0, 10, 10, HASH],
      ["image/png", 10485761, 10, 10, HASH],
      ["image/png", 10, 0, 10, HASH],
      ["image/png", 10, 10, 20001, HASH],
      ["image/png", 10, 10, 10, "ABC"],
    ];
    for (const [type, bytes, w, h, hash] of tries) {
      expect(
        await outcome(
          asUser(pg, dana, (tx) =>
            tx.query("select * from public.document_image_add($1, $2, $3, $4, $5, $6)", [
              open, type, bytes, hash, w, h,
            ]),
          ),
        ),
      ).toBe("23514");
    }
  });

  it("adds only to a document the caller can read and that isn't in the trash", async () => {
    expect(await outcome(asUser(pg, priya, (tx) => add(tx, secret)))).toBe("P0002");
    expect(await outcome(asUser(pg, priya, (tx) => add(tx, MISSING)))).toBe("P0002");
    expect(await outcome(asUser(pg, OUTSIDER, (tx) => add(tx, open)))).toBe("P0002");
    expect(await outcome(asUser(pg, dana, (tx) => add(tx, secret)))).toBe("ok");
    expect(await outcome(asUser(pg, priya, (tx) => add(tx, open)))).toBe("ok");
    await pg.query("update public.documents set deleted_at = now() where id = $1", [other]);
    try {
      expect(await outcome(asUser(pg, sam, (tx) => add(tx, other)))).toBe("P0002");
    } finally {
      await pg.query("update public.documents set deleted_at = null where id = $1", [other]);
    }
  });

  it("shows an image to exactly those who can read its document", async () => {
    const all = [secretImage, openImage, pending].sort();
    expect(await asUser(pg, dana, (tx) => visible(tx, all))).toEqual(all);
    expect(await asUser(pg, priya, (tx) => visible(tx, all))).toEqual([openImage, pending].sort());
    expect(await asUser(pg, OUTSIDER, (tx) => visible(tx, all))).toEqual([]);
    expect(await asAnon(pg, (tx) => outcome(visible(tx, all)))).toBe("42501");
  });

  it("is ready only when its starter says so, once", async () => {
    await asUser(pg, sam, async (tx) => {
      const started = await add(tx, open);
      expect((await one<{ r: boolean }>("select public.document_image_ready($1) r", [started.id], tx)).r).toBe(true);
      expect((await one<{ r: boolean }>("select public.document_image_ready($1) r", [started.id], tx)).r).toBe(false);
    });
    // Not someone else's upload, nor one already ready.
    const others = await asUser(pg, dana, (tx) =>
      one<{ r: boolean }>("select public.document_image_ready($1) r", [pending], tx),
    );
    expect(others.r).toBe(false);
    expect(
      (await asUser(pg, dana, (tx) => one<{ r: boolean }>("select public.document_image_ready($1) r", [openImage], tx))).r,
    ).toBe(false);
  });

  it("is ready only while its starter can still read the document", async () => {
    // Started by someone since walled off the document: as if the wall moved between the two steps.
    const started = (
      await one<{ id: string }>(
        `insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height, uploaded_by)
         values ($1, $2, 'image/png', 10, $3, 1, 1, $4) returning id`,
        [firm, secret, HASH, priya],
      )
    ).id;
    expect(
      (await asUser(pg, priya, (tx) => one<{ r: boolean }>("select public.document_image_ready($1) r", [started], tx))).r,
    ).toBe(false);
    await pg.query("delete from public.document_images where id = $1", [started]);
  });

  it("throws away only its starter's unfinished upload, and says where its file was", async () => {
    expect(
      (await asUser(pg, dana, (tx) => one<{ p: string | null }>("select public.document_image_discard($1) p", [pending], tx))).p,
    ).toBeNull();
    expect(
      (await asUser(pg, dana, (tx) => one<{ p: string | null }>("select public.document_image_discard($1) p", [openImage], tx))).p,
    ).toBeNull();
    await asUser(pg, sam, async (tx) => {
      const gone = await one<{ p: string | null }>("select public.document_image_discard($1) p", [pending], tx);
      expect(gone.p).toBe(`${firm}/${open}/${pending}.jpg`);
      expect(await visible(tx, [pending])).toEqual([]);
    });
  });

  it("copies a pasted image into another document, and keeps it in its own", async () => {
    await asUser(pg, sam, async (tx) => {
      const same = await one<{ id: string; storage_path: string; source_path: string; copied: boolean }>(
        "select * from public.document_image_copy($1, $2)",
        [openImage, open],
        tx,
      );
      expect(same).toEqual({
        id: openImage,
        storage_path: `${firm}/${open}/${openImage}.png`,
        source_path: `${firm}/${open}/${openImage}.png`,
        copied: false,
      });
      const copy = await one<{ id: string; storage_path: string; source_path: string; copied: boolean }>(
        "select * from public.document_image_copy($1, $2)",
        [openImage, other],
        tx,
      );
      expect(copy.copied).toBe(true);
      expect(copy.storage_path).toBe(`${firm}/${other}/${copy.id}.png`);
      expect(copy.source_path).toBe(`${firm}/${open}/${openImage}.png`);
      const row = await one<{ copied_from: string; uploaded_by: string; ready_at: string | null; bytes: number }>(
        "select copied_from, uploaded_by, ready_at, bytes from public.document_images where id = $1",
        [copy.id],
        tx,
      );
      expect(row).toEqual({ copied_from: openImage, uploaded_by: sam, ready_at: null, bytes: 2048 });
    });
  });

  it("copies only an image the caller can read, ready, from the same firm", async () => {
    const copy = (who: string, image: string, doc: string) =>
      outcome(asUser(pg, who, (tx) => tx.query("select * from public.document_image_copy($1, $2)", [image, doc])));
    expect(await copy(priya, secretImage, open)).toBe("P0002"); // behind the wall
    expect(await copy(dana, pending, other)).toBe("P0002"); // not ready
    expect(await copy(dana, MISSING, other)).toBe("P0002");
    expect(await copy(OUTSIDER, openImage, theirs)).toBe("P0002"); // across firms
    expect(await copy(priya, openImage, secret)).toBe("P0002"); // into a walled document
    expect(await copy(dana, secretImage, open)).toBe("ok");
  });

  it("goes with its document", async () => {
    const doc = (
      await one<{ id: string }>(
        "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Scratch', $4, $4) returning id",
        [firm, SEED.clients.bellhaven, SEED.matters.contractDispute, dana],
      )
    ).id;
    const image = await stored(doc, dana);
    await pg.query("delete from public.documents where id = $1", [doc]);
    expect((await pg.query("select 1 from public.document_images where id = $1", [image])).rows).toEqual([]);
  });

  it("can't be written directly, and refuses the signed out", async () => {
    const writes = [
      [
        "insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height) values ($1, $2, 'image/png', 1, $3, 1, 1)",
        [firm, open, HASH],
      ],
      ["update public.document_images set ready_at = now() where id = $1", [pending]],
      ["delete from public.document_images where id = $1", [openImage]],
    ] as const;
    for (const [sql, params] of writes) {
      expect(await outcome(asUser(pg, dana, (tx) => tx.query(sql, [...params])))).toBe("42501");
    }
    const calls = [
      ["select * from public.document_image_add($1, 'image/png', 1, $2, 1, 1)", [open, HASH]],
      ["select public.document_image_ready($1)", [pending]],
      ["select public.document_image_discard($1)", [pending]],
      ["select * from public.document_image_copy($1, $2)", [openImage, other]],
    ] as const;
    for (const [sql, params] of calls) {
      expect(await asAnon(pg, (tx) => outcome(tx.query(sql, [...params])))).toBe("42501");
    }
  });
});
