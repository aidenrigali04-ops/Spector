import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { agreementText, DEFAULT_AGREEMENTS_QUERY, fieldsIn, type AgreementActionName, type AgreementsQuery, type PMDoc } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The document desk's reads: what waits on the reader (the same set "Show all" lists), whose agreements are theirs,
 * the first lines drawn on each page, the templates to start from, and a blank agreement. On the seeded firm.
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

const { asViewer } = await import("@/server/sql");
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
const { listAgreementsOn } = await import("./queries");
const { firmHasAgreementsOn, pageLines, previewsOn, templatesToStartOn, waitingOnYouOn } = await import("./desk");

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const list = (over: Partial<AgreementsQuery>) => asViewer((q, v) => listAgreementsOn(q, v, { ...DEFAULT_AGREEMENTS_QUERY, ...over }));
const ids = (r: { agreements: { id: string }[] }) => r.agreements.map((a) => a.id).sort();
const waiting = (limit?: number) => asViewer((q, v) => waitingOnYouOn(q, v, limit));
const act = async (name: AgreementActionName, input: unknown) => {
  const r = await agreementAction(name, input);
  if (!r.ok) throw new Error(r.message);
  return r.data as never;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-desk-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("whose agreements are yours", () => {
  it("is the ones you made, sent or sign, and nobody else's", async () => {
    as("dana");
    const mine = await list({ owner: "me" });
    // Priya made the lease letter; Dana signs it for the firm.
    expect(ids(mine)).toContain(SEED_AGREEMENTS.engagementDraft);
    expect(ids(mine)).toContain(SEED_AGREEMENTS.hourlyViewed);
    expect(ids(mine)).not.toContain(SEED_AGREEMENTS.ndaWalledDraft);
    expect(mine.counts.all).toBe(mine.agreements.length);
    as("priya");
    expect(ids(await list({ owner: "me" }))).toEqual([SEED_AGREEMENTS.engagementDraft]);
  });

  it("searches the matter's name and number too", async () => {
    as("dana");
    const number = (await list({ matter: SEED.matters.leaseRenewal })).agreements[0]!.matter_number!;
    const onLease = [SEED_AGREEMENTS.engagementDraft, SEED_AGREEMENTS.hourlyViewed].sort();
    expect(ids(await list({ q: number }))).toEqual(onLease);
    expect(ids(await list({ q: "LEASE RENEWAL" }))).toEqual(expect.arrayContaining(onLease));
  });
});

describe("waiting on you", () => {
  it("says who asked for an approval and what they said, and counts what Show all lists", async () => {
    as("dana");
    const { items, total } = await waiting();
    expect(items).toEqual([expect.objectContaining({ id: SEED_AGREEMENTS.engagementDraft, why: "approval", asked_by: "Priya Natarajan", note: expect.stringContaining("Scope and rates") })]);
    expect((await list({ owner: "turn" })).counts.all).toBe(total);
    as("priya");
    expect(await waiting()).toEqual({ items: [], total: 0 });
  });

  it("goes back to whoever asked when changes are asked for, with what to change", async () => {
    as("dana");
    const detail = (await act("get_agreement", { agreement_id: SEED_AGREEMENTS.engagementDraft })) as { approval: { fingerprint: string } };
    await act("decide_agreement_approval", {
      agreement_id: SEED_AGREEMENTS.engagementDraft,
      approve: false,
      note: "Use the 2027 rates.",
      fingerprint: detail.approval.fingerprint,
    });
    expect((await waiting()).items.map((a) => a.id)).not.toContain(SEED_AGREEMENTS.engagementDraft);
    as("priya");
    const { items, total } = await waiting();
    expect(items).toEqual([expect.objectContaining({ id: SEED_AGREEMENTS.engagementDraft, why: "changes", asked_by: "Dana Okafor", note: "Use the 2027 rates." })]);
    expect(ids(await list({ owner: "turn" }))).toEqual([SEED_AGREEMENTS.engagementDraft]);
    expect(total).toBe(1);
  });

  it("puts what they sign first, the soonest to expire at the top, and stops at the limit", async () => {
    as("sam");
    const toSign = async (days: number) => {
      const made = (await act("create_agreement", {
        template_id: "a9ee0000-0000-4000-8000-000000000001",
        client_id: SEED.clients.bellhaven,
        matter_id: SEED.matters.contractDispute,
      })) as { agreement_id: string };
      const { missing } = (await act("get_agreement", made)) as { missing: string[] };
      await act("set_agreement_variables", { ...made, values: Object.fromEntries(missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])) });
      await act("send_agreement", { ...made, sign_first: true, expires_in_days: days });
      return made.agreement_id;
    };
    const later = await toSign(20);
    const sooner = await toSign(2);
    const { items, total } = await waiting();
    expect(items.map((a) => [a.id, a.why])).toEqual([
      [sooner, "sign"],
      [later, "sign"],
    ]);
    expect(total).toBe(2);
    const capped = await waiting(1);
    expect(capped.items.map((a) => a.id)).toEqual([sooner]);
    expect(capped.total).toBe(2);
    // What the desk's Sign now opens: his own page, and only his.
    expect(await act("get_my_signing_link", { agreement_id: sooner })).toMatchObject({ link_path: expect.stringMatching(/^\/sign\/[0-9a-f]{64}$/) });
  });
});

describe("pages on the desk", () => {
  it("reads only what the reader can see", async () => {
    const both = [SEED_AGREEMENTS.hourlyViewed, SEED_AGREEMENTS.ndaWalledDraft];
    as("dana");
    const hers = await asViewer((q, v) => previewsOn(q, v, both));
    expect(Object.keys(hers).sort()).toEqual([...both].sort());
    expect(hers[SEED_AGREEMENTS.hourlyViewed]![0]).toEqual({ heading: true, text: "Hourly fee agreement" });
    as("priya");
    // Off the Ridgeway acquisition: not a word of its NDA.
    expect(Object.keys(await asViewer((q, v) => previewsOn(q, v, both)))).toEqual([SEED_AGREEMENTS.hourlyViewed]);
    expect(await asViewer((q, v) => firmHasAgreementsOn(q, v))).toBe(true);
  });

  it("leaves out lines that are only blanks to fill", () => {
    expect(pageLines("Letter\n\n[Client.Address]\n[Signature] [Date]\nDear [Contact.Name]:")).toEqual([
      { heading: true, text: "Letter" },
      { heading: false, text: "Dear [Contact.Name]:" },
    ]);
  });

  it("starts from the templates the firm uses most", async () => {
    as("dana");
    const templates = await asViewer((q, v) => templatesToStartOn(q, v));
    expect(templates[0]!.name).toBe("Engagement letter");
    expect(templates.every((t) => t.preview.length > 1)).toBe(true);
  });
});

describe("a draft whose asker has left the firm", () => {
  it("comes back to its owner, with the changes asked for", async () => {
    as("dana");
    const { agreement_id } = (await act("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000001",
      client_id: SEED.clients.bellhaven,
      matter_id: SEED.matters.contractDispute,
    })) as { agreement_id: string };
    as("priya");
    await act("request_agreement_approval", { agreement_id, approver_id: SEED.people.sam });
    as("sam");
    const { approval } = (await act("get_agreement", { agreement_id })) as { approval: { fingerprint: string } };
    await act("decide_agreement_approval", { agreement_id, approve: false, note: "Name the second property.", fingerprint: approval.fingerprint });
    const dana = async () => {
      as("dana");
      return (await waiting()).items.filter((a) => a.id === agreement_id);
    };
    expect(await dana()).toEqual([]);
    await db.asMember(SEED.people.dana, (q) => q.query("select public.remove_firm_member($1, $2)", [SEED.firmId, SEED.people.priya]));
    expect(await dana()).toEqual([expect.objectContaining({ why: "changes", asked_by: "Sam Reyes", note: "Name the second property." })]);
    expect(ids(await list({ owner: "turn" }))).toContain(agreement_id);
  });
});

describe("a blank agreement", () => {
  it("is filed as any other, empty, with a line for the client and the firm to sign", async () => {
    as("sam");
    const { agreement_id } = (await act("create_agreement", { template_id: null, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute })) as { agreement_id: string };
    const made = (await act("get_agreement", { agreement_id })) as { title: string; status: string; content: PMDoc; body_version: string; recipients: { role_key: string }[] };
    expect(made.status).toBe("draft");
    expect(made.title).toMatch(/^Agreement · /);
    expect(made.content.content[0]).toMatchObject({ type: "paragraph" });
    expect(agreementText({ ...made.content, content: made.content.content.slice(0, 1) }).trim()).toBe("");
    expect(fieldsIn(made.content).map((f) => `${f.kind}:${f.role}`)).toEqual(["signature:client", "date:client", "signature:firm", "date:firm"]);
    expect(made.recipients.map((r) => r.role_key).sort()).toEqual(["client", "firm"]);
    expect(ids(await list({ owner: "me" }))).toContain(agreement_id);
    // And it can't go out until there's something in it to sign.
    expect(await agreementAction("send_agreement", { agreement_id })).toMatchObject({
      ok: false,
      error: "not_ready",
      message: "It has no text yet: write what they're agreeing to.",
    });
    // Nor with a blank Spector left in its text, which the client would be asked to sign.
    const content = { ...made.content, content: [{ type: "paragraph", content: [{ type: "text", text: "We will finish by [NEEDED: the closing date]." }] }, ...made.content.content] };
    expect(await saveAgreementBody(agreement_id, JSON.stringify(content), made.body_version)).toMatchObject({ ok: true });
    expect(await agreementAction("send_agreement", { agreement_id })).toMatchObject({ ok: false, error: "not_ready", message: "The text still has a blank for the closing date." });
  });
});
