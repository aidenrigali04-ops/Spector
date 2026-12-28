import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg } from "./harness";

// Phase 3: the intake form, sent to a client the firm has just added. A synthetic firm; every name is invented.
const OWNER = "00000000-0000-4000-8000-0000000005b1"; // Fenwick & Doyle: owner
const LAWYER = "00000000-0000-4000-8000-0000000005b2"; // attorney, who sends the form
const LEAD = "00000000-0000-4000-8000-0000000005b3"; // attorney, responsible for the client
const STAFF = "00000000-0000-4000-8000-0000000005b4"; // paralegal
const RIVAL = "00000000-0000-4000-8000-0000000005b5"; // another firm's owner

let db: TestPg;
let firm: string;
type Link = { address: string; token: string; expires_at: string };

const client = async (name: string, over: { kind?: string; status?: string; email?: string | null } = {}) =>
  (
    await db.query<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, status, email, responsible_id, created_by) values ($1, $2::public.client_kind, $3, $4::public.client_status, $5, $6, $7) returning id",
      [firm, over.kind ?? "person", name, over.status ?? "lead", over.email ?? null, LEAD, LAWYER],
    )
  ).rows[0]!.id;
/** As the member, and kept (asUser rolls back). */
async function commitAs<T>(who: string, sql: string, params: unknown[]): Promise<T> {
  let row!: T;
  await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    row = (await tx.query<T>(sql, params)).rows[0]!;
  });
  return row;
}
const send = async (id: string, who = LAWYER) => (await commitAs<{ l: Link }>(who, "select public.send_intake_form($1) as l", [id])).l;
const open = async (token: string, address = "fenwick-doyle") => (await db.query<{ l: unknown }>("select public.intake_link($1, $2) as l", [address, token])).rows[0]!.l;
const answer = async (token: string, over: { id?: string; summary?: string; others?: string[]; address?: string } = {}) =>
  (
    await db.query<{ t: string | null }>("select public.answer_intake_link($1, $2, $3, $4, $5) as t", [
      over.address ?? "fenwick-doyle",
      token,
      over.id ?? randomUUID(),
      over.summary ?? "The heat has been off since December.",
      over.others ?? [],
    ])
  ).rows[0]!.t;
const inquiries = async (id: string) =>
  (await db.query<Record<string, unknown>>("select name, email, summary, other_parties, possible_conflict, matches_client, source, sent_by, review from public.intake_inquiries where client_id = $1", [id])).rows;

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [[OWNER, "owner"], [LAWYER, "lawyer"], [LEAD, "lead"], [STAFF, "staff"]] as const) await createUser(db, id, `${email}@fenwickdoyle.example`);
  await createUser(db, RIVAL, "owner@brooklegal.example");
  firm = (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Fenwick & Doyle', $1, 'UTC') returning id", [OWNER])).rows[0]!.id;
  const rival = (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Brook Legal', $1) returning id", [RIVAL])).rows[0]!.id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [firm, LAWYER, LEAD, STAFF]);
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', 'fenwick-doyle', 'Fenwick & Doyle', $2), ($3, 'published', '#2457f5', 'inter', 'brook-legal', 'Brook Legal', $4)`,
    [firm, OWNER, rival, RIVAL],
  );
}, 120_000);

describe("making a link", () => {
  it("is for whoever could have added the client, and shows the link once", async () => {
    const leah = await client("Leah Brandt");
    const link = await send(leah);
    expect(link.address).toBe("fenwick-doyle");
    expect(link.token).toMatch(/^[0-9a-f]{64}$/);
    expect(Math.round((Date.parse(link.expires_at) - Date.now()) / 86_400_000)).toBe(14);
    expect((await db.query("select 1 from public.intake_links where token_hash = $1", [link.token])).rows).toHaveLength(0);
    await expect(send(leah, STAFF)).rejects.toThrow(/An attorney, an admin or an owner/);
    await expect(send(leah, RIVAL)).rejects.toThrow(/isn't there any more/);
    await expect(asAnon(db, (tx) => tx.query("select public.send_intake_form($1)", [leah]))).rejects.toThrow(/permission denied/);
    const trail = await db.query<{ summary: string }>("select summary from public.audit_events where action = 'client.intake_link_made' and target_id = $1", [leah]);
    expect(trail.rows.map((r) => r.summary)).toEqual(["Made a link to the intake form for Leah Brandt"]);
  });

  it("needs the firm's brand published, and a client that's there", async () => {
    const omar = await client("Omar Pell");
    await db.query("update public.brand_kits set stage = 'draft' where workspace_id = $1", [firm]);
    try {
      await expect(send(omar)).rejects.toThrow(/Publish your firm's brand first/);
    } finally {
      await db.query("update public.brand_kits set stage = 'published' where workspace_id = $1", [firm]);
    }
    await db.query("update public.clients set deleted_at = now() where id = $1", [omar]);
    await expect(send(omar)).rejects.toThrow(/isn't there any more/);
  });

  it("is seen by whoever reads the client, without its hash, and written by nobody", async () => {
    const pia = await client("Pia Quist");
    await send(pia);
    const seen = (who: string) => asUser(db, who, (tx) => tx.query("select sent_by, expires_at, answered_at from public.intake_links where client_id = $1", [pia]));
    expect((await seen(STAFF)).rows).toHaveLength(1);
    expect((await seen(RIVAL)).rows).toHaveLength(0);
    await expect(asUser(db, OWNER, (tx) => tx.query("select token_hash from public.intake_links"))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, OWNER, (tx) => tx.query("delete from public.intake_links"))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, OWNER, (tx) => tx.query("update public.intake_links set expires_at = now()"))).rejects.toThrow(/permission denied/);
  });

  it("keeps the ten newest", async () => {
    const quinn = await client("Quinn Rowe");
    const first = await send(quinn);
    for (let i = 0; i < 10; i++) await send(quinn);
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.intake_links where client_id = $1", [quinn])).rows[0]!.n).toBe(10);
    expect(await open(first.token)).toBeNull();
  });
});

describe("opening one", () => {
  it("says who it's for at the firm's address, and nothing anywhere else, once it has run out, or for a deleted client", async () => {
    const rosa = await client("Rosa Stein", { status: "client" });
    const { token } = await send(rosa);
    expect(await open(token)).toEqual({ answered: false, name: "Rosa Stein", kind: "person", lead: false, form: null });
    expect(await open(token, "brook-legal")).toBeNull();
    expect(await open("0".repeat(64))).toBeNull();
    await db.query("update public.clients set deleted_at = now() where id = $1", [rosa]);
    expect(await open(token)).toBeNull();
    await expect(answer(token)).rejects.toThrow(/opens nothing/);
    await db.query("update public.clients set deleted_at = null where id = $1", [rosa]);
    await db.query("update public.intake_links set expires_at = now() where client_id = $1", [rosa]);
    expect(await open(token)).toBeNull();
    await expect(answer(token)).rejects.toThrow(/opens nothing/);
  });

  it("is the server's alone to do", async () => {
    const { token } = await send(await client("Sam Toll"));
    await expect(asUser(db, STAFF, (tx) => tx.query("select public.intake_link('fenwick-doyle', $1)", [token]))).rejects.toThrow(/only the server/);
    await expect(asUser(db, STAFF, (tx) => tx.query("select public.answer_intake_link('fenwick-doyle', $1, gen_random_uuid(), 'x', '{}')", [token]))).rejects.toThrow(/only the server/);
  });
});

describe("answering", () => {
  it("puts what they wrote beside that client, never on a new lead, and searches every name but their own", async () => {
    const tara = await client("Tara Ulm", { email: "tara@example.com" });
    await client("Brightwater Apartments LLC", { kind: "organization", status: "client" });
    const before = (await db.query<{ n: number }>("select count(*)::int as n from public.clients")).rows[0]!.n;
    const { token } = await send(tara);
    expect(await answer(token, { others: ["Brightwater Apartments LLC", " ", "Tom Ulm"] })).toMatch(/^[0-9a-f]{64}$/);
    expect(await inquiries(tara)).toEqual([
      {
        name: "Tara Ulm",
        email: "tara@example.com",
        summary: "The heat has been off since December.",
        other_parties: ["Brightwater Apartments LLC", "Tom Ulm"],
        possible_conflict: true,
        matches_client: false,
        source: "sent",
        sent_by: LAWYER,
        review: "pending",
      },
    ]);
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.clients")).rows[0]!.n).toBe(before);

    // Nobody else involved: they aren't a match for themselves.
    const vera = await client("Vera Wynn");
    await answer((await send(vera)).token);
    expect((await inquiries(vera))[0]).toMatchObject({ possible_conflict: false });
  });

  it("is once: the same answer sent again is taken quietly, another is refused, and every link they had closes", async () => {
    const xavi = await client("Xavi Yates");
    const [one, two] = [await send(xavi), await send(xavi)];
    const id = randomUUID();
    expect(await answer(one.token, { id })).not.toBeNull();
    expect(await answer(one.token, { id })).toBeNull();
    await expect(answer(one.token)).rejects.toThrow(/has been answered/);
    await expect(answer(two.token)).rejects.toThrow(/has been answered/);
    expect(await open(two.token)).toEqual({ answered: true });
    expect(await inquiries(xavi)).toHaveLength(1);
    // The firm can ask again.
    await answer((await send(xavi)).token, { summary: "And the lease is up in March." });
    expect(await inquiries(xavi)).toHaveLength(2);
  });

  it("refuses an empty answer, one too long, and more than ten names", async () => {
    const { token } = await send(await client("Zoe Abbot"));
    await expect(answer(token, { summary: "  " })).rejects.toThrow(/what it is about/);
    await expect(answer(token, { summary: "x".repeat(4001) })).rejects.toThrow(/what it is about/);
    await expect(answer(token, { others: Array.from({ length: 11 }, (_, i) => `Person ${i}`) })).rejects.toThrow(/at most ten/);
  });

  it("tells whoever sent it and the client's responsible attorney, and nobody else", async () => {
    const abe = await client("Abe Birch");
    await answer((await send(abe)).token);
    const told = await db.query<{ user_id: string }>("select user_id from public.notifications where kind = 'inquiry' and record_id = $1 order by user_id", [abe]);
    expect(told.rows.map((r) => r.user_id)).toEqual([LAWYER, LEAD]);
  });

  it("still opens for the client that's kept when two are merged", async () => {
    const [keep, gone] = [await client("Cleo Dane"), await client("Cleo Dane (2)")];
    const { token } = await send(gone);
    await commitAs(OWNER, "select public.merge_records('client', $1, $2)", [keep, gone]);
    expect(await open(token)).toMatchObject({ name: "Cleo Dane" });
    await answer(token);
    expect(await inquiries(keep)).toHaveLength(1);
  });
});
