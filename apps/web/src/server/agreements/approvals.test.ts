import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  memberOf,
  openLocalDb,
  SEED,
  SEED_AGREEMENTS,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Approval before sending, end to end through the actions the page and the chat share: the seeded engagement
 * letter Priya asked Dana to approve, where it stands for each of them, the notices, Send held back, and sending
 * once it's approved. Against a local Postgres with the real migrations.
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
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Vitest browser" }),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const { runAgreementAction } = await import("./run");
const { inbox } = await import("@/server/notifications");
type Detail = import("./queries").AgreementDetail;

const DRAFT = SEED_AGREEMENTS.engagementDraft;
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const detail = async (id: string) =>
  ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-approvals-"));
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
});

describe("approval before sending", () => {
  it("holds the seeded draft for Dana's approval, and sends it once she approves it", async () => {
    as("dana");
    const mine = await detail(DRAFT);
    expect(mine.approval).toMatchObject({
      status: "pending",
      requested_by: priya,
      requested_by_name: "Priya Natarajan",
      approver_id: dana,
      approver_name: "Dana Okafor",
      note: "Scope and rates match what Jordan agreed on Thursday's call. OK to send?",
      mine: true,
      can_withdraw: true,
      current: false,
    });
    expect(mine.approval.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // She's told, in her notices, and the notice opens the agreement.
    expect((await inbox({ unread: true })).find((n) => n.kind === "approval")).toMatchObject({
      actorName: "Priya Natarajan",
      approval: { title: "Engagement letter · Bellhaven lease renewal", outcome: "asked" },
      href: `/agreements/${DRAFT}`,
    });
    // On her list it's hers ("Your approval"), and it counts as her turn.
    type Listed = {
      data: { agreements: { id: string; my_turn: boolean; approval_hold: string | null }[] };
    };
    const turn = (await runAgreementAction("list_agreements", {
      owner: "turn",
      limit: 50,
    })) as Listed;
    expect(turn.data.agreements.find((x) => x.id === DRAFT)).toMatchObject({
      my_turn: true,
      approval_hold: "mine",
    });
    // Asking again, or sending, waits on her answer.
    expect(await runAgreementAction("send_agreement", { agreement_id: DRAFT })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "Waiting for Dana Okafor to approve it before it's sent.",
    });

    // Priya sees who it waits on, and could ask only Dana: the lease renewal is a team matter Sam isn't on. She
    // can't decide it.
    as("priya");
    expect((await detail(DRAFT)).approval).toMatchObject({
      status: "pending",
      mine: false,
      can_withdraw: true,
    });
    expect((await detail(DRAFT)).approvers.map((p) => p.name)).toEqual(["Dana Okafor"]);
    const hers = (await runAgreementAction("list_agreements", { limit: 50 })) as Listed;
    expect(hers.data.agreements.find((x) => x.id === DRAFT)).toMatchObject({
      my_turn: false,
      approval_hold: "pending",
    });
    expect(
      await runAgreementAction("decide_agreement_approval", { agreement_id: DRAFT, approve: true }),
    ).toMatchObject({
      ok: false,
      error: "conflict",
      message: "Dana Okafor was asked to approve it, not you.",
    });
    // From the chat, deciding is only ever a proposal for the lawyer to confirm.
    expect(
      await runAgreementAction(
        "decide_agreement_approval",
        { agreement_id: DRAFT, approve: true },
        "chat",
      ),
    ).toMatchObject({
      ok: false,
      error: "approval_required",
    });
    // Sam can't see it at all, so there's nothing for him to withdraw.
    as("sam");
    expect(
      await runAgreementAction("withdraw_agreement_approval", { agreement_id: DRAFT }),
    ).toMatchObject({ ok: false, error: "not_found" });

    // Dana approves what she read (the chat would propose it; the page runs it as hers).
    as("dana");
    const { agreementAction } = await import("@/app/(paper)/(app)/agreements/actions");
    expect(
      await agreementAction("decide_agreement_approval", {
        agreement_id: DRAFT,
        approve: true,
        fingerprint: "0".repeat(64),
      }),
    ).toMatchObject({
      ok: false,
      error: "conflict",
      message: "It changed while you were reading it: have another look first.",
    });
    expect(
      await agreementAction("decide_agreement_approval", {
        agreement_id: DRAFT,
        approve: true,
        fingerprint: mine.approval.fingerprint!,
      }),
    ).toMatchObject({
      ok: true,
      data: { status: "approved", fingerprint: mine.approval.fingerprint },
    });
    expect((await detail(DRAFT)).approval).toMatchObject({
      status: "approved",
      current: true,
      mine: false,
    });
    const after = (await runAgreementAction("list_agreements", {
      owner: "turn",
      limit: 50,
    })) as Listed;
    expect(after.data.agreements.map((x) => x.id)).not.toContain(DRAFT);
    expect(
      (await detail(DRAFT)).events
        .filter((e) => e.kind.startsWith("approval_"))
        .map((e) => [e.kind, e.actor_label]),
    ).toEqual([
      ["approval_requested", "Priya Natarajan"],
      ["approval_given", "Dana Okafor"],
    ]);

    as("priya");
    expect((await inbox({ unread: true })).find((n) => n.kind === "approval")).toMatchObject({
      actorName: "Dana Okafor",
      approval: { outcome: "approved" },
    });

    as("dana");
    const sent = await agreementAction("send_agreement", { agreement_id: DRAFT });
    expect(sent).toMatchObject({ ok: true, data: { status: "sent" } });
  });
});
