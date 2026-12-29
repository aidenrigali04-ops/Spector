import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fieldsIn, fieldsToFill, type SigningValues } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * After an engagement is signed (Agreements, slice 27), through the reads and actions the screens use, on the seeded
 * firm: the matter's checklist, the intake queue and the firm's settings. The database's own rules (one per sending,
 * tasks linked by key, who's on the matter, holds, walls) are in packages/db/test/engagement-onboarding.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => member,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// What runs once the answer is out: here, straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (then: () => unknown) => void then() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Test browser", "x-forwarded-for": "203.0.113.7" }),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const { asViewer } = await import("@/server/sql");
const { agreementAction } = await import("@/app/(paper)/(app)/agreements/actions");
const { finishSigning, declineSigning } = await import("@/app/(paper)/(sign)/sign/[token]/actions");
const { signingView } = await import("./signing");
const { recordAgreements } = await import("./record");
const { filedEngagement, intakeQueue, onboardingSettingsOn } = await import("./onboarding");
const actions = await import("@/app/(paper)/(app)/agreements/onboarding-actions");
type Detail = import("./queries").AgreementDetail;

/** Spector's starter engagement letter. */
const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const settings = () => asViewer((q, v) => onboardingSettingsOn(q, v));
const onboardingOn = async (matter: string) => (await recordAgreements("matter", matter)).onboarding!;
const act = async <T>(name: Parameters<typeof agreementAction>[0], input: unknown): Promise<T> => {
  const r = await agreementAction(name, input);
  if (!r.ok) throw new Error(`${name}: ${r.message}`);
  return r.data as T;
};

/** A new matter for Bellhaven in intake, led by Sam, without its practice area and fee terms. */
let made = 0;
async function newMatter(): Promise<string> {
  made += 1;
  const r = await db.asServer((q) =>
    q.query<{ id: string }>(
      `insert into public.matters (workspace_id, client_id, number, name, status, lead_id, created_by, access)
       values ($1, $2, $3, $4, 'intake', $5, $5, 'open') returning id`,
      [SEED.firmId, SEED.clients.bellhaven, `9000.${made}`, `New work ${made}`, SEED.people.sam],
    ),
  );
  return r.rows[0]!.id;
}

/** Sam's engagement letter for Bellhaven, sent with the client signing first: the client's link. */
async function sentLetter(matter: string | null): Promise<{ id: string; token: string }> {
  as("sam");
  const { agreement_id: id } = await act<{ agreement_id: string }>("create_agreement", {
    template_id: ENGAGEMENT,
    client_id: SEED.clients.bellhaven,
    ...(matter ? { matter_id: matter } : {}),
  });
  const { missing } = await act<Detail>("get_agreement", { agreement_id: id });
  await act("set_agreement_variables", {
    agreement_id: id,
    values: Object.fromEntries(missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])),
  });
  const sent = await act<{ sign_path: string }>("send_agreement", { agreement_id: id, sign_first: true });
  await sign(sent.sign_path, "firm", "Sam Reyes");
  as("sam");
  const { outbox } = await act<Detail>("get_agreement", { agreement_id: id });
  return { id, token: outbox.find((m) => m.kind === "request" && m.to_name === "Marcus Hale")!.link_path! };
}

async function sign(path: string, roleKey: string, name: string): Promise<void> {
  const token = path.replace("/sign/", "");
  const view = await signingView(token);
  const values: SigningValues = {};
  for (const f of fieldsToFill(fieldsIn(view!.agreement.content), roleKey)) {
    values[f.id] = f.kind === "signature" || f.kind === "initials" ? { method: "typed", text: name } : f.kind === "checkbox" ? "true" : "Answer";
  }
  expect(await finishSigning(token, values, true)).toMatchObject({ ok: true });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-onboarding-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a matter whose engagement is signed", () => {
  it("shows its checklist, refuses to open before conflicts and people are settled, then opens", async () => {
    const matter = await newMatter();
    const { id, token } = await sentLetter(matter);
    expect(await onboardingOn(matter)).toEqual({ onboardings: [], followUps: [] });
    await sign(token, "client", "Marcus Hale");

    as("sam");
    const [o] = (await onboardingOn(matter)).onboardings;
    expect(o).toMatchObject({ status: "open", opens: true, agreement: { id }, intakeOwner: "Sam Reyes", canConfirm: true, conflictsCleared: false });
    expect(o!.steps.map((s) => [s.kind, s.person, s.done])).toEqual([
      ["conflicts", null, false],
      ["staff", "Sam Reyes", false],
      ["task", "Sam Reyes", false],
      ["task", "Sam Reyes", false],
      ["stage", null, false],
    ]);
    expect(o!.steps.find((s) => s.key === "kickoff-call")!.due).toMatch(/^[A-Z][a-z]{2} \d/);

    expect(await actions.openOnboardedMatter(o!.id)).toEqual({ ok: false, message: "Clear the matter's conflicts before it opens." });
    await db.asServer((q) => q.query("update public.matters set conflicts_checked_at = now(), conflicts_status = 'cleared' where id = $1", [matter]));
    expect(await actions.openOnboardedMatter(o!.id)).toEqual({ ok: false, message: "Confirm each person on the matter before it opens." });

    // Priya reads it on an open matter, and can't confirm it.
    as("priya");
    expect((await onboardingOn(matter)).onboardings[0]!.canConfirm).toBe(false);
    const staff = o!.steps.find((s) => s.kind === "staff")!;
    expect(staff).toMatchObject({ id: SEED.people.sam, title: "Lead on the matter" });
    expect(await actions.confirmOnboardingStaff(o!.id, staff.id)).toEqual({ ok: false, message: "Only the intake owner confirms an onboarding." });

    as("sam");
    expect(await actions.confirmOnboardingStaff(o!.id, staff.id)).toEqual({ ok: true });
    // The Open stage asks for what a matter opens with, as the board does. Sam leads the team, so he's asked to fill it in.
    const { rows: at } = await db.asServer((q) => q.query<{ id: string }>("select intake_stage_id as id from public.matters where id = $1", [matter]));
    expect(await actions.openOnboardedMatter(o!.id)).toEqual({
      ok: false,
      needs: { missing: ["practice_area", "fee_terms"], stage: { id: expect.any(String), name: "Open" }, expected: at[0]!.id },
    });
    await db.asServer((q) => q.query("update public.matters set practice_area = 'Commercial', fee_terms = 'hourly' where id = $1", [matter]));
    expect(await actions.openOnboardedMatter(o!.id)).toEqual({ ok: true });
    const after = (await onboardingOn(matter)).onboardings[0]!;
    expect(after).toMatchObject({ status: "active", opens: false, conflictsCleared: true });
    expect(after.steps.filter((s) => s.kind === "staff").map((s) => [s.person, s.title, s.done])).toEqual([["Sam Reyes", "Lead on the matter", true]]);
    const { rows } = await db.asServer((q) => q.query<{ status: string }>("select status from public.matters where id = $1", [matter]));
    expect(rows[0]!.status).toBe("open");
  });

  it("isn't asked for once its matter is closed", async () => {
    const matter = await newMatter();
    const { token } = await sentLetter(matter);
    await sign(token, "client", "Marcus Hale");
    as("sam");
    expect((await onboardingOn(matter)).onboardings).toHaveLength(1);
    const moved = (status: string) => db.asServer((q) => q.query("update public.matters set status = $2::public.matter_status where id = $1", [matter, status]));
    await moved("closed");
    expect((await onboardingOn(matter)).onboardings).toEqual([]);
    await moved("intake");
    expect((await onboardingOn(matter)).onboardings).toHaveLength(1);
  });

  it("tells an intake owner who can't change the matter what it still needs", async () => {
    const matter = await newMatter();
    const { token } = await sentLetter(matter);
    await sign(token, "client", "Marcus Hale");
    // Sam still leads it, but no longer its team: he confirms it, and couldn't fill it in.
    await db.asServer(async (q) => {
      await q.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'lead', $3)", [matter, SEED.firmId, SEED.people.dana]);
      await q.query("update public.matter_team set role = 'member' where matter_id = $1 and user_id = $2", [matter, SEED.people.sam]);
      await q.query("update public.matters set conflicts_checked_at = now(), conflicts_status = 'cleared' where id = $1", [matter]);
    });
    as("sam");
    const [o] = (await onboardingOn(matter)).onboardings;
    expect(o!.steps.filter((s) => s.kind === "staff").map((s) => [s.person, s.title])).toEqual([["Sam Reyes", "Lead on the matter"], ["Dana Okafor", "On the matter's team"]]);
    for (const s of o!.steps.filter((s) => s.kind === "staff")) expect(await actions.confirmOnboardingStaff(o!.id, s.id)).toEqual({ ok: true });
    expect(await actions.openOnboardedMatter(o!.id)).toEqual({
      ok: false,
      message: "The matter needs its practice area and fee terms before it opens. Whoever manages the matter fills that in.",
    });
  });

  it("says who follows up when the client declines, until that's done", async () => {
    const matter = await newMatter();
    const { id, token } = await sentLetter(matter);
    expect(await declineSigning(token.replace("/sign/", ""), "Going another way.")).toMatchObject({ ok: true });
    as("sam");
    const { onboardings, followUps } = await onboardingOn(matter);
    expect(onboardings).toEqual([]);
    expect(followUps).toEqual([expect.objectContaining({ outcome: "declined", agreement: expect.objectContaining({ id }), person: "Sam Reyes" })]);
    await db.asServer((q) => q.query("update public.tasks set completed_at = now() where matter_id = $1", [matter]));
    expect((await onboardingOn(matter)).followUps).toEqual([]);
  });

  it("a client's record has none", async () => {
    as("dana");
    expect((await recordAgreements("client", SEED.clients.bellhaven)).onboarding).toBeUndefined();
  });
});

describe("the intake queue", () => {
  it("holds an engagement with no matter for whoever wrote it, and the firm's owners and admins, until it's filed", async () => {
    const { id, token } = await sentLetter(null);
    await sign(token, "client", "Marcus Hale");
    as("dana");
    expect((await intakeQueue()).map((o) => [o.agreement.id, o.writtenBy])).toEqual([[id, "Sam Reyes"]]);

    as("sam");
    const closed = await newMatter();
    await db.asServer((q) => q.query("update public.matters set status = 'closed' where id = $1", [closed]));
    const [waiting, ...rest] = await intakeQueue();
    expect(rest).toEqual([]);
    expect(waiting).toMatchObject({ agreement: { id }, writtenBy: null, client: { id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc." } });
    expect(waiting!.matters.map((m) => m.id)).not.toContain(closed);
    // The lease matter is its team's only: Sam isn't offered it.
    expect(waiting!.matters.map((m) => m.id)).toContain(SEED.matters.contractDispute);
    expect(waiting!.matters.map((m) => m.id)).not.toContain(SEED.matters.leaseRenewal);

    expect(await actions.fileSignedEngagement(waiting!.id, SEED.matters.ridgewayAcquisition)).toEqual({
      ok: false,
      message: "Pick one of the client's matters.",
    });
    const matter = await newMatter();
    expect(await actions.fileSignedEngagement(waiting!.id, matter)).toEqual({ ok: true });
    expect(await intakeQueue()).toEqual([]);
    expect((await onboardingOn(matter)).onboardings).toHaveLength(1);
    // The letter is among the matter's signed agreements now.
    expect((await recordAgreements("matter", matter)).signed.map((a) => a.id)).toEqual([id]);

    // On the wrong one? It comes off, and waits again. From a page that's out of date, it doesn't.
    expect(await filedEngagement(id)).toBe(waiting!.id);
    const stale = { ok: false, message: "This engagement isn't on that matter any more. Refresh the page." };
    expect(await actions.takeEngagementOffMatter(waiting!.id, SEED.matters.contractDispute)).toEqual(stale);
    expect(await actions.takeEngagementOffMatter(waiting!.id, matter)).toEqual({ ok: true });
    expect(await actions.takeEngagementOffMatter(waiting!.id, matter)).toEqual(stale);
    expect(await filedEngagement(id)).toBeNull();
    expect((await intakeQueue()).map((o) => o.agreement.id)).toEqual([id]);
    expect((await recordAgreements("matter", matter)).signed).toEqual([]);
    const { rows } = await db.asServer((q) => q.query<{ engagement_status: string }>("select engagement_status from public.matters where id = $1", [matter]));
    expect(rows[0]!.engagement_status).toBe("not_sent");
  });

  it("isn't a paralegal's to file from, though they own intake", async () => {
    as("dana");
    expect(await actions.saveOnboardingSettings({ intakeOwnerId: SEED.people.priya, engagementCategories: ["engagement"] })).toEqual({ ok: true });
    const [waiting] = await intakeQueue();
    const matter = await newMatter();
    as("priya");
    expect(await intakeQueue()).toEqual([]);
    const refused = { ok: false, message: "Only an attorney, an admin or an owner files a signed engagement." };
    expect(await actions.fileSignedEngagement(waiting!.id, matter)).toEqual(refused);
    as("dana");
    expect(await actions.fileSignedEngagement(waiting!.id, matter)).toEqual({ ok: true });
    as("priya");
    expect(await filedEngagement(waiting!.agreement.id)).toBeNull();
    expect(await actions.takeEngagementOffMatter(waiting!.id, matter)).toEqual(refused);
    as("dana");
    expect(await actions.saveOnboardingSettings({ intakeOwnerId: null, engagementCategories: ["engagement"] })).toEqual({ ok: true });
  });
});

describe("the firm's settings", () => {
  const steps = [{ key: null, title: "Send the litigation hold", owner: "lead" as const, due_days: 2 }];

  it("start with Spector's steps, and only owners and admins change them", async () => {
    as("priya");
    expect(await settings()).toMatchObject({ canEdit: false, intakeOwnerId: null, engagementCategories: ["engagement"], checklists: [] });
    expect((await settings()).defaultItems.map((i) => i.key)).toEqual(["open-file", "kickoff-call"]);
    const refused = { ok: false, message: "Only the intake owner or the firm's owners and admins can do that." };
    expect(await actions.saveOnboardingSettings({ intakeOwnerId: null, engagementCategories: [] })).toEqual(refused);
    expect(await actions.saveOnboardingChecklist({ id: null, practiceArea: null, templateId: null, items: steps })).toEqual(refused);
  });

  it("keep a checklist, its keys and its version", async () => {
    as("dana");
    expect(await actions.saveOnboardingSettings({ intakeOwnerId: SEED.people.sam, engagementCategories: ["engagement", "fees"] })).toEqual({ ok: true });
    expect(await settings()).toMatchObject({ canEdit: true, intakeOwnerId: SEED.people.sam, engagementCategories: ["engagement", "fees"] });

    expect(await actions.saveOnboardingChecklist({ id: null, practiceArea: "Litigation", templateId: null, items: steps })).toEqual({ ok: true });
    const [list] = (await settings()).checklists;
    expect(list).toMatchObject({ practiceArea: "Litigation", template: null, version: 1, items: [{ key: "send-the-litigation-hold", due_days: 2 }] });
    expect(await actions.saveOnboardingChecklist({ id: null, practiceArea: "litigation", templateId: null, items: steps })).toEqual({
      ok: false,
      message: "The firm already has a checklist for that practice area and engagement type.",
    });
    // Reworded, a step keeps its key: a matter's task from before is still the same step.
    const reworded = list!.items.map((i) => ({ ...i, title: "Send the hold letter" }));
    expect(await actions.saveOnboardingChecklist({ id: list!.id, practiceArea: "Litigation", templateId: null, items: reworded })).toEqual({ ok: true });
    expect((await settings()).checklists[0]).toMatchObject({ version: 2, items: [{ key: "send-the-litigation-hold", title: "Send the hold letter" }] });

    expect(await actions.saveOnboardingChecklist({ id: null, practiceArea: null, templateId: null, items: [{ ...steps[0]!, title: "  " }] })).toEqual({
      ok: false,
      message: "Give each step a title.",
    });
    expect(await actions.deleteOnboardingChecklist(list!.id)).toEqual({ ok: true });
    expect((await settings()).checklists).toEqual([]);
  });

  it("keep a checklist whose template was deleted, and say so", async () => {
    as("dana");
    const { agreement_id } = await act<{ agreement_id: string }>("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven });
    const { template_id: templateId } = await act<{ template_id: string }>("save_agreement_as_template", {
      agreement_id,
      name: "Hourly engagement letter",
      category: "engagement",
      description: "",
    });
    expect(await actions.saveOnboardingChecklist({ id: null, practiceArea: null, templateId, items: steps })).toEqual({ ok: true });
    expect((await settings()).checklists[0]!.template).toEqual({ id: templateId, name: "Hourly engagement letter", deleted: false });
    await act("delete_agreement_template", { template_id: templateId });
    const [list] = (await settings()).checklists;
    expect(list!.template).toEqual({ id: templateId, name: "Hourly engagement letter", deleted: true });
    // Still theirs to change, for the letters already out.
    expect(await actions.saveOnboardingChecklist({ id: list!.id, practiceArea: null, templateId, items: list!.items })).toEqual({ ok: true });
    expect(await actions.deleteOnboardingChecklist(list!.id)).toEqual({ ok: true });
  });

  it("deleting as someone who can't leaves it there", async () => {
    as("dana");
    await actions.saveOnboardingChecklist({ id: null, practiceArea: null, templateId: null, items: steps });
    const id = (await settings()).checklists[0]!.id;
    as("sam");
    expect(await actions.deleteOnboardingChecklist(id)).toMatchObject({ ok: false });
    expect((await settings()).checklists).toHaveLength(1);
  });
});
