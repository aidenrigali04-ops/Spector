import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Access codes (Agreements, slice 16): a lawyer sets a code for someone outside the firm and tells it to them
 * themselves; their link opens nothing until a browser enters it, for twelve hours, on that link only; five wrong
 * tries lock it for fifteen minutes; signing in person doesn't ask. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000f1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000f2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000f3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

type Who = [name: string, email: string, roleKey: string | null, role: string];
const SAM_SIGNS: Who = ["Sam Ortiz", "sam.ortiz@haleortiz.example", "firm", "signer"];
const ADA: Who = ["Ada Moss", "ada@acme.example", "client", "signer"];
const CC: Who = ["Kim Lowe", "kim@acme.example", null, "cc"];
const bodyFor = (recipients: Who[]) =>
  ["# Engagement", "For {{Client.Name}}.", ...recipients.filter((r) => r[2]).map((r) => `[[signature:${r[2]}]]`)].join("\n\n");

/** An agreement drafted by Sam, sent unless asked not to. */
async function agreement(recipients: Who[] = [ADA], send = true) {
  return asUser(SAM, async (tx) => {
    const { id } = await one<{ id: string }>(
      `insert into public.agreements (workspace_id, client_id, title, content, variables, signing_order)
       values ($1, $2, 'Engagement letter', $3::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, true) returning id`,
      [firm, acme, JSON.stringify(markupToDoc(bodyFor(recipients)))],
      tx,
    );
    let n = 0;
    for (const [name, email, roleKey, role] of recipients) {
      n += 1;
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [id, firm, name, email, role, roleKey, n],
      );
    }
    if (send) await tx.query("select public.send_agreement($1)", [id]);
    return id;
  });
}

const recipientId = (ag: string, email: string) =>
  one<{ id: string }>("select id from public.agreement_recipients where agreement_id = $1 and lower(email) = lower($2)", [ag, email]).then(
    (r) => r.id,
  );
const linkOf = async (ag: string, email: string) =>
  (
    await one<{ link_path: string }>(
      "select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request' and lower(to_email) = lower($2) order by created_at desc limit 1",
      [ag, email],
    )
  ).link_path;
const tokenOf = (path: string) => path.replace("/sign/", "");
const setCode = (user: string, ag: string, recipient: string, code: string | null) =>
  asUser(user, (tx) => one<{ r: { access_code: boolean } }>("select public.set_agreement_access_code($1, $2, $3) as r", [ag, recipient, code], tx)).then(
    (x) => x.r,
  );
/** Runs `sql` as the server would for a browser holding `key` (or none). */
const withKey = <T>(key: string | null, sql: string, params: unknown[]) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('spector.access_key', $1, true)", [key ?? ""]);
    return (await tx.query<T>(sql, params)).rows[0]!;
  });
const view = (path: string, key: string | null = null) =>
  withKey<{ r: { me: { name: string } } | null }>(key, "select public.agreement_for_signing($1) as r", [tokenOf(path)]).then((x) => x.r);
type Unlock = { ok: boolean; reason?: string; key?: string; expires_at?: string; tries_left?: number; locked_until?: string; minutes_left?: number };
const unlock = (path: string, code: string) =>
  one<{ r: Unlock }>("select public.agreement_signing_unlock($1, $2, '198.51.100.7', 'Phone browser') as r", [tokenOf(path), code]).then((x) => x.r);
const lockOf = (path: string) => one<{ r: unknown }>("select public.agreement_signing_lock($1) as r", [tokenOf(path)]).then((x) => x.r);
const events = (ag: string) =>
  db
    .query<{ kind: string; recipient_id: string | null; actor_label: string | null; ip: string | null; details: Record<string, unknown> }>(
      "select kind, recipient_id, actor_label, ip, details from public.agreement_events where agreement_id = $1 order by at, kind collate \"C\"",
      [ag],
    )
    .then((r) => r.rows);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  acme = (
    await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [
      firm,
      RACHEL,
    ])
  ).id;
}, 60_000);

describe("access codes", () => {
  it("keeps the link shut until a browser enters the code, then opens it there for twelve hours", async () => {
    const ag = await agreement([ADA], false);
    const ada = await recipientId(ag, ADA[1]);
    // Set on the draft, sent after: the link asks from the start.
    expect(await setCode(SAM, ag, ada, "kx12 pq")).toEqual({ recipient_id: ada, access_code: true });
    await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
    const link = await linkOf(ag, ADA[1]);
    expect(await refused(view(link))).toMatchObject({ hint: "signing_locked", message: "Enter the access code to open this agreement." });
    // What the code page may show: the firm and her first name, nothing of the agreement.
    expect(await lockOf(link)).toEqual({ firm: "Hale & Ortiz LLP", name: "Ada", locked_until: null, minutes_left: null, tries_left: 5 });

    expect(await unlock(link, "wrong")).toEqual({ ok: false, reason: "wrong", tries_left: 4 });
    expect(await lockOf(link)).toMatchObject({ tries_left: 4 });
    // Spaces and case don't matter.
    const right = await unlock(link, "KX12PQ");
    expect(right).toMatchObject({ ok: true });
    expect(right.key).toMatch(/^[0-9a-f]{64}$/);
    const left = new Date(right.expires_at!).getTime() - Date.now();
    expect(left).toBeGreaterThan(11.9 * 3600_000);
    expect(left).toBeLessThanOrEqual(12 * 3600_000);
    expect(await view(link, right.key!)).toMatchObject({ me: { name: "Ada Moss" } });
    // Another browser (no key, or someone else's) is still asked.
    expect((await refused(view(link, "f".repeat(64)))).hint).toBe("signing_locked");
    // A right code clears the count of wrong ones.
    expect(await lockOf(link)).toMatchObject({ tries_left: 5 });
    // Signing needs the key too.
    const signWith = (key: string | null) =>
      withKey(key, "select public.agreement_sign($1, $2::jsonb, true, '198.51.100.7', 'Phone browser') as r", [
        tokenOf(link),
        JSON.stringify({ "signature-client-1": { method: "typed", text: "Ada Moss" } }),
      ]);
    expect((await refused(signWith(null))).hint).toBe("signing_locked");
    await signWith(right.key!);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");

    const trail = await events(ag);
    expect(trail.find((e) => e.kind === "access_set")).toMatchObject({ recipient_id: ada, details: { name: "Ada Moss", changed: false } });
    expect(trail.find((e) => e.kind === "verified")).toMatchObject({
      recipient_id: ada,
      actor_label: "Ada Moss (ada@acme.example)",
      ip: "198.51.100.7",
      details: { method: "access_code" },
    });
    // No part of the code is on the trail. Its letters are ones a random id or a hash, both in hex, can't hold.
    expect(JSON.stringify(trail)).not.toMatch(/kx12|12 ?pq/i);
  });

  it("locks for fifteen minutes after five wrong tries in a row, and says so on the trail", async () => {
    const ag = await agreement();
    const ada = await recipientId(ag, ADA[1]);
    await setCode(SAM, ag, ada, "482193");
    const link = await linkOf(ag, ADA[1]);
    for (const left of [4, 3, 2, 1]) expect(await unlock(link, "000000")).toEqual({ ok: false, reason: "wrong", tries_left: left });
    const locked = await unlock(link, "000000");
    expect(locked).toMatchObject({ ok: false, reason: "locked", minutes_left: 15 });
    const minutes = (new Date(locked.locked_until!).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14.9);
    expect(minutes).toBeLessThanOrEqual(15);
    // Even the right code waits it out.
    expect(await unlock(link, "482193")).toMatchObject({ ok: false, reason: "locked" });
    expect(await lockOf(link)).toMatchObject({ locked_until: locked.locked_until, minutes_left: 15 });
    expect((await events(ag)).filter((e) => e.kind === "access_locked")).toHaveLength(1);
    // Once it's past, the right code opens it.
    await db.query("update public.agreement_access_codes set locked_until = now() - interval '1 second' where recipient_id = $1", [ada]);
    expect(await unlock(link, "482193")).toMatchObject({ ok: true });
  });

  it("asks again once the link changes, the code changes, or someone else takes their place", async () => {
    const ag = await agreement();
    const ada = await recipientId(ag, ADA[1]);
    await setCode(SAM, ag, ada, "482193");
    let link = await linkOf(ag, ADA[1]);
    let key = (await unlock(link, "482193")).key!;
    expect(await view(link, key)).not.toBeNull();
    // A new code closes every browser that entered the old one.
    expect(await setCode(SAM, ag, ada, "773310")).toEqual({ recipient_id: ada, access_code: true });
    expect((await refused(view(link, key))).hint).toBe("signing_locked");
    expect(await unlock(link, "482193")).toMatchObject({ reason: "wrong" });
    key = (await unlock(link, "773310")).key!;
    // A revert and a new send: a new link, and the code is asked for again (it's still hers).
    await asUser(SAM, (tx) => tx.query("select public.revert_agreement($1)", [ag]));
    await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
    link = await linkOf(ag, ADA[1]);
    expect((await refused(view(link, key))).hint).toBe("signing_locked");
    key = (await unlock(link, "773310")).key!;
    expect(await view(link, key)).not.toBeNull();
    // Someone else in her place doesn't inherit her code: their link opens without one.
    await asUser(SAM, (tx) => tx.query("select public.change_agreement_recipient($1, $2, 'Cy Park', 'cy@acme.example')", [ag, ada]));
    const cy = await linkOf(ag, "cy@acme.example");
    expect(await view(cy)).toMatchObject({ me: { name: "Cy Park" } });
    expect(await lockOf(cy)).toBeNull();
    // And the trail says the code went with her, so nobody thinks Cy's link is behind it.
    expect((await events(ag)).filter((e) => e.kind === "access_set").at(-1)?.details).toEqual({
      name: "Ada Moss",
      removed: true,
      reason: "email_changed",
    });
    // Removing a code opens the link to whoever holds it.
    await setCode(SAM, ag, ada, "515020");
    expect((await refused(view(cy))).hint).toBe("signing_locked");
    expect(await setCode(SAM, ag, ada, null)).toEqual({ recipient_id: ada, access_code: false });
    expect(await view(cy)).not.toBeNull();
    expect((await events(ag)).filter((e) => e.kind === "access_set").at(-1)?.details).toMatchObject({ removed: true });
  });

  it("drops a code when a draft's email is put right by hand, and says so", async () => {
    const ag = await agreement([ADA], false);
    const ada = await recipientId(ag, ADA[1]);
    await setCode(SAM, ag, ada, "482193");
    // A paralegal fixes the address on the draft: a different address may be a different person.
    await asUser(PRIYA, (tx) => tx.query("update public.agreement_recipients set email = 'ada.moss@acme.example' where id = $1", [ada]));
    expect(await asUser(SAM, (tx) => tx.query("select private.agreement_coded_recipients($1) as id", [ag]).then((r) => r.rows))).toEqual([]);
    expect((await events(ag)).filter((e) => e.kind === "access_set").at(-1)).toMatchObject({
      actor_label: "priya.shah",
      details: { removed: true, reason: "email_changed" },
    });
    // The name alone changing keeps it.
    await setCode(SAM, ag, ada, "482193");
    await asUser(PRIYA, (tx) => tx.query("update public.agreement_recipients set name = 'Ada M. Moss' where id = $1", [ada]));
    expect(await asUser(SAM, (tx) => tx.query<{ id: string }>("select private.agreement_coded_recipients($1) as id", [ag]).then((r) => r.rows))).toEqual([
      { id: ada },
    ]);
  });

  it("doesn't ask someone signing in person: the lawyer is there", async () => {
    const ag = await agreement();
    const ada = await recipientId(ag, ADA[1]);
    await setCode(SAM, ag, ada, "482193");
    const sitting = await asUser(SAM, (tx) => one<{ r: { path: string } }>("select public.agreement_start_in_person($1, $2) as r", [ag, ada], tx));
    expect(await view(sitting.r.path)).toMatchObject({ me: { name: "Ada Moss" } });
    expect(await lockOf(sitting.r.path)).toBeNull();
  });

  it("refuses what a code can't go on, saying why", async () => {
    const ag = await agreement([SAM_SIGNS, ADA, CC]);
    const [sam, ada, kim] = await Promise.all([SAM_SIGNS, ADA, CC].map((w) => recipientId(ag, w[1])));
    expect(await refused(setCode(SAM, ag, kim!, "482193"))).toMatchObject({
      hint: "access_code_cc",
      message: "Kim Lowe gets a copy: there's nothing for a code to protect.",
    });
    expect(await refused(setCode(SAM, ag, sam!, "482193"))).toMatchObject({
      hint: "access_code_member",
      message: "Sam Ortiz is at the firm: they sign from their own account, without a code.",
    });
    for (const bad of ["12", "4821", "abc12", "a-b-c-d-e-f", "x".repeat(21), ""]) {
      expect(await refused(setCode(SAM, ag, ada!, bad))).toMatchObject({ hint: "access_code_invalid", message: "An access code is 6 to 20 letters or digits." });
    }
    expect((await refused(setCode(PRIYA, ag, ada!, "482193"))).message).toBe("Only a lawyer can do that.");
    expect((await refused(setCode(SAM, ag, "00000000-0000-4000-8000-00000000ffff", "482193"))).hint).toBe("recipient_not_found");
    // Removing a code nobody set changes nothing and says nothing; removing is never refused, for a CC or a
    // colleague either (someone who has since joined the firm mustn't be left behind one).
    expect(await setCode(SAM, ag, ada!, null)).toEqual({ recipient_id: ada, access_code: false });
    expect(await setCode(SAM, ag, kim!, null)).toEqual({ recipient_id: kim, access_code: false });
    expect(await setCode(SAM, ag, sam!, null)).toEqual({ recipient_id: sam, access_code: false });
    expect((await events(ag)).some((e) => e.kind === "access_set")).toBe(false);
    await asUser(SAM, (tx) => tx.query("select public.void_agreement($1, 'Wrong client')", [ag]));
    expect((await refused(setCode(SAM, ag, ada!, "482193"))).hint).toBe("agreement_not_open");
  });

  it("shows members who has a code, never the code, and keeps both tables to the database", async () => {
    const ag = await agreement();
    const ada = await recipientId(ag, ADA[1]);
    await setCode(SAM, ag, ada, "482193");
    expect(await asUser(PRIYA, (tx) => tx.query<{ id: string }>("select private.agreement_coded_recipients($1) as id", [ag]).then((r) => r.rows))).toEqual([
      { id: ada },
    ]);
    for (const table of ["agreement_access_codes", "agreement_access_grants"]) {
      expect((await refused(asUser(SAM, (tx) => tx.query(`select * from public.${table}`)))).code).toBe("42501");
      expect((await one<{ on: boolean }>(`select relrowsecurity as on from pg_class where oid = 'public.${table}'::regclass`)).on).toBe(true);
    }
    // Nor can a member try codes or read the lock: those are the server's.
    const link = await linkOf(ag, ADA[1]);
    expect((await refused(asUser(SAM, (tx) => tx.query("select public.agreement_signing_unlock($1, '4821')", [tokenOf(link)])))).code).toBe("42501");
    expect((await refused(asUser(SAM, (tx) => tx.query("select public.agreement_signing_lock($1)", [tokenOf(link)])))).code).toBe("42501");
  });
});
