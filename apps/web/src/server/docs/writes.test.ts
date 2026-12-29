import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { bodyText, DOC_SCHEMA, DRAFTED, draftedLeft, mergeFieldsIn, parseStyles, TEMPLATE_CATEGORIES, type DocJSON } from "@spector/core/docs";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Docs' writes: the actions (start, move, copy, remove, restore, rename, page setup, star, opened) and saving a
 * document's text, through its route, against a local Postgres with the real migrations, the seeded firm (Marrow &
 * Lisle) and row-level security. Priya is walled off from Ridgeway: a document behind that wall answers her as a
 * missing one does, and filing there fails as filing on a missing matter does.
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

const actions = await import("@/app/(paper)/(app)/docs/actions");
const { getDocument } = await import("./queries");
const { searchDocuments } = await import("./record-queries");
const { MAX_CONTENT, saveDocumentText } = await import("./save");
const { POST: SAVE } = await import("@/app/api/docs/[id]/save/route");
const { runE2eOp } = await import("./e2e-data");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const NDA = "d0c57a27-0000-4000-8000-000000000001";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const PRIVATE = "private, no-store";

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const text = (t: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
});
const docRow = async (id: string) =>
  (
    await server<{
      owner_id: string;
      title: string;
      body_text: string;
      revision: number;
      deleted_at: Date | null;
      page_setup: unknown;
    }>(
      "select owner_id, title, body_text, revision, deleted_at, page_setup from public.documents where id = $1",
      [id],
    )
  )[0];

/** A document Dana starts, filed as given: through the action, as the screens do. */
async function started(
  filing: { clientId: string; matterId: string | null },
  who: keyof typeof people = "dana",
) {
  as(who);
  const made = await actions.createDocument({ ...filing, templateId: null });
  if (!("id" in made)) throw new Error(`could not start a document: ${made.error}`);
  return made.id;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-writes-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
  vi.restoreAllMocks();
});

/** Runs `fn` with the firm database failing underneath, and returns what was logged. */
async function withBrokenDb(fn: () => Promise<void>): Promise<string[]> {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const real = db;
  db = {
    ...real,
    asMember: async () => Promise.reject(new Error("the firm database is locked")),
  } as LocalDb;
  try {
    await fn();
  } finally {
    db = real;
  }
  return errors.mock.calls.map((c) => String(c[0]));
}

describe("starting a document", () => {
  it("blank, on a matter: Untitled document, the signed-in person's, filed under the matter's client", async () => {
    const id = await started({ clientId: bellhaven, matterId: contractDispute });
    expect(await getDocument(id)).toMatchObject({
      title: "Untitled document",
      revision: 0,
      client: { id: bellhaven },
      matter: { id: contractDispute },
      removed: false,
    });
    expect((await docRow(id))?.owner_id).toBe(dana);
  });

  it("from a template: its name and its text, its merge fields filled from the client, so search finds it", async () => {
    as("priya");
    const made = await actions.createDocument({
      clientId: bellhaven,
      matterId: null,
      templateId: NDA,
    });
    // Filed under the client alone: the other party and the matter are left for the writer, flagged.
    expect(made).toMatchObject({ id: expect.any(String), missing: expect.arrayContaining(["Counterparty.Name", "Matter.Name"]) });
    const { id, missing } = made as { id: string; missing: string[] };
    expect(missing).not.toContain("Client.Name");
    expect(missing).not.toContain("Firm.Name");
    const [client] = await server<{ name: string }>("select name from public.clients where id = $1", [bellhaven]);
    const opened = await getDocument(id);
    expect(opened).toMatchObject({ title: "Mutual NDA", matter: null, revision: 1 });
    const content = opened!.content as DocJSON;
    expect(mergeFieldsIn(content)).toEqual(missing);
    const row = await docRow(id);
    expect(row?.body_text).toBe(bodyText(content));
    expect(row?.body_text).toContain(client!.name);
    expect(row?.body_text).not.toContain("[Client name]");
    expect(row?.body_text).toContain("[Other party]");
    expect((await searchDocuments("mutual nda")).map((d) => d.id)).toContain(id);
  });

  it("from a template on a matter: the matter fills its fields too; a blank document has none to fill", async () => {
    as("dana");
    const made = await actions.createDocument({ clientId: bellhaven, matterId: contractDispute, templateId: NDA });
    expect((made as { missing: string[] }).missing).not.toContain("Matter.Name");
    const blank = await actions.createDocument({ clientId: bellhaven, matterId: contractDispute, templateId: null });
    expect(blank).toEqual({ id: expect.any(String), missing: [] });
  });

  it("from a template saved out of a draft: nothing in the new document is marked as still to be read", async () => {
    as("dana");
    const { id } = (await actions.createDocument({ clientId: bellhaven, matterId: null, templateId: null })) as { id: string };
    const drafted = { type: "doc", content: [{ type: "paragraph", attrs: { [DRAFTED]: ["$4,200"] }, content: [{ type: "text", text: "Fees are $4,200." }] }] };
    await server("update public.documents set content = $2, body_text = 'Fees are $4,200.' where id = $1", [id, JSON.stringify(drafted)]);
    const saved = (await actions.saveAsTemplate(id, { name: "Fee letter", category: TEMPLATE_CATEGORIES[0], description: "" })) as { id: string };
    expect(saved).toMatchObject({ id: expect.any(String) });
    const made = (await actions.createDocument({ clientId: bellhaven, matterId: null, templateId: saved.id })) as { id: string };
    const content = (await getDocument(made.id))!.content as DocJSON;
    expect(bodyText(content)).toBe("Fees are $4,200.");
    expect(draftedLeft(content)).toEqual({ paragraphs: 0, toCheck: 0 });
    // The document it came from keeps its own.
    expect(draftedLeft((await getDocument(id))!.content as DocJSON)).toEqual({ paragraphs: 1, toCheck: 1 });
  });

  it("is refused as invalid where the person can't file: behind a wall, another client's matter, a malformed id", async () => {
    as("priya");
    await expect(
      actions.createDocument({
        clientId: ridgeway,
        matterId: ridgewayAcquisition,
        templateId: null,
      }),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      actions.createDocument({ clientId: ridgeway, matterId: null, templateId: null }),
    ).resolves.toEqual({ error: "invalid" });
    as("dana");
    await expect(
      actions.createDocument({ clientId: ridgeway, matterId: contractDispute, templateId: null }),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      actions.createDocument({ clientId: "bellhaven", matterId: null, templateId: null }),
    ).resolves.toEqual({ error: "invalid" });
    // A template that isn't there is missing.
    await expect(
      actions.createDocument({ clientId: bellhaven, matterId: null, templateId: MISSING }),
    ).resolves.toEqual({ error: "missing" });
  });

  it("fails, logged, when the database does", async () => {
    as("dana");
    const logged = await withBrokenDb(async () => {
      await expect(
        actions.createDocument({ clientId: bellhaven, matterId: null, templateId: null }),
      ).resolves.toEqual({ error: "failed" });
    });
    expect(logged).toEqual(["[spector] Could not create a document"]);
  });
});

describe("moving a document", () => {
  it("files it under a client alone, or on one of its matters", async () => {
    const id = await started({ clientId: bellhaven, matterId: contractDispute });
    await expect(
      actions.moveDocument(id, { clientId: bellhaven, matterId: null }),
    ).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.matter).toBeNull();
    await expect(
      actions.moveDocument(id, { clientId: bellhaven, matterId: leaseRenewal }),
    ).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.matter?.id).toBe(leaseRenewal);
    // Written to the log where it was and where it went.
    const lines = await server<{ detail: Record<string, unknown> }>(
      "select detail from public.audit_events where target_type = 'document' and target_id = $1 and action = 'document.moved' order by id",
      [id],
    );
    expect(lines.map((l) => Object.keys(l.detail))).toEqual([["from"], ["to"], ["from"], ["to"]]);
  });

  it("is invalid onto a matter or client behind a wall, or another client's matter; missing for a document behind one", async () => {
    const mine = await started({ clientId: bellhaven, matterId: null }, "priya");
    await expect(
      actions.moveDocument(mine, { clientId: ridgeway, matterId: ridgewayAcquisition }),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      actions.moveDocument(mine, { clientId: ridgeway, matterId: null }),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      actions.moveDocument(mine, { clientId: bellhaven, matterId: ridgewayAcquisition }),
    ).resolves.toEqual({ error: "invalid" });
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(
      actions.moveDocument(walled, { clientId: bellhaven, matterId: null }),
    ).resolves.toEqual({ error: "missing" });
    await expect(
      actions.moveDocument(MISSING, { clientId: bellhaven, matterId: null }),
    ).resolves.toEqual({ error: "missing" });
    await expect(
      actions.moveDocument("x", { clientId: bellhaven, matterId: null }),
    ).resolves.toEqual({ error: "invalid" });
    expect((await docRow(walled))?.title).toBe("Untitled document");
  });
});

describe("copying a document", () => {
  it("makes 'Copy of …', filed where it is, owned by whoever copied it; one behind a wall is missing", async () => {
    const id = await started({ clientId: bellhaven, matterId: contractDispute });
    await actions.renameDocument(id, "Brief");
    as("priya");
    const copied = await actions.copyDocument(id);
    expect(copied).toEqual({ id: expect.any(String) });
    const copy = (copied as { id: string }).id;
    expect(await getDocument(copy)).toMatchObject({
      title: "Copy of Brief",
      matter: { id: contractDispute },
    });
    expect((await docRow(copy))?.owner_id).toBe(priya);
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(actions.copyDocument(walled)).resolves.toEqual({ error: "missing" });
    await expect(actions.copyDocument("x")).resolves.toEqual({ error: "invalid" });
  });
});

describe("removing and restoring", () => {
  it("puts a document in the trash and brings it back", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(actions.removeDocument(id)).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.removed).toBe(true);
    // Removing it again changes nothing.
    await expect(actions.removeDocument(id)).resolves.toEqual({ ok: true });
    await expect(actions.restoreDocument(id)).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.removed).toBe(false);
  });

  it("restores only within 30 days of the removal", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await server(
      "update public.documents set deleted_at = now() - interval '31 days', deleted_by = $2 where id = $1",
      [id, dana],
    );
    as("dana");
    await expect(actions.restoreDocument(id)).resolves.toEqual({ error: "expired" });
    expect((await docRow(id))?.deleted_at).not.toBeNull();
  });

  it("answers missing for one behind a wall, one that isn't there and an id that isn't one", async () => {
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    await actions.removeDocument(walled);
    as("priya");
    await expect(actions.restoreDocument(walled)).resolves.toEqual({ error: "missing" });
    await expect(actions.removeDocument(walled)).resolves.toEqual({ error: "missing" });
    await expect(actions.restoreDocument(MISSING)).resolves.toEqual({ error: "missing" });
    await expect(actions.restoreDocument("x")).resolves.toEqual({ error: "missing" });
    await expect(actions.removeDocument("x")).resolves.toEqual({ error: "invalid" });
    expect((await docRow(walled))?.deleted_at).not.toBeNull();
  });
});

describe("renaming", () => {
  it("returns the title as the database keeps it: trimmed, never empty, at most 200 characters", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(actions.renameDocument(id, "  Settlement memo  ")).resolves.toEqual({
      title: "Settlement memo",
    });
    await expect(actions.renameDocument(id, "   ")).resolves.toEqual({
      title: "Untitled document",
    });
    await expect(actions.renameDocument(id, "x".repeat(300))).resolves.toEqual({
      title: "x".repeat(200),
    });
    await expect(actions.renameDocument(id, "x".repeat(10_001))).resolves.toEqual({
      error: "failed",
    });
    await expect(actions.renameDocument("x", "Memo")).resolves.toEqual({ error: "failed" });
  });

  it("is missing for a document in the trash or behind a wall", async () => {
    const removed = await started({ clientId: bellhaven, matterId: null });
    await actions.removeDocument(removed);
    await expect(actions.renameDocument(removed, "Memo")).resolves.toEqual({ error: "missing" });
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(actions.renameDocument(walled, "Mine now")).resolves.toEqual({ error: "missing" });
    expect((await docRow(walled))?.title).toBe("Untitled document");
  });
});

describe("page setup", () => {
  const A4_WIDE = {
    size: "a4",
    orientation: "landscape",
    margins: { top: 0.5, right: 0.75, bottom: 0.5, left: 0.75 },
    pageless: false,
  } as const;

  it("is saved on its own and returned as stored", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(actions.setDocumentPageSetup(id, A4_WIDE)).resolves.toEqual({ setup: A4_WIDE });
    expect((await getDocument(id))?.pageSetup).toEqual(A4_WIDE);
    expect((await docRow(id))?.revision).toBe(0);
  });

  it("is invalid when it leaves under an inch of text or isn't a page setup; missing behind a wall", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const narrow = {
      size: "letter",
      orientation: "portrait",
      margins: { top: 1, right: 4, bottom: 1, left: 4 },
      pageless: false,
    } as const;
    await expect(actions.setDocumentPageSetup(id, narrow)).resolves.toEqual({ error: "invalid" });
    await expect(
      actions.setDocumentPageSetup(id, { ...A4_WIDE, extra: true } as never),
    ).resolves.toEqual({ error: "invalid" });
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(actions.setDocumentPageSetup(walled, A4_WIDE)).resolves.toEqual({
      error: "missing",
    });
  });
});

describe("the firm's default styles", () => {
  const styles = () => {
    const s = parseStyles(null);
    s.heading1 = { ...s.heading1, italic: true, size: 24 };
    return s;
  };
  afterEach(async () => {
    await server("delete from public.document_style_defaults where workspace_id = $1", [
      SEED.firmId,
    ]);
  });

  it("are saved by an owner, refused to an attorney, and opened with every document", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    as("dana");
    await expect(actions.saveFirmStyles(styles())).resolves.toEqual({ styles: styles() });
    expect((await getDocument(id))?.firmStyles).toEqual({ styles: styles(), editable: true });
    as("sam");
    await expect(actions.saveFirmStyles(styles())).resolves.toEqual({ error: "forbidden" });
    expect((await getDocument(id))?.firmStyles).toEqual({ styles: styles(), editable: false });
  });

  // Deploy window: the app is live a moment before the database has the styles' migration.
  it("before their table is in the database, documents still open, with Spector's, said once", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await server(
      "alter table public.document_style_defaults rename to document_style_defaults_later",
    );
    try {
      as("dana");
      expect((await getDocument(id))?.firmStyles).toEqual({ styles: null, editable: false });
      expect((await getDocument(id))?.title).toBe("Untitled document");
    } finally {
      await server(
        "alter table public.document_style_defaults_later rename to document_style_defaults",
      );
    }
    expect(warned.mock.calls.map((c) => String(c[0]))).toEqual([
      "[spector] The firm's default styles aren't in this database yet: documents open with Spector's.",
    ]);
  });

  it("missing as they're read, documents still open, with Spector's", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const real = db;
    db = {
      ...real,
      asMember: (userId, fn) =>
        real.asMember(userId, (q) =>
          fn({
            ...q,
            query: (sql: string, params?: unknown[]) =>
              sql.includes("public.document_style_defaults s")
                ? Promise.reject(Object.assign(new Error("relation missing"), { code: "42P01" }))
                : q.query(sql, params),
          } as typeof q),
        ),
    } as LocalDb;
    try {
      as("dana");
      expect(await getDocument(id)).toMatchObject({
        id,
        firmStyles: { styles: null, editable: false },
      });
    } finally {
      db = real;
    }
  });

  it("before their function is in the database, saving says to try again in a minute", async () => {
    await server(
      "alter function public.document_style_defaults_save(uuid, jsonb) rename to document_style_defaults_save_later",
    );
    try {
      as("dana");
      await expect(actions.saveFirmStyles(styles())).resolves.toEqual({ error: "unavailable" });
    } finally {
      await server(
        "alter function public.document_style_defaults_save_later(uuid, jsonb) rename to document_style_defaults_save",
      );
    }
  });
});

describe("stars and opening", () => {
  it("a star is the signed-in person's own, on and off; missing behind a wall", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(actions.starDocument(id, true)).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.starred).toBe(true);
    as("sam");
    expect((await getDocument(id))?.starred).toBe(false);
    as("dana");
    await expect(actions.starDocument(id, false)).resolves.toEqual({ ok: true });
    expect((await getDocument(id))?.starred).toBe(false);
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(actions.starDocument(walled, true)).resolves.toEqual({ error: "missing" });
    await expect(actions.starDocument("x", true)).resolves.toEqual({ error: "failed" });
  });

  it("opening notes when, for the person's recents; quietly nothing behind a wall", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await actions.markDocumentOpened(id);
    const [mine] = await server<{ last_opened_at: Date | null }>(
      "select last_opened_at from public.document_user_state where document_id = $1 and user_id = $2",
      [id, dana],
    );
    expect(Date.now() - mine!.last_opened_at!.getTime()).toBeLessThan(60_000);
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await actions.markDocumentOpened(walled);
    await actions.markDocumentOpened("x");
    expect(errors).not.toHaveBeenCalled();
    expect(
      await server(
        "select 1 from public.document_user_state where document_id = $1 and user_id = $2",
        [walled, priya],
      ),
    ).toEqual([]);
  });
});

describe("saving a document's text", () => {
  const save = (id: string, revision: number, content: unknown, attempt: string = randomUUID()) =>
    saveDocumentText(id, { schema: DOC_SCHEMA, revision, attempt, content }, member!);

  it("saves the revision it read, with its plain text for search, and names the next revision", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(save(id, 0, text("Quokka clause one"))).resolves.toEqual({ revision: 1 });
    await expect(save(id, 1, text("Quokka clause two"))).resolves.toEqual({ revision: 2 });
    expect(await docRow(id)).toMatchObject({ revision: 2, body_text: "Quokka clause two" });
    expect((await searchDocuments("quokka clause two")).map((d) => d.id)).toEqual([id]);
  });

  it("is refused as stale when someone saved since, saying who, when and with which attempt", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const attempt = randomUUID();
    await save(id, 0, text("Dana's words"), attempt);
    as("sam");
    const answer = await save(id, 0, text("Sam's words"));
    expect(answer).toEqual({
      stale: {
        revision: 1,
        updated_by_name: "Dana Okafor",
        updated_at: expect.any(String),
        save_id: attempt,
      },
    });
    const updated = (answer as { stale: { updated_at: string } }).stale.updated_at;
    expect(Date.now() - new Date(updated).getTime()).toBeLessThan(60_000);
    expect((await docRow(id))?.body_text).toBe("Dana's words");
  });

  it("is refused, writing nothing, when someone other than who typed it is signed in now", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const sent = (person: string) =>
      saveDocumentText(
        id,
        { schema: DOC_SCHEMA, revision: 0, attempt: randomUUID(), person, content: text("Typed") },
        member!,
      );
    await expect(sent(randomUUID())).resolves.toEqual({ otherPerson: true });
    expect((await docRow(id))?.revision).toBe(0);
    await expect(sent(member!.userId)).resolves.toEqual({ revision: 1 });
  });

  it("answers removed for a document in the trash, missing for one not there or behind a wall", async () => {
    const removed = await started({ clientId: bellhaven, matterId: null });
    await actions.removeDocument(removed);
    await expect(save(removed, 0, text("x"))).resolves.toEqual({ removed: true });
    await expect(save(MISSING, 0, text("x"))).resolves.toEqual({ error: "missing" });
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(save(walled, 0, text("Priya was here"))).resolves.toEqual({ error: "missing" });
    expect((await docRow(walled))?.revision).toBe(0);
  });

  it("refuses what isn't a save, or is too large, before the database is asked", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(
      saveDocumentText("x", { revision: 0, attempt: randomUUID(), content: text("x") }, member!),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      saveDocumentText(id, { revision: 0, attempt: "nope", content: text("x") }, member!),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      saveDocumentText(id, { revision: -1, attempt: randomUUID(), content: text("x") }, member!),
    ).resolves.toEqual({ error: "invalid" });
    await expect(
      saveDocumentText(
        id,
        { revision: 0, attempt: randomUUID(), content: { type: "paragraph" } },
        member!,
      ),
    ).resolves.toEqual({ error: "invalid" });
    await expect(save(id, 0, text("x".repeat(MAX_CONTENT)))).resolves.toEqual({
      error: "too_large",
    });
    expect((await docRow(id))?.revision).toBe(0);
  });

  it("fails, logged, when the database does", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const logged = await withBrokenDb(async () => {
      await expect(save(id, 0, text("x"))).resolves.toEqual({ error: "failed" });
    });
    expect(logged).toEqual(["[spector] Could not save a document"]);
  });
});

describe("the save route", () => {
  const ORIGIN = "http://localhost:3000";
  const post = (id: string, body: string, headers: Record<string, string> = {}) =>
    SAVE(
      new NextRequest(`${ORIGIN}/api/docs/${id}/save`, {
        method: "POST",
        body,
        headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
      }),
      { params: Promise.resolve({ id }) } as never,
    );
  const body = (revision: number, content: unknown = text("Saved through the route")) =>
    JSON.stringify({ schema: DOC_SCHEMA, revision, attempt: randomUUID(), content });
  const answer = async (res: Response) => ({
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: (await res.json()) as unknown,
  });

  it("200 with the new revision; 409 with who saved since; 410 for the trash; 404 for missing and walled; all private", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(answer(await post(id, body(0)))).resolves.toEqual({
      status: 200,
      cache: PRIVATE,
      body: { revision: 1 },
    });
    await expect(answer(await post(id, body(0)))).resolves.toEqual({
      status: 409,
      cache: PRIVATE,
      body: {
        stale: {
          revision: 1,
          updated_by_name: "Dana Okafor",
          updated_at: expect.any(String),
          save_id: expect.any(String),
        },
      },
    });
    await actions.removeDocument(id);
    await expect(answer(await post(id, body(1)))).resolves.toEqual({
      status: 410,
      cache: PRIVATE,
      body: { error: "removed" },
    });
    await expect(answer(await post(MISSING, body(0)))).resolves.toEqual({
      status: 404,
      cache: PRIVATE,
      body: { error: "not_found" },
    });
    const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
    as("priya");
    await expect(answer(await post(walled, body(0)))).resolves.toEqual({
      status: 404,
      cache: PRIVATE,
      body: { error: "not_found" },
    });
  });

  it("only the app's own pages may save: another site's origin or a cross-site fetch is 403", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(
      answer(await post(id, body(0), { origin: "https://elsewhere.example" })),
    ).resolves.toEqual({ status: 403, cache: PRIVATE, body: { error: "forbidden" } });
    await expect(
      answer(await post(id, body(0), { "sec-fetch-site": "cross-site" })),
    ).resolves.toEqual({ status: 403, cache: PRIVATE, body: { error: "forbidden" } });
    expect((await docRow(id))?.revision).toBe(0);
  });

  it("saves from the address the page was opened at, though `next dev -H 127.0.0.1` calls itself localhost", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const from = (origin: string) =>
      SAVE(
        new NextRequest(`http://localhost:3001/api/docs/${id}/save`, {
          method: "POST",
          body: body(0),
          headers: {
            "content-type": "application/json",
            host: "127.0.0.1:3001",
            origin,
            "sec-fetch-site": "same-origin",
          },
        }),
        { params: Promise.resolve({ id }) } as never,
      );
    await expect(answer(await from("http://127.0.0.1:3002"))).resolves.toMatchObject({
      status: 403,
    });
    await expect(answer(await from("http://127.0.0.1:3001"))).resolves.toEqual({
      status: 200,
      cache: PRIVATE,
      body: { revision: 1 },
    });
  });

  it("401 when signed out, before the body is read", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    member = null;
    await expect(answer(await post(id, body(0)))).resolves.toEqual({
      status: 401,
      cache: PRIVATE,
      body: { error: "signed_out" },
    });
    await expect(answer(await post(id, "not json"))).resolves.toMatchObject({ status: 401 });
    expect((await docRow(id))?.revision).toBe(0);
  });

  it("415 for what isn't JSON, 413 past the body's byte limit, 400 for what isn't a save", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    await expect(
      answer(await post(id, body(0), { "content-type": "text/plain" })),
    ).resolves.toEqual({ status: 415, cache: PRIVATE, body: { error: "unsupported" } });
    await expect(
      answer(await post(id, body(0), { "content-length": String(MAX_CONTENT * 4 + 20_000) })),
    ).resolves.toEqual({
      status: 413,
      cache: PRIVATE,
      body: { error: "too_large" },
    });
    await expect(answer(await post(id, "x".repeat(MAX_CONTENT * 4 + 20_000)))).resolves.toEqual({
      status: 413,
      cache: PRIVATE,
      body: { error: "too_large" },
    });
    // Under the body's limit, but more content than a document holds.
    await expect(answer(await post(id, body(0, text("x".repeat(MAX_CONTENT)))))).resolves.toEqual({
      status: 413,
      cache: PRIVATE,
      body: { error: "too_large" },
    });
    await expect(answer(await post(id, "{not json"))).resolves.toEqual({
      status: 400,
      cache: PRIVATE,
      body: { error: "bad_request" },
    });
    await expect(
      answer(await post(id, JSON.stringify({ revision: 0, content: text("x") }))),
    ).resolves.toEqual({ status: 400, cache: PRIVATE, body: { error: "bad_request" } });
    expect((await docRow(id))?.revision).toBe(0);
  });

  it("compares bytes with a byte limit: a body past 5 MB, as non-ASCII text makes under 5 million characters, isn't refused for its size", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    // 2 bytes a character: 3 million characters is 6 MB, under MAX_CONTENT characters and over MAX_CONTENT bytes.
    const long = "é".repeat(3_000_000);
    const res = await post(id, body(0, text(long)));
    expect(Buffer.byteLength(body(0, text(long)))).toBeGreaterThan(MAX_CONTENT);
    await expect(answer(res)).resolves.toEqual({
      status: 200,
      cache: PRIVATE,
      body: { revision: 1 },
    });
    // The limit on the document itself is still in characters.
    await expect(answer(await post(id, body(1, text("é".repeat(MAX_CONTENT)))))).resolves.toEqual({
      status: 413,
      cache: PRIVATE,
      body: { error: "too_large" },
    });
  }, 60_000);

  it("behind a proxy (Vercel), the origin is checked against x-forwarded-host, not the host it forwarded to", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    const from = (headers: Record<string, string>) =>
      SAVE(
        new NextRequest(`http://localhost:3001/api/docs/${id}/save`, {
          method: "POST",
          body: body(0),
          headers: {
            "content-type": "application/json",
            "sec-fetch-site": "same-origin",
            ...headers,
          },
        }),
        { params: Promise.resolve({ id }) } as never,
      );
    // The forwarded host is the address the page was opened at, and matches the Origin; `host` is internal.
    await expect(
      answer(
        await from({
          origin: "https://app.spector.example",
          "x-forwarded-host": "app.spector.example",
          host: "internal-service:3000",
        }),
      ),
    ).resolves.toEqual({ status: 200, cache: PRIVATE, body: { revision: 1 } });
    // The opposite: the Origin matches `host` but not the forwarded host.
    await expect(
      answer(
        await from({
          origin: "https://internal-service:3000",
          "x-forwarded-host": "app.spector.example",
          host: "internal-service:3000",
        }),
      ),
    ).resolves.toEqual({ status: 403, cache: PRIVATE, body: { error: "forbidden" } });
    expect((await docRow(id))?.revision).toBe(1);
  });

  describe("from a tab left open on an older build", () => {
    /** What a build sends that knows `schema`; the builds before the number existed send none. */
    const older = (schema: number | undefined, revision: number, attempt = randomUUID()) =>
      JSON.stringify({ schema, revision, attempt, content: text("Typed in an older build") });
    const outdated = { status: 400, cache: PRIVATE, body: { error: "outdated" } };

    it("400 outdated without the document's schema, or with a lower one, and nothing is written", async () => {
      const id = await started({ clientId: bellhaven, matterId: null });
      await post(id, body(0, text("As it stands")));
      await expect(answer(await post(id, older(undefined, 1)))).resolves.toEqual(outdated);
      await expect(answer(await post(id, older(DOC_SCHEMA - 1, 1)))).resolves.toEqual(outdated);
      expect(await docRow(id)).toMatchObject({ revision: 1, body_text: "As it stands" });
      // This build's, and a newer one's (a server put back to an older build), save.
      await expect(answer(await post(id, body(1)))).resolves.toMatchObject({ status: 200 });
      await expect(answer(await post(id, older(DOC_SCHEMA + 1, 2)))).resolves.toMatchObject({
        status: 200,
      });
    });

    it("409 when someone saved since, as any other tab hears it: what it typed can't be offered back, so it says to copy it", async () => {
      const id = await started({ clientId: bellhaven, matterId: null });
      const attempt = randomUUID();
      await saveDocumentText(
        id,
        { schema: DOC_SCHEMA, revision: 0, attempt, content: text("Newer") },
        member!,
      );
      await expect(answer(await post(id, older(undefined, 0)))).resolves.toMatchObject({
        status: 409,
        body: { stale: { revision: 1, updated_by_name: "Dana Okafor", save_id: attempt } },
      });
      expect(await docRow(id)).toMatchObject({ revision: 1, body_text: "Newer" });
    });

    it("410 for the trash and 404 for missing and walled, as for any save", async () => {
      const removed = await started({ clientId: bellhaven, matterId: null });
      await actions.removeDocument(removed);
      await expect(answer(await post(removed, older(undefined, 0)))).resolves.toMatchObject({
        status: 410,
      });
      await expect(answer(await post(MISSING, older(undefined, 0)))).resolves.toMatchObject({
        status: 404,
      });
      const walled = await started({ clientId: ridgeway, matterId: ridgewayAcquisition });
      as("priya");
      await expect(answer(await post(walled, older(undefined, 0)))).resolves.toMatchObject({
        status: 404,
      });
    });
  });

  it("500 when the database fails, worth trying again", async () => {
    const id = await started({ clientId: bellhaven, matterId: null });
    let res: Response | undefined;
    const logged = await withBrokenDb(async () => {
      res = await post(id, body(0));
    });
    await expect(answer(res!)).resolves.toEqual({
      status: 500,
      cache: PRIVATE,
      body: { error: "unavailable" },
    });
    expect(logged).toEqual(["[spector] Could not save a document"]);
  });
});

describe("the test-data route's deletes", () => {
  const asServer = <T>(fn: (q: Parameters<typeof runE2eOp>[0]) => Promise<T>) => db.asServer(fn);

  it("never delete the sample documents or clients, by id, by title prefix or by name", async () => {
    const before = (
      await server<{ n: number }>("select count(*)::int as n from public.documents")
    )[0]!.n;
    const seeded = await server<{ id: string; title: string }>(
      "select id, title from public.documents where id::text like '5eed0000-%' limit 1",
    );
    expect(seeded).toHaveLength(1);
    await expect(
      asServer((q) => runE2eOp(q, { op: "deleteDocuments", ids: [seeded[0]!.id] })),
    ).rejects.toThrow(/sample document/);
    await asServer((q) =>
      runE2eOp(q, { op: "deleteDocuments", titleStartsWith: seeded[0]!.title.slice(0, 3) }),
    );
    await expect(
      asServer((q) => runE2eOp(q, { op: "deleteClients", name: "Bellhaven Marine Supply Inc." })),
    ).rejects.toThrow(/sample client/);
    const after = (
      await server<{ n: number }>("select count(*)::int as n from public.documents")
    )[0]!.n;
    expect(after).toBe(before);
  });

  it("still delete what a test made, by prefix", async () => {
    await asServer((q) =>
      runE2eOp(q, {
        op: "create",
        title: "e2e-prefix doc",
        client: "Bellhaven Marine Supply Inc.",
      }),
    );
    await asServer((q) => runE2eOp(q, { op: "deleteDocuments", titleStartsWith: "e2e-prefix" }));
    expect(
      await server("select 1 from public.documents where title = 'e2e-prefix doc'"),
    ).toHaveLength(0);
  });
});
