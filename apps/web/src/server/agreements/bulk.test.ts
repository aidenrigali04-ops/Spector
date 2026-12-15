import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BulkDraft } from "./bulk";

/**
 * Bulk send's first step (Agreements, slice 9): one template, a draft for each client picked, each filled from its
 * own record, all or none, with what still stops each being sent. The seeded firm has two clients, Bellhaven and
 * Ridgeway; Priya is walled off from Ridgeway's only matter, so Ridgeway isn't hers to see.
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

const { runAgreementAction } = await import("./run");

const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
const { bellhaven, ridgeway } = SEED.clients;
let dir: string;
let dana: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-bulk-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

const drafts = async () => {
  member = dana;
  const r = (await runAgreementAction("list_agreements", { status: "draft", limit: 50 })) as { data: { counts: { draft: number } } };
  return r.data.counts.draft;
};

describe("one template to several clients", () => {
  it("makes a draft for each, filled from its own record, and says what each still needs", async () => {
    const before = await drafts();
    member = dana;
    const r = await runAgreementAction("create_agreements_for_clients", { template_id: ENGAGEMENT, client_ids: [ridgeway, bellhaven, bellhaven.toUpperCase()] });
    expect(r.ok).toBe(true);
    const made = (r as { data: { agreements: BulkDraft[] } }).data.agreements;
    // Once each, in the order picked.
    expect(made.map((d) => d.client_name)).toEqual(["Ridgeway Holdings LLC", "Bellhaven Marine Supply Inc."]);
    expect(made.map((d) => d.title)).toEqual(["Engagement letter · Ridgeway Holdings LLC", "Engagement letter · Bellhaven Marine Supply Inc."]);
    for (const d of made) {
      const got = (await runAgreementAction("get_agreement", { agreement_id: d.agreement_id })) as {
        data: { status: string; client_id: string; variables: Record<string, string> };
      };
      expect(got.data).toMatchObject({ status: "draft", client_id: d.client_id });
      expect(got.data.variables["Client.Name"]).toBe(d.client_name);
      // The engagement letter asks for its scope and fees, which no record knows.
      expect(d.problems).toContain("Engagement.Scope is empty.");
    }
    expect(made[1]!.client_signer).toBe("Marcus Hale");
    expect(await drafts()).toBe(before + 2);
  });

  it("refuses the lot, making nothing, when one client isn't the member's to see", async () => {
    const before = await drafts();
    member = priya;
    const r = await runAgreementAction("create_agreements_for_clients", { template_id: ENGAGEMENT, client_ids: [bellhaven, ridgeway] });
    expect(r).toMatchObject({
      ok: false,
      error: "not_found",
      message: "One of those clients can't be found (removed, or behind a matter's wall), so nothing was made.",
    });
    expect(await drafts()).toBe(before);
  });

  it("keeps nothing when one fails partway: the drafts already made go back with it", async () => {
    // A stand-in for a failure the pre-check can't see: the database refuses Ridgeway's draft, made second.
    await db.asServer(async (q) => {
      await q.query(`create function public.test_refuse_ridgeway() returns trigger language plpgsql as $$
        begin
          if new.client_id = '${ridgeway}' then raise exception 'refused for the test'; end if;
          return new;
        end $$`);
      await q.query(
        "create trigger test_refuse_ridgeway before insert on public.agreements for each row execute function public.test_refuse_ridgeway()",
      );
    });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const before = await drafts();
      member = dana;
      const r = await runAgreementAction("create_agreements_for_clients", { template_id: ENGAGEMENT, client_ids: [bellhaven, ridgeway] });
      expect(r).toMatchObject({ ok: false, error: "failed" });
      // Bellhaven's draft was made first, and went back with Ridgeway's.
      expect(await drafts()).toBe(before);
    } finally {
      quiet.mockRestore();
      await db.asServer(async (q) => {
        await q.query("drop trigger test_refuse_ridgeway on public.agreements");
        await q.query("drop function public.test_refuse_ridgeway()");
      });
    }
  });

  it("takes at most 25 at once", async () => {
    member = dana;
    const many = Array.from({ length: 26 }, (_, i) => `5eed0000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(await runAgreementAction("create_agreements_for_clients", { template_id: ENGAGEMENT, client_ids: many })).toMatchObject({ ok: false, error: "invalid" });
  });
});
