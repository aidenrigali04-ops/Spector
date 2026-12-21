import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// Phase 3, Slice 1: the public intake form. Two synthetic firms; every name and address is invented.
const OWNER = "00000000-0000-4000-8000-0000000003a1"; // Fenwick & Doyle: owner
const TEAM = "00000000-0000-4000-8000-0000000003a2"; // attorney on the walled matter's team
const OTHER = "00000000-0000-4000-8000-0000000003a3"; // attorney, not on the team
const RIVAL = "00000000-0000-4000-8000-0000000003a4"; // Brook Legal: owner

const WALLED_CLIENT = "00000000-0000-4000-8000-0000000003c1";
const OPEN_CLIENT = "00000000-0000-4000-8000-0000000003c2";

let db: TestPg;
let firm: string;
let rival: string;

const SUBMIT = "select public.submit_intake($1, $2, $3, $4, $5, $6, $7, $8)";

interface Sent {
  address?: string;
  id?: string;
  kind?: "person" | "organization";
  name: string;
  email?: string | null;
  phone?: string | null;
  summary?: string;
  parties?: string[];
}

/** Sends an inquiry as the app's server connection does, and returns its id. */
async function submit(s: Sent, q: Pick<TestTx, "query"> = db): Promise<string> {
  const id = s.id ?? randomUUID();
  await q.query(SUBMIT, [
    s.address ?? "fenwick-doyle",
    id,
    s.kind ?? "person",
    s.name,
    s.email === undefined ? "someone@example.com" : s.email,
    s.phone ?? null,
    s.summary ?? "My landlord kept my deposit.",
    s.parties ?? [],
  ]);
  return id;
}

async function inquiry(id: string) {
  return (
    await db.query<{ client_id: string; possible_conflict: boolean; matches_client: boolean; review: string; other_parties: string[] }>(
      "select * from public.intake_inquiries where id = $1",
      [id],
    )
  ).rows[0]!;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, OWNER, "owner@fenwickdoyle.example");
  await createUser(db, TEAM, "team@fenwickdoyle.example");
  await createUser(db, OTHER, "other@fenwickdoyle.example");
  await createUser(db, RIVAL, "owner@brooklegal.example");
  const ws = async (owner: string, name: string) =>
    (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', $2, $1) returning id", [owner, name]))
      .rows[0]!.id;
  firm = await ws(OWNER, "Fenwick & Doyle");
  rival = await ws(RIVAL, "Brook Legal");
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [
    firm,
    TEAM,
    OTHER,
  ]);
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', 'fenwick-doyle', 'Fenwick & Doyle', $2),
            ($3, 'draft', '#0f766e', 'inter', 'brook-legal', 'Brook Legal', $4)`,
    [firm, OWNER, rival, RIVAL],
  );
  // A client the whole firm sees, and one whose only matter is walled to TEAM.
  await db.query(
    `insert into public.clients (id, workspace_id, kind, name, status, created_by)
     values ($1, $3, 'person', 'Marla Quince', 'client', $4), ($2, $3, 'organization', 'Silent Harbor Ltd', 'client', $5)`,
    [OPEN_CLIENT, WALLED_CLIENT, firm, OWNER, TEAM],
  );
  await db.query(
    "insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Harbor sale', 'walled', $3)",
    [firm, WALLED_CLIENT, TEAM],
  );
}, 120_000);

describe("the public form", () => {
  it("opens only at a published portal address, with the firm's brand", async () => {
    const form = (await db.query<{ f: { firm: string; color: string; font: string } | null }>("select public.intake_form($1) as f", ["fenwick-doyle"]))
      .rows[0]!.f;
    expect(form).toMatchObject({ firm: "Fenwick & Doyle", color: "#2457f5", font: "inter" });
    // A draft address isn't published; an unknown one is nothing.
    for (const address of ["brook-legal", "nobody-here"]) {
      expect((await db.query("select public.intake_form($1) as f", [address])).rows[0]).toEqual({ f: null });
    }
    await expect(submit({ address: "brook-legal", name: "Ada Park" })).rejects.toThrow(/no intake form/);
  });

  it("refuses members and visitors: only the server sends an inquiry", async () => {
    await expect(asUser(db, OTHER, (tx) => tx.query("select public.intake_form('fenwick-doyle')"))).rejects.toThrow(/only the server/);
    await expect(asUser(db, OTHER, (tx) => submit({ name: "Ada Park" }, tx))).rejects.toThrow(/only the server/);
    await expect(asAnon(db, (tx) => submit({ name: "Ada Park" }, tx))).rejects.toThrow(/permission denied/);
  });

  it("creates a new lead in the firm, once for each inquiry", async () => {
    const id = randomUUID();
    await submit({ id, name: "Theo Barnes", phone: "555-0142", email: null, parties: ["Granite Lettings", " "] });
    await submit({ id, name: "Theo Barnes", phone: "555-0142", email: null });
    const row = await inquiry(id);
    expect(row.other_parties).toEqual(["Granite Lettings"]);
    const leads = await db.query<{ status: string; source: string; workspace_id: string }>(
      "select status, source, workspace_id from public.clients where name = 'Theo Barnes'",
    );
    expect(leads.rows).toEqual([{ status: "lead", source: "Intake form", workspace_id: firm }]);
    expect(row.possible_conflict).toBe(false);
    const trail = await db.query<{ action: string }>("select action from public.audit_events where client_id = $1 order by at, id", [row.client_id]);
    expect(trail.rows.map((r) => r.action)).toContain("client.inquiry_received");
  });

  it("needs a name, what it's about, and a way to reach them", async () => {
    await expect(submit({ name: "  " })).rejects.toThrow(/needed/);
    await expect(submit({ name: "Ada Park", summary: "" })).rejects.toThrow(/needed/);
    await expect(submit({ name: "Ada Park", email: null })).rejects.toThrow(/needed/);
  });

  it("flags an inquiry that matches a client, and never merges it", async () => {
    const id = await submit({ name: "Marla Quince", email: "marla@example.com" });
    const row = await inquiry(id);
    expect(row).toMatchObject({ possible_conflict: true, matches_client: true, review: "pending" });
    expect(row.client_id).not.toBe(OPEN_CLIENT);
    // Names are the firm's own, so the new lead's says where it came from; the client is untouched.
    const lead = await db.query<{ name: string; status: string }>("select name, status from public.clients where id = $1", [row.client_id]);
    expect(lead.rows[0]).toEqual({ name: "Marla Quince (web inquiry)", status: "lead" });
    const again = await inquiry(await submit({ name: "Marla Quince", email: "marla@example.com" }));
    const second = await db.query<{ name: string }>("select name from public.clients where id = $1", [again.client_id]);
    expect(second.rows[0]!.name).toBe("Marla Quince (web inquiry 2)");
    const original = await db.query("select status, email from public.clients where id = $1", [OPEN_CLIENT]);
    expect(original.rows[0]).toEqual({ status: "client", email: null });
  });

  it("searches the other people named too", async () => {
    const row = await inquiry(await submit({ name: "Iris Vale", parties: ["Silent Harbor"] }));
    expect(row).toMatchObject({ possible_conflict: true, matches_client: true });
  });
});

describe("staff review", () => {
  it("is read under the lead's walls, never by another firm", async () => {
    const id = await submit({ name: "June Ferris" });
    const seen = (user: string) => asUser(db, user, (tx) => tx.query("select id from public.intake_inquiries where id = $1", [id]));
    expect((await seen(OTHER)).rows).toHaveLength(1);
    expect((await seen(RIVAL)).rows).toHaveLength(0);
    // Members can't write an inquiry except its review.
    await expect(asUser(db, OTHER, (tx) => tx.query("update public.intake_inquiries set summary = 'x' where id = $1", [id]))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("shows each reader only the matches they may see, and counts the rest", async () => {
    const id = await submit({ name: "Quince Harbor", parties: [] });
    const look = (user: string) =>
      asUser(db, user, async (tx) => ({
        hits: (await tx.query<{ record_id: string; query: string }>("select * from public.intake_conflicts($1)", [id])).rows,
        hidden: (await tx.query<{ n: number }>("select public.intake_hidden_hits($1) as n", [id])).rows[0]!.n,
      }));
    // Other tests' leads match "Quince" too; these two clients are the ones that matter here.
    const team = await look(TEAM);
    expect(team.hits.map((h) => h.record_id)).toEqual(expect.arrayContaining([OPEN_CLIENT, WALLED_CLIENT]));
    expect(team.hidden).toBe(0);
    const other = await look(OTHER);
    expect(other.hits.map((h) => h.record_id)).toContain(OPEN_CLIENT);
    expect(other.hits.map((h) => h.record_id)).not.toContain(WALLED_CLIENT);
    expect(other.hits).toHaveLength(team.hits.length - 1);
    expect(other.hidden).toBe(1);
    // Its own lead is never a match for itself.
    expect(team.hits.map((h) => h.record_id)).not.toContain((await inquiry(id)).client_id);
    expect((await look(RIVAL)).hidden).toBeNull();
  });

  it("lets only someone who sees every match say there's no conflict", async () => {
    const id = await submit({ name: "Silent Harbor Ltd" });
    const review = (user: string, to: string) =>
      asUser(db, user, async (tx) => {
        await tx.query("update public.intake_inquiries set review = $2 where id = $1", [id, to]);
        return (await tx.query<{ review: string; reviewed_by: string }>("select review, reviewed_by from public.intake_inquiries where id = $1", [id]))
          .rows[0];
      });
    await expect(review(OTHER, "clear")).rejects.toThrow(/can see everything/);
    expect(await review(OTHER, "conflict")).toEqual({ review: "conflict", reviewed_by: OTHER });
    expect(await review(TEAM, "clear")).toEqual({ review: "clear", reviewed_by: TEAM });
    await expect(
      asUser(db, TEAM, async (tx) => {
        await tx.query("update public.intake_inquiries set review = 'conflict' where id = $1", [id]);
        await tx.query("update public.intake_inquiries set review = 'pending' where id = $1", [id]);
      }),
    ).rejects.toThrow(/answered clear or conflict/);
  });

  it("writes each review on the lead's trail", async () => {
    const id = await submit({ name: "Nell Ashby" });
    const actions = await asUser(db, OTHER, async (tx) => {
      await tx.query("update public.intake_inquiries set review = 'clear' where id = $1", [id]);
      return (
        await tx.query<{ action: string }>(
          "select action from public.audit_events where target_id = (select client_id::text from public.intake_inquiries where id = $1)",
          [id],
        )
      ).rows.map((r) => r.action);
    });
    expect(actions).toContain("client.inquiry_cleared");
  });
});

describe("a busy form", () => {
  it("takes at most thirty inquiries an hour for a firm", async () => {
    const already = Number((await db.query<{ n: string }>("select count(*) as n from public.intake_inquiries where workspace_id = $1", [firm])).rows[0]!.n);
    await db.query("begin");
    try {
      for (let i = already; i < 30; i++) await submit({ name: `Visitor ${i}` });
      await expect(submit({ name: "One too many" })).rejects.toThrow(/too many/);
    } finally {
      await db.query("rollback");
    }
  });
});
