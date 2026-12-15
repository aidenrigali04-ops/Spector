import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as root from "../index";
import * as agreements from "./index";
import {
  agreementText,
  agreementToolDefinitions,
  agreementsHref,
  isNarrowed,
  AGREEMENT_ACTION_NAMES,
  esignExclusions,
  fieldsIn,
  fillVariables,
  markupToDoc,
  missingVariables,
  parseAgreementAction,
  parseAgreementsQuery,
  recordVariables,
  signedCount,
  VARIABLES,
  variablesIn,
  walk,
} from "./index";

const MIGRATION = fileURLToPath(new URL("../../../../supabase/migrations/20261224001000_agreements.sql", import.meta.url));

/** The starters as the migration ships them: name, roles and body. */
function starters(): { name: string; roles: { key: string }[]; body: string }[] {
  const sql = readFileSync(MIGRATION, "utf8");
  const out: { name: string; roles: { key: string }[]; body: string }[] = [];
  const re = /\('a9ee[^']*', null, '([^']+)', '[a-z]+',\s*'(?:[^']|'')*',\s*'(\[[^']*\])',\s*\$body\$([\s\S]*?)\$body\$/g;
  for (const m of sql.matchAll(re)) out.push({ name: m[1]!, roles: JSON.parse(m[2]!), body: m[3]! });
  return out;
}

describe("@spector/core/agreements", () => {
  it("keeps its names off the root", () => {
    const fromRoot = root as Record<string, unknown>;
    const names = Object.keys(agreements).filter((n) => n in fromRoot && fromRoot[n] === (agreements as Record<string, unknown>)[n]);
    expect(names).toEqual([]);
  });

  it("never mentions a model provider (browser-safe)", () => {
    const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;
    for (const f of ["actions.ts", "status.ts", "variables.ts", "markup.ts", "fields.ts", "exclusions.ts", "list-query.ts"]) {
      expect(readFileSync(fileURLToPath(new URL(`./${f}`, import.meta.url)), "utf8"), f).not.toMatch(PROVIDER_TERMS);
    }
  });
});

describe("the template markup", () => {
  it("reads headings, lists, bold, breaks, variables and fields", () => {
    const doc = markupToDoc("# Title\n\nDear {{Contact.Name}}:\nLine two\n\n- one\n- **two**\n\n[[signature:client]] [[checkbox:client:I agree]]");
    expect(doc.content.map((n) => n.type)).toEqual(["heading", "paragraph", "bulletList", "paragraph"]);
    expect(doc.content[1]!.content!.map((n) => n.type)).toEqual(["text", "agreementVariable", "text", "hardBreak", "text"]);
    expect(doc.content[2]!.content![1]!.content![0]!.content![0]!.marks).toEqual([{ type: "bold" }]);
    expect(fieldsIn(doc)).toEqual([
      { id: "signature-client-1", kind: "signature", role: "client", required: true, label: null, choices: null },
      { id: "checkbox-client-1", kind: "checkbox", role: "client", required: false, label: "I agree", choices: null },
    ]);
  });

  it("leaves an unknown field kind as text, and an empty body as one paragraph", () => {
    expect(markupToDoc("[[stamp:client]]").content[0]!.content).toEqual([{ type: "text", text: "[[stamp:client]]" }]);
    expect(markupToDoc("  \n ")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it("every starter in the migration reads cleanly: a signature for each party, known variables, no stray tokens", () => {
    const list = starters();
    expect(list.map((s) => s.name)).toEqual([
      "Engagement letter",
      "Hourly fee agreement",
      "Flat fee agreement",
      "Contingency fee agreement",
      "Mutual NDA",
      "Conflict waiver",
    ]);
    const known = new Set(VARIABLES.map((v) => v.key));
    for (const s of list) {
      const doc = markupToDoc(s.body);
      const fields = fieldsIn(doc);
      for (const r of s.roles) expect(fields.some((f) => f.kind === "signature" && f.role === r.key), `${s.name} ${r.key}`).toBe(true);
      for (const f of fields) expect(s.roles.map((r) => r.key), `${s.name} ${f.id}`).toContain(f.role);
      for (const v of variablesIn(doc)) expect(known.has(v), `${s.name} ${v}`).toBe(true);
      const texts = [...walk(doc)].filter((n) => n.type === "text").map((n) => n.text).join("");
      expect(texts, s.name).not.toMatch(/\{\{|\}\}|\[\[|\]\]|\*\*/);
      expect(new Set(fields.map((f) => f.id)).size, s.name).toBe(fields.length);
    }
  });
});

describe("variables", () => {
  const doc = markupToDoc("{{Client.Name}} pays {{Fee.Retainer}}.\n\nAgain {{Client.Name}}. [[signature:client]]");

  it("lists each once, finds the empty ones, and fills them for sending", () => {
    expect(variablesIn(doc)).toEqual(["Client.Name", "Fee.Retainer"]);
    expect(missingVariables(doc, { "Client.Name": "Acme", "Fee.Retainer": "  " })).toEqual(["Fee.Retainer"]);
    const filled = fillVariables(doc, { "Client.Name": "Acme", "Fee.Retainer": "$5,000" });
    expect(filled.content[0]!.content).toEqual([{ type: "text", text: "Acme pays $5,000." }]);
    expect(variablesIn(filled)).toEqual([]);
  });

  it("writes plain text with values, [Key] for empty ones and [Label] for fields", () => {
    expect(agreementText(doc, { "Client.Name": "Acme" })).toBe("Acme pays [Fee.Retainer].\nAgain Acme. [signature]");
  });

  it("takes the record's values, leaving out what the record doesn't have", () => {
    const v = recordVariables({
      clientName: "Acme Corp",
      clientAddress: " ",
      firmName: "Hale & Ortiz LLP",
      lawyerName: "Rachel Lee",
      today: new Date("2026-12-13T12:00:00Z"),
    });
    expect(v).toEqual({
      "Client.Name": "Acme Corp",
      "Firm.Name": "Hale & Ortiz LLP",
      "Lawyer.Name": "Rachel Lee",
      "Agreement.Date": "December 13, 2026",
    });
  });
});

describe("e-sign exclusions", () => {
  it("flags wills, family-law decrees and court orders, and passes an engagement letter", () => {
    expect(esignExclusions("Last Will and Testament", "").map((e) => e.kind)).toEqual(["wills"]);
    expect(esignExclusions("Decree", "This decree of divorce… IT IS ORDERED that").map((e) => e.kind)).toEqual(["family", "court"]);
    expect(esignExclusions("Engagement letter", "We will represent you in your divorce.")).toEqual([]);
  });
});

describe("the home's address", () => {
  it("round-trips, writing only what differs from the defaults", () => {
    const client = "5eed0000-0000-4000-8000-0000000c11e1";
    const matter = "5eed0000-0000-4000-8000-0000000a7701";
    const q = parseAgreementsQuery(new URLSearchParams(`status=viewed&q=lease&owner=me&client=${client}&matter=${matter}&sort=value&layout=list`));
    expect(q).toEqual({ status: "viewed", q: "lease", owner: "me", client, matter, sort: "value", layout: "list" });
    expect(agreementsHref(q)).toBe(`/agreements?status=viewed&q=lease&owner=me&client=${client}&matter=${matter}&sort=value&layout=list`);
    expect(agreementsHref({})).toBe("/agreements");
    expect(parseAgreementsQuery(new URLSearchParams("status=signed&sort=x&client=nope&matter=nope"))).toMatchObject({ status: "all", sort: "activity", client: null, matter: null });
  });

  it("opens on the reader's own, and looks firm-wide once something is asked for", () => {
    const read = (search: string) => parseAgreementsQuery(new URLSearchParams(search)).owner;
    expect(read("")).toBe("me");
    expect(read("sort=title&layout=list")).toBe("me");
    for (const search of ["q=lease", "status=sent", "client=5eed0000-0000-4000-8000-0000000c11e1"]) expect(read(search), search).toBe("anyone");
    // Whose it is says so wherever it isn't the usual, and reads back the same.
    expect(agreementsHref({ owner: "anyone" })).toBe("/agreements?owner=anyone");
    expect(agreementsHref({ owner: "me" })).toBe("/agreements");
    expect(agreementsHref({ owner: "me", q: "lease" })).toBe("/agreements?q=lease&owner=me");
    expect(agreementsHref({ owner: "anyone", q: " lease " })).toBe("/agreements?q=lease");
    expect(read("owner=anyone")).toBe("anyone");
    expect(read("owner=turn")).toBe("turn");
    expect(isNarrowed(parseAgreementsQuery(new URLSearchParams("owner=anyone&sort=value")))).toBe(false);
    expect(isNarrowed(parseAgreementsQuery(new URLSearchParams("owner=turn")))).toBe(true);
  });
});

describe("the action registry", () => {
  it("gives every action a JSON Schema the chat can call it with", () => {
    const tools = agreementToolDefinitions();
    expect(tools.map((t) => t.name)).toEqual(AGREEMENT_ACTION_NAMES);
    for (const t of tools) expect((t.input_schema as { type: string }).type, t.name).toBe("object");
  });

  it("checks input and fills defaults", () => {
    expect(parseAgreementAction("list_agreements", {})).toEqual({
      ok: true,
      value: { status: "all", owner: "anyone", q: "", limit: 20 },
    });
    const bad = parseAgreementAction("set_agreement_variables", { agreement_id: "x", values: { "not a key": "1" } });
    expect(bad.ok).toBe(false);
  });
});

describe("signed counts", () => {
  it("counts signers and approvers, never CCs", () => {
    expect(
      signedCount([
        { role: "signer", status: "signed" },
        { role: "signer", status: "viewed" },
        { role: "cc", status: "sent" },
      ]),
    ).toEqual({ signed: 1, of: 2 });
  });
});

describe("formatting", () => {
  const now = new Date("2026-12-13T18:00:00Z");
  it("writes money, times and the last step", async () => {
    const { money, ago, until, lastStepText } = await import("./format");
    expect([money(500000), money(250050), money(null)]).toEqual(["$5,000", "$2,500.50", ""]);
    expect(ago("2026-12-13T17:59:30Z", now)).toBe("Just now");
    expect(ago("2026-12-13T15:00:00Z", now)).toBe("3h ago");
    expect(ago("2026-12-12T12:00:00Z", now)).toBe("Yesterday");
    expect(ago("2026-11-02T12:00:00Z", now)).toBe("Nov 2");
    expect(ago("2025-11-02T12:00:00Z", now)).toBe("Nov 2, 2025");
    expect(until("2026-12-16T19:00:00Z", now)).toBe("in 3 days");
    // Days are the calendar's where the reader is: 47 hours on is the day after tomorrow.
    expect(until("2026-12-15T17:00:00Z", now)).toBe("in 2 days");
    expect(until("2026-12-15T03:00:00Z", now, "America/New_York")).toBe("tomorrow");
    expect(ago("2026-12-11T19:00:00Z", now)).toBe("2 days ago");
    expect(lastStepText("viewed", "Jordan Pike (jordan.pike@example.com)")).toBe("Viewed by Jordan Pike");
    expect(lastStepText("completed", null)).toBe("Completed");
  });
});

describe("sending for signature", () => {
  const client = { name: "Ana Ruiz", role: "signer" as const, role_key: "client" };
  const firm = { name: "Sam Reyes", role: "signer" as const, role_key: "firm" };

  it("is ready when every party signs, every signer has a field and nothing is empty", () => {
    expect(agreements.sendProblems({ recipients: [client, firm], fields: [{ role: "client" }, { role: "firm" }], missing: [] })).toEqual([]);
  });

  it("won't send a blank page: names and lines to sign on aren't an agreement", () => {
    const said = (markup: string) =>
      agreements.sendProblems({ recipients: [client, firm], fields: [{ role: "client" }, { role: "firm" }], missing: [], content: markupToDoc(markup) });
    expect(agreements.sendProblems({ recipients: [client, firm], fields: [{ role: "client" }, { role: "firm" }], missing: [], content: agreements.blankAgreement() })).toEqual([
      "It has no text yet: write what they're agreeing to.",
    ]);
    expect(said("**{{Client.Name}}** . [[signature:client]]")).toHaveLength(1);
    expect(said("- We act for {{Client.Name}}.\n\n[[signature:client]]")).toEqual([]);
  });

  it("names what stops it, in the database's order", () => {
    expect(agreements.sendProblems({ recipients: [], fields: [], missing: [] })).toEqual(["Add someone who signs."]);
    expect(
      agreements.sendProblems({
        recipients: [client, { ...firm, role_key: null }],
        fields: [{ role: "client" }, { role: "party_b" }],
        missing: ["Fee.Retainer"],
      }),
    ).toEqual([
      "No recipient signs as party b, who has fields to fill.",
      "Sam Reyes can't be given a field: remove them, then add them again.",
      "Fee.Retainer is empty.",
    ]);
    // A CC never signs, and an approver needs no field.
    expect(
      agreements.sendProblems({ recipients: [{ name: "Lee", role: "approver", role_key: null }], fields: [], missing: [] }),
    ).toEqual([]);
  });

  it("says where each is put right, and which value is missing", () => {
    expect(
      agreements.sendTodos({
        recipients: [client, { ...firm, role_key: null }],
        fields: [{ role: "client" }, { role: "party_b" }],
        missing: ["Fee.Retainer"],
        content: agreements.blankAgreement(),
      }),
    ).toEqual([
      { problem: agreements.NO_WORDS, fix: "text" },
      { problem: "No recipient signs as party b, who has fields to fill.", fix: "recipients" },
      { problem: "Sam Reyes can't be given a field: remove them, then add them again.", fix: "recipients" },
      { problem: "Fee.Retainer is empty.", fix: "variables", variable: "Fee.Retainer" },
    ]);
    expect(agreements.sendTodos({ recipients: [], fields: [], missing: [] })).toEqual([{ problem: "Add someone who signs.", fix: "recipients" }]);
    // Someone who signs, with no field yet: whose it is, so the next one placed is theirs.
    expect(agreements.sendTodos({ recipients: [client, { name: "Pat Lee", role: "signer", role_key: "signer_3" }], fields: [{ role: "client" }], missing: [] })).toEqual([
      { problem: "Pat Lee has nothing to sign: place a field for them.", fix: "fields", party: "signer_3" },
    ]);
  });

  it("gives a signer who isn't a party in the text one of their own", () => {
    expect(agreements.ownParty([])).toBe("signer_1");
    expect(agreements.ownParty(["client", "firm"])).toBe("signer_3");
    expect(agreements.ownParty(["client", "firm", "signer_3"])).toBe("signer_4");
    // Taken off and added again, they get theirs back, with the fields already placed for them.
    expect(agreements.ownParty(["client", "firm", "signer_4"])).toBe("signer_3");
    expect(agreements.isOwnParty("signer_3")).toBe(true);
    expect(agreements.isOwnParty("signer")).toBe(false);
  });

  it("asks a signer only for what they fill themselves", () => {
    const fields = [
      { kind: "signature" as const, role: "client" },
      { kind: "date" as const, role: "client" },
      { kind: "text" as const, role: "client" },
      { kind: "signature" as const, role: "firm" },
    ];
    expect(agreements.fieldsToFill(fields, "client").map((f) => f.kind)).toEqual(["signature", "text"]);
    expect(agreements.fieldFilled("signature", { method: "typed", text: " " })).toBe(false);
    expect(agreements.fieldFilled("signature", { method: "typed", text: "Ana Ruiz" })).toBe(true);
    expect(agreements.fieldFilled("initials", { method: "drawn", text: "", image: "data:image/png;base64,AAAA" })).toBe(true);
    expect(agreements.fieldFilled("checkbox", "false")).toBe(false);
    expect(agreements.fieldFilled("text", "Spanish")).toBe(true);
  });

  it("sends only with a lawyer's approval when the chat asks", () => {
    expect(agreements.AGREEMENT_ACTIONS.send_agreement.approval).toBe("lawyer");
    const parsed = agreements.parseAgreementAction("send_agreement", { agreement_id: "6a3c3f53-0f0e-4f7e-9a51-2a8b9c1d0e11" });
    expect(parsed.ok && parsed.value).toMatchObject({ expires_in_days: 30, remind_every_days: 3 });
  });
});

describe("after sending", () => {
  const ag = "6a3c3f53-0f0e-4f7e-9a51-2a8b9c1d0e11";

  it("reminding, voiding and reverting wait for a lawyer; duplicating and the signed copy don't", () => {
    const approval = (name: agreements.AgreementActionName) => agreements.AGREEMENT_ACTIONS[name].approval;
    expect(approval("remind_agreement")).toBe("lawyer");
    expect(approval("void_agreement")).toBe("lawyer");
    expect(approval("revert_agreement")).toBe("lawyer");
    expect(approval("duplicate_agreement")).toBe("none");
    expect(approval("get_signed_copy")).toBe("none");
  });

  it("voids only with a reason", () => {
    expect(agreements.parseAgreementAction("void_agreement", { agreement_id: ag, reason: "   " }).ok).toBe(false);
    const parsed = agreements.parseAgreementAction("void_agreement", { agreement_id: ag, reason: "  Terms changed.  " });
    expect(parsed.ok && parsed.value).toEqual({ agreement_id: ag, reason: "Terms changed." });
  });
});

describe("approval before sending", () => {
  const ag = "6a3c3f53-0f0e-4f7e-9a51-2a8b9c1d0e11";
  const sam = "7b4d4f64-1f1f-4f8f-8b62-3b9c0d2e1f22";

  it("asking and withdrawing are anyone's; deciding waits for the lawyer asked", () => {
    const approval = (name: agreements.AgreementActionName) =>
      agreements.AGREEMENT_ACTIONS[name].approval;
    expect(approval("request_agreement_approval")).toBe("none");
    expect(approval("withdraw_agreement_approval")).toBe("none");
    expect(approval("decide_agreement_approval")).toBe("lawyer");
    expect(agreements.AGREEMENT_ACTIONS.list_agreement_approvers.effect).toBe("read");
    const parsed = agreements.parseAgreementAction("request_agreement_approval", {
      agreement_id: ag,
      approver_id: sam,
      note: "  Rates ok?  ",
    });
    expect(parsed.ok && parsed.value).toEqual({
      agreement_id: ag,
      approver_id: sam,
      note: "Rates ok?",
    });
    expect(
      agreements.parseAgreementAction("decide_agreement_approval", { agreement_id: ag }).ok,
    ).toBe(false);
  });

  it("says on the trail who was asked and what they said", () => {
    expect(agreements.EVENT_LABELS.approval_given).toBe("Approved to send");
    expect(
      agreements.approvalText("approval_requested", { approver: "Sam Ortiz", note: "Rates ok?" }),
    ).toBe("Of Sam Ortiz: “Rates ok?”");
    expect(agreements.approvalText("approval_requested", { approver: "Sam Ortiz" })).toBe(
      "Of Sam Ortiz",
    );
    expect(
      agreements.approvalText("approval_given", { name: "Sam Ortiz", requested_by: "Priya Shah" }),
    ).toBe("Asked by Priya Shah");
    expect(
      agreements.approvalText("approval_changes", {
        requested_by: "Priya Shah",
        note: "Use the 2026 rates.",
      }),
    ).toBe("Asked by Priya Shah: “Use the 2026 rates.”");
    expect(agreements.approvalText("approval_changes", { note: "Use the 2026 rates." })).toBe(
      "“Use the 2026 rates.”",
    );
    expect(agreements.approvalText("approval_withdrawn", { approver: "Sam Ortiz" })).toBe(
      "It was waiting on Sam Ortiz",
    );
    expect(agreements.approvalText("signed", {})).toBeNull();
  });
});

describe("the library", () => {
  const ENGAGEMENT = "# Engagement\n\nFor **our client** {{Client.Name}}, in {{Matter.Name}}.\nSecond line.\n\n- Scope\n- Fees\n\n[[signature:client]] [[checkbox:client:I agree]]";

  it("writes a document back as the markup it came from", () => {
    expect(agreements.docToMarkup(agreements.markupToDoc(ENGAGEMENT))).toBe(ENGAGEMENT);
    const numbered = { type: "doc" as const, content: [{ type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "First", marks: [{ type: "italic" }] }] }] }] }] };
    expect(agreements.docToMarkup(numbered)).toBe("1. First");
  });

  it("keeps what the markup can say through a round trip: a field's required flag, nested and numbered lists", () => {
    const body = [
      "[[text?:firm:Internal note]] [[checkbox!:client:I have read it]] [[signature:client]] [[checkbox:client:Send me news]]",
      "- Scope\n  - Discovery\n  - Trial\n    1. Jury\n- Fees",
      "3. Third\n4. Fourth",
    ].join("\n\n");
    const doc = agreements.markupToDoc(body);
    expect(agreements.fieldsIn(doc).map((f) => [f.kind, f.required])).toEqual([
      ["text", false],
      ["checkbox", true],
      ["signature", true],
      ["checkbox", false],
    ]);
    const list = doc.content[1]!;
    expect(list.type).toBe("bulletList");
    const scope = list.content![0]!;
    expect(scope.content!.map((c) => c.type)).toEqual(["paragraph", "bulletList"]);
    expect(scope.content![1]!.content![1]!.content![1]).toMatchObject({ type: "orderedList", attrs: { start: 1 } });
    expect(doc.content[2]).toMatchObject({ type: "orderedList", attrs: { start: 3 } });
    // And back, as it was written.
    expect(agreements.docToMarkup(doc)).toBe(body);
    // A field the editor made optional, or a box it made required, says so in markup.
    const edited = agreements.markupToDoc("[[date:client]]");
    edited.content[0]!.content![0]!.attrs!.required = false;
    expect(agreements.docToMarkup(edited)).toBe("[[date?:client]]");
    // Numbers or bullets that change at one level start a new list; text that isn't all items stays a paragraph.
    expect(agreements.markupToDoc("- a\n1. b").content.map((n) => n.type)).toEqual(["bulletList", "orderedList"]);
    expect(agreements.markupToDoc("- a\nnot an item").content.map((n) => n.type)).toEqual(["paragraph"]);
  });

  it("drops a clause into a draft, its fields given ids of their own", () => {
    const draft = agreements.markupToDoc("Intro\n\n[[checkbox:client:I agree]]\n\nEnd");
    const clause = agreements.markupToDoc("## Consent\n\n[[checkbox:client:I agree]]");
    const { doc, found } = agreements.insertDoc(draft, clause, "Intro");
    expect(found).toBe(true);
    expect(agreements.docToMarkup(doc)).toBe("Intro\n\n## Consent\n\n[[checkbox:client:I agree]]\n\n[[checkbox:client:I agree]]\n\nEnd");
    const ids = agreements.fieldsIn(doc).map((f) => f.id);
    expect(new Set(ids).size).toBe(2);
    expect(agreements.insertDoc(draft, clause, "Nowhere").found).toBe(false);
  });

  it("names a template's parties from an agreement, and checks them", () => {
    const doc = agreements.markupToDoc("[[signature:client]] [[signature:firm]] [[text:witness:Name]]");
    expect(
      agreements.rolesFromAgreement(
        [
          { role: "signer", role_key: "firm", signing_order: 2 },
          { role: "approver", role_key: "partner", signing_order: 1 },
          { role: "cc", role_key: null, signing_order: 3 },
        ],
        doc,
      ),
    ).toEqual([
      { key: "partner", label: "Partner", kind: "approver" },
      { key: "firm", label: "Firm", kind: "signer" },
      { key: "client", label: "Client", kind: "signer" },
      { key: "witness", label: "Witness", kind: "signer" },
    ]);
    expect(agreements.templateRoles.safeParse([{ key: "client", label: "Client" }, { key: "client", label: "Again" }]).success).toBe(false);
    expect(agreements.roleKeyFor("Opposing counsel", [])).toBe("opposing_counsel");
    expect(agreements.roleKeyFor("Client", ["client"])).toBe("client_2");
    expect(agreements.unnamedParties([{ key: "client" }], doc)).toEqual(["firm", "witness"]);
  });
});

describe("reports", () => {
  it("reads a period from the address, 90 days unless it's one it knows", () => {
    expect(agreements.parseReportPeriod("30d")).toBe("30d");
    expect(agreements.parseReportPeriod("year")).toBe("year");
    expect(agreements.parseReportPeriod("week")).toBe("90d");
    expect(agreements.parseReportPeriod(null)).toBe("90d");
    expect(agreements.reportHref("90d")).toBe("/agreements/reports");
    expect(agreements.reportHref("all")).toBe("/agreements/reports?period=all");
  });

  it("says how long signing took as a lawyer would", () => {
    expect(agreements.durationText(null)).toBeNull();
    expect(agreements.durationText(20 * 60)).toBe("under an hour");
    expect(agreements.durationText(3600)).toBe("an hour");
    expect(agreements.durationText(5 * 3600)).toBe("5 hours");
    expect(agreements.durationText(26 * 3600)).toBe("a day");
    expect(agreements.durationText(23.6 * 3600)).toBe("a day");
    expect(agreements.durationText(3 * 86400)).toBe("3 days");
    expect(agreements.durationText(16 * 86400)).toBe("2 weeks");
  });

  it("gives a share only of something", () => {
    expect(agreements.rateText(1, 5)).toBe("20%");
    expect(agreements.rateText(2, 3)).toBe("67%");
    expect(agreements.rateText(0, 0)).toBeNull();
  });
});
