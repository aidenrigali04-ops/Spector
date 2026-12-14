import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_AGREEMENTS_QUERY, type PMDoc } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, SEED_CONTACTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Agreements on the server: the list and its counts, one agreement, creating from a template with the record's
 * variables and signers, and the action runner the UI and the chat share. Against a local Postgres with the real
 * migrations and the seeded firm (Marrow & Lisle). Priya is a paralegal, off the Ridgeway acquisition.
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
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");

const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreements-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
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

type Listed = { agreements: { id: string; title: string; status: string }[]; counts: Record<string, number> };

describe("the list", () => {
  it("counts each status, and the wall keeps the Ridgeway NDA from Priya", async () => {
    as("dana");
    const all = await runAgreementAction("list_agreements", {});
    expect(all.ok).toBe(true);
    const { counts } = (all as { data: Listed }).data;
    expect(counts).toMatchObject({ all: 7, draft: 2, sent: 1, viewed: 1, completed: 1, declined: 1, expired: 1, voided: 0 });

    as("priya");
    const hers = (await runAgreementAction("list_agreements", { limit: 50 })) as { data: Listed };
    expect(hers.data.agreements.map((a) => a.id)).not.toContain(SEED_AGREEMENTS.ndaWalledDraft);
    const opened = await runAgreementAction("get_agreement", { agreement_id: SEED_AGREEMENTS.ndaWalledDraft });
    expect(opened).toMatchObject({ ok: false, error: "not_found" });
  });

  it("searches the title, client and text, and filters by status and owner", async () => {
    as("dana");
    const lease = (await runAgreementAction("list_agreements", { q: "lease renewal" })) as { data: Listed };
    expect(lease.data.agreements.map((a) => a.title).sort()).toEqual([
      "Engagement letter · Bellhaven lease renewal",
      "Hourly fee agreement · Bellhaven lease renewal",
    ]);
    const viewed = (await runAgreementAction("list_agreements", { status: "viewed" })) as { data: Listed };
    expect(viewed.data.agreements.map((a) => a.id)).toEqual([SEED_AGREEMENTS.hourlyViewed]);
    expect(viewed.data.counts.all).toBe(7);
    as("sam");
    const mine = (await runAgreementAction("list_agreements", { owner: "me" })) as { data: Listed };
    expect(mine.data.agreements.length).toBe(3);
  });

  it("narrows to one matter's agreements", async () => {
    as("dana");
    const lease = (await runAgreementAction("list_agreements", { matter_id: SEED.matters.leaseRenewal })) as { data: Listed };
    expect(lease.data.agreements.map((a) => a.id).sort()).toEqual([SEED_AGREEMENTS.engagementDraft, SEED_AGREEMENTS.hourlyViewed].sort());
  });
});

describe("creating from a template", () => {
  it("fills the record's variables and signers, files it on the matter and opens as a draft", async () => {
    as("sam");
    const made = await agreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000001",
      client_id: SEED.clients.bellhaven,
      matter_id: SEED.matters.contractDispute,
    });
    expect(made.ok).toBe(true);
    const id = (made as { data: { agreement_id: string } }).data.agreement_id;
    const got = (await runAgreementAction("get_agreement", { agreement_id: id })) as {
      ok: true;
      data: {
        title: string;
        status: string;
        variables: Record<string, string>;
        missing: string[];
        recipients: { name: string; role_key: string; person_id: string | null; signing_order: number }[];
        events: { kind: string }[];
        canSend: boolean;
      };
    };
    expect(got.ok).toBe(true);
    const a = got.data;
    expect(a.title).toBe("Engagement letter · Bellhaven contract dispute");
    expect(a.status).toBe("draft");
    expect(a.variables).toMatchObject({
      "Client.Name": "Bellhaven Marine Supply Inc.",
      "Contact.Name": "Marcus Hale",
      "Matter.Name": "Bellhaven contract dispute",
      "Firm.Name": "Marrow & Lisle LLP",
      "Lawyer.Name": "Sam Reyes",
    });
    expect(a.missing.sort()).toEqual(["Client.Address", "Engagement.Scope", "Fee.HourlyRate", "Fee.Retainer"]);
    expect(a.recipients.map((r) => [r.name, r.role_key, r.signing_order])).toEqual([
      ["Marcus Hale", "client", 1],
      ["Sam Reyes", "firm", 2],
    ]);
    expect(a.recipients[0]!.person_id).toBe(SEED_CONTACTS.marcus);
    expect(a.events.map((e) => e.kind)).toEqual(["created"]);
    expect(a.canSend).toBe(true);
  });

  it("refuses a matter behind a wall as if it weren't there, and says a paralegal doesn't send", async () => {
    as("priya");
    const walled = await runAgreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000005",
      client_id: SEED.clients.ridgeway,
      matter_id: SEED.matters.ridgewayAcquisition,
    });
    expect(walled).toMatchObject({ ok: false, error: "not_found" });
    const draft = (await runAgreementAction("get_agreement", { agreement_id: SEED_AGREEMENTS.engagementDraft })) as {
      data: { canSend: boolean };
    };
    expect(draft.data.canSend).toBe(false);
  });
});

describe("the action runner", () => {
  it("checks input before anything runs", async () => {
    as("dana");
    expect(await runAgreementAction("set_agreement_variables", { agreement_id: "nope", values: {} })).toMatchObject({
      ok: false,
      error: "invalid",
    });
  });

  it("fills and clears variables, adds and removes recipients on a draft", async () => {
    as("priya");
    const id = SEED_AGREEMENTS.engagementDraft;
    const set = await runAgreementAction("set_agreement_variables", { agreement_id: id, values: { "Fee.Retainer": " $3,500 ", "Contact.Name": "" } });
    expect(set.ok).toBe(true);
    const vars = (set as { data: { variables: Record<string, string> } }).data.variables;
    expect(vars["Fee.Retainer"]).toBe("$3,500");
    expect(vars["Contact.Name"]).toBeUndefined();

    const added = await runAgreementAction("add_agreement_recipient", { agreement_id: id, name: "Kim Lee", email: "kim.lee@example.com", role: "cc" });
    expect(added.ok).toBe(true);
    const again = await runAgreementAction("add_agreement_recipient", { agreement_id: id, name: "Kim", email: "KIM.LEE@example.com" });
    expect(again).toMatchObject({ ok: false, error: "duplicate" });
    const rid = (added as { data: { recipient_id: string } }).data.recipient_id;
    expect((await runAgreementAction("remove_agreement_recipient", { agreement_id: id, recipient_id: rid })).ok).toBe(true);

    const listed = (await runAgreementAction("list_agreements", { q: "lease renewal" })) as {
      data: { agreements: { id: string; last_event_kind: string; last_event_actor: string }[] };
    };
    expect(listed.data.agreements.find((a) => a.id === id)).toMatchObject({ last_event_kind: "edited", last_event_actor: "Priya Natarajan" });
  });

  it("refuses to change a sent agreement, in words the caller can show", async () => {
    as("dana");
    const r = await runAgreementAction("set_agreement_variables", { agreement_id: SEED_AGREEMENTS.hourlyViewed, values: { "Fee.Retainer": "$1" } });
    expect(r).toMatchObject({ ok: false, error: "not_draft" });
    const rename = await runAgreementAction("rename_agreement", { agreement_id: SEED_AGREEMENTS.engagementCompleted, title: "Changed" });
    expect(rename).toMatchObject({ ok: false, error: "not_draft" });
  });

  it("flags a body federal e-sign law excludes", async () => {
    as("dana");
    const made = (await runAgreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000003",
      client_id: SEED.clients.bellhaven,
      title: "Last will and testament of a client",
    })) as { data: { agreement_id: string } };
    const got = (await runAgreementAction("get_agreement", { agreement_id: made.data.agreement_id })) as {
      data: { exclusions: { kind: string }[] };
    };
    expect(got.data.exclusions.map((e) => e.kind)).toEqual(["wills"]);
  });

  it("moves an agreement to the trash, where the list no longer shows it", async () => {
    as("dana");
    const del = await agreementAction("delete_agreement", { agreement_id: SEED_AGREEMENTS.contingencyExpired });
    expect(del.ok).toBe(true);
    const list = (await runAgreementAction("list_agreements", { ...DEFAULT_AGREEMENTS_QUERY, status: "expired" })) as { data: Listed };
    expect(list.data.agreements).toEqual([]);
  });
});

describe("the text", () => {
  it("saves the editor's document against the version it was made from, and refuses a stale one", async () => {
    as("priya");
    const id = SEED_AGREEMENTS.engagementDraft;
    const before = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { body_version: string; content: PMDoc } };
    const doc: PMDoc = {
      type: "doc",
      content: [
        ...before.data.content.content,
        { type: "paragraph", content: [{ type: "agreementField", attrs: { id: null, kind: "initials", role: "client" } }] },
      ],
    };
    const saved = await saveAgreementBody(id, JSON.stringify(doc), before.data.body_version);
    expect(saved.ok).toBe(true);
    const version = (saved as { data: { version: string } }).data.version;
    expect(version).not.toBe(before.data.body_version);

    // Values change the agreement, not its text: the editor's next save isn't stale for it.
    await runAgreementAction("set_agreement_variables", { agreement_id: id, values: { "Engagement.Scope": "the lease renewal" } });
    const again = await saveAgreementBody(id, JSON.stringify(doc), version);
    expect(again.ok).toBe(true);

    // A save made from the first version, after another landed, is stale.
    expect(await saveAgreementBody(id, JSON.stringify(doc), before.data.body_version)).toMatchObject({ ok: false, error: "stale" });

    const after = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { fields: { kind: string; id: string }[] } };
    const initials = after.data.fields.filter((f) => f.kind === "initials");
    expect(initials).toHaveLength(1);
    expect(initials[0]!.id).toMatch(/^initials-client-\d+$/);
  });

  it("refuses a body the page can't draw, a sent agreement's and one behind a wall", async () => {
    as("dana");
    const draft = (await runAgreementAction("get_agreement", { agreement_id: SEED_AGREEMENTS.engagementDraft })) as { data: { body_version: string } };
    const bad = await saveAgreementBody(SEED_AGREEMENTS.engagementDraft, JSON.stringify({ type: "doc", content: [{ type: "codeBlock" }] }), draft.data.body_version);
    expect(bad).toMatchObject({ ok: false, error: "invalid" });
    expect(await saveAgreementBody(SEED_AGREEMENTS.engagementDraft, "{not json", draft.data.body_version)).toMatchObject({ ok: false, error: "invalid" });
    const sent = (await runAgreementAction("get_agreement", { agreement_id: SEED_AGREEMENTS.waiverSent })) as { data: { body_version: string } };
    expect(await saveAgreementBody(SEED_AGREEMENTS.waiverSent, JSON.stringify({ type: "doc", content: [] }), sent.data.body_version)).toMatchObject({
      ok: false,
      error: "not_draft",
    });
    as("priya");
    expect(await saveAgreementBody(SEED_AGREEMENTS.ndaWalledDraft, JSON.stringify({ type: "doc", content: [] }), "x")).toMatchObject({ ok: false, error: "not_found" });
  });

  it("lets the chat give a dropdown its choices, in markup or when it places one", async () => {
    as("sam");
    const made = (await runAgreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000005",
      client_id: SEED.clients.bellhaven,
      title: "Mutual NDA · billing choices",
    })) as { data: { agreement_id: string } };
    const id = made.data.agreement_id;
    expect(
      await runAgreementAction(
        "write_agreement_body",
        { agreement_id: id, markup: "# Fees\n\nBilled [[dropdown:party_a:Billing=Monthly|Quarterly|monthly]].\n\n[[signature:party_a]]" },
        "chat",
      ),
    ).toMatchObject({ ok: true, data: { fields: 2 } });
    expect(
      await runAgreementAction("add_agreement_field", { agreement_id: id, kind: "dropdown", party: "party_b", label: "Venue", choices: ["Boston", "New York"] }, "chat"),
    ).toMatchObject({ ok: true });
    expect(await runAgreementAction("add_agreement_field", { agreement_id: id, kind: "dropdown", party: "party_b", label: "Copies" }, "chat")).toMatchObject({ ok: true });
    // More than a dropdown holds is refused before it reaches the text.
    expect(
      await runAgreementAction(
        "add_agreement_field",
        { agreement_id: id, kind: "dropdown", party: "party_b", choices: Array.from({ length: 26 }, (_, n) => `Choice ${n}`) },
        "chat",
      ),
    ).toMatchObject({ ok: false, error: "invalid" });

    const got = (await runAgreementAction("get_agreement", { agreement_id: id })) as {
      data: { fields: { kind: string; label: string | null; choices: string[] | null }[] };
    };
    expect(got.data.fields.filter((f) => f.kind === "dropdown").map((f) => [f.label, f.choices])).toEqual([
      ["Billing", ["Monthly", "Quarterly"]],
      ["Venue", ["Boston", "New York"]],
      ["Copies", ["Option 1", "Option 2"]],
    ]);
  });

  it("lets the chat write a draft from markup, add a passage after a heading and place a field", async () => {
    as("sam");
    const made = (await runAgreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000005",
      client_id: SEED.clients.bellhaven,
      title: "Mutual NDA · Harbor supplier",
    })) as { data: { agreement_id: string } };
    const id = made.data.agreement_id;
    const written = await runAgreementAction(
      "write_agreement_body",
      { agreement_id: id, markup: "# Mutual NDA\n\nBetween {{Client.Name}} and {{Firm.Name}}.\n\n## Term\n\nTwo years.\n\n## Signatures\n\n[[signature:party_a]]" },
      "chat",
    );
    expect(written).toMatchObject({ ok: true, data: { fields: 1 } });
    expect(
      await runAgreementAction("add_agreement_text", { agreement_id: id, markup: "Either party may end it on 30 days' notice.", after: "two years" }, "chat"),
    ).toMatchObject({ ok: true });
    expect(
      await runAgreementAction("add_agreement_field", { agreement_id: id, kind: "signature", party: "party_b", label: "Counterparty", after: "Signatures" }, "chat"),
    ).toMatchObject({ ok: true, data: { fields: 2 } });
    expect(await runAgreementAction("add_agreement_field", { agreement_id: id, kind: "date", party: "party_b", after: "no such words" }, "chat")).toMatchObject({
      ok: false,
      error: "invalid",
    });

    const got = (await runAgreementAction("get_agreement", { agreement_id: id })) as {
      data: { body_text: string; fields: { role: string; label: string | null }[]; usedVariables: string[] };
    };
    expect(got.data.body_text).toContain("Two years.\nEither party may end it on 30 days' notice.");
    expect(got.data.fields.map((f) => [f.role, f.label])).toEqual([
      ["party_b", "Counterparty"],
      ["party_a", null],
    ]);
    expect(got.data.usedVariables.sort()).toEqual(["Client.Name", "Firm.Name"]);
    expect(await runAgreementAction("write_agreement_body", { agreement_id: SEED_AGREEMENTS.waiverSent, markup: "x" }, "chat")).toMatchObject({
      ok: false,
      error: "not_draft",
    });
  });
});
