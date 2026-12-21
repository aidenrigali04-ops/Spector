import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openLocalDb, SEED, seedLocalFirm, type LocalDb, type Queryable } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The case outbox's reads and writes, as the page and its actions run them, against a local Postgres with the real
 * migrations and the seeded firm: Priya prepares a letter on the contract dispute, Dana approves it, it's handed off
 * once; the walled Ridgeway matter stays out of Priya's sight.
 */

let db: LocalDb;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));

const { listReleasesOn, outboxContextOn, releaseApproversOn, releaseRefusal, releaseWriteOn } = await import("./releases");

const { dana, priya } = SEED.people;
const MATTER = SEED.matters.contractDispute;
let dir: string;
const as = <T>(who: string, fn: (q: Queryable) => Promise<T>) => db.asMember(who, fn);
const refusalOf = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: unknown) => releaseRefusal(e),
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-releases-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the case outbox", () => {
  it("makes, approves and hands off a package once, as the page does", async () => {
    const context = (await as(priya, (q) => outboxContextOn(q, MATTER)))!;
    expect(context.matter).toMatchObject({ id: MATTER });
    const document = context.documents[0]!;
    const id = (await as(priya, (q) =>
      releaseWriteOn(q, { op: "create", matter_id: MATTER, kind: "advice", title: "Advice on the claim", purpose: "Advise on next steps", document_id: document.id }),
    )) as string;
    await as(priya, (q) => releaseWriteOn(q, { op: "recipients", release_id: id, recipients: [{ name: "Jordan Hale", address: "jordan@example.com" }] }));
    expect((await as(priya, (q) => releaseApproversOn(q, id))).map((a) => a.user_id)).toContain(dana);
    await as(priya, (q) => releaseWriteOn(q, { op: "request", release_id: id, approver_id: dana, note: "Ready" }));

    const [waiting] = await as(dana, (q) => listReleasesOn(q, MATTER));
    expect(waiting).toMatchObject({
      id,
      status: "awaiting_approval",
      recipients: [{ name: "Jordan Hale", address: "jordan@example.com" }],
      document: { id: document.id, deleted: false },
      requested_by_name: "Priya Natarajan",
      approver_name: "Dana Okafor",
      state: { can_decide: true, current: false },
    });
    await as(dana, (q) => releaseWriteOn(q, { op: "decide", release_id: id, approve: true, fingerprint: waiting!.state.fingerprint }));

    const [approved] = await as(priya, (q) => listReleasesOn(q, MATTER));
    expect(approved).toMatchObject({ status: "approved", decided_by_name: "Dana Okafor", state: { current: true, changed: [] } });
    await as(priya, (q) => releaseWriteOn(q, { op: "hand_off", release_id: id, fingerprint: approved!.state.fingerprint, how: "copied" }));
    expect(
      await refusalOf(as(priya, (q) => releaseWriteOn(q, { op: "hand_off", release_id: id, fingerprint: approved!.state.fingerprint, how: "copied" }))),
    ).toEqual({ error: "conflict", message: "This version was already handed off." });

    const [out] = await as(priya, (q) => listReleasesOn(q, MATTER));
    expect(out).toMatchObject({ status: "handed_off", handoff: { how: "copied", by: "Priya Natarajan", outcome_note: null } });
  });

  it("keeps the walled matter's outbox from Priya, and checks shape before the database", async () => {
    expect(await as(priya, (q) => outboxContextOn(q, SEED.matters.ridgewayAcquisition))).toBeNull();
    expect(await as(priya, (q) => listReleasesOn(q, SEED.matters.ridgewayAcquisition))).toEqual([]);
    expect(await refusalOf(as(priya, (q) => releaseWriteOn(q, { op: "facts", release_id: "nope", fact_ids: [] })))).toMatchObject({
      error: "invalid",
    });
    expect(
      await refusalOf(as(priya, (q) => releaseWriteOn(q, { op: "recipients", release_id: crypto.randomUUID(), recipients: [] }))),
    ).toEqual({ error: "not_found", message: "That package isn't there, or is behind a wall." });
  });
});
