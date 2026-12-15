import { randomBytes } from "node:crypto";
import { agreementText, fieldsIn, markupToDoc, type VariableValues } from "@spector/core/agreements";
import type { Queryable, SpectorDb } from "./types";

/*
 * Agreements for the local firm (Marrow & Lisle): the clients' contacts, then one agreement in each state that has a
 * story, each with the trail it would have. Invented names; emails on example.com. Fixed ids, so tests can name them.
 */

const FIRM = "5eed0000-0000-4000-8000-00000000f177";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const BELLHAVEN = "5eed0000-0000-4000-8000-0000000c11e1";
const RIDGEWAY = "5eed0000-0000-4000-8000-0000000c11e2";
const CONTRACT_DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const LEASE_RENEWAL = "5eed0000-0000-4000-8000-00000000a772";
const RIDGEWAY_ACQUISITION = "5eed0000-0000-4000-8000-00000000a773";

export const SEED_CONTACTS = {
  marcus: "5eed0000-0000-4000-8000-0000000c0a01",
  jordan: "5eed0000-0000-4000-8000-0000000c0a02",
  elena: "5eed0000-0000-4000-8000-0000000c0a03",
} as const;

export const SEED_AGREEMENTS = {
  engagementCompleted: "a9ee1000-0000-4000-8000-000000000001",
  hourlyViewed: "a9ee1000-0000-4000-8000-000000000002",
  waiverSent: "a9ee1000-0000-4000-8000-000000000003",
  ndaWalledDraft: "a9ee1000-0000-4000-8000-000000000004",
  flatDeclined: "a9ee1000-0000-4000-8000-000000000005",
  contingencyExpired: "a9ee1000-0000-4000-8000-000000000006",
  engagementDraft: "a9ee1000-0000-4000-8000-000000000007",
} as const;

const CONTACTS = [
  { id: SEED_CONTACTS.marcus, client: BELLHAVEN, first: "Marcus", last: "Hale", email: "marcus.hale@example.com", title: "General counsel" },
  { id: SEED_CONTACTS.jordan, client: BELLHAVEN, first: "Jordan", last: "Pike", email: "jordan.pike@example.com", title: "Director of operations" },
  { id: SEED_CONTACTS.elena, client: RIDGEWAY, first: "Elena", last: "Voss", email: "elena.voss@example.com", title: "General counsel" },
];

type Who = { name: string; email: string; person?: string; member?: string };
const MARCUS: Who = { name: "Marcus Hale", email: "marcus.hale@example.com", person: SEED_CONTACTS.marcus };
const JORDAN: Who = { name: "Jordan Pike", email: "jordan.pike@example.com", person: SEED_CONTACTS.jordan };
const ELENA: Who = { name: "Elena Voss", email: "elena.voss@example.com", person: SEED_CONTACTS.elena };
const DANA_SIGNS: Who = { name: "Dana Okafor", email: "dana@example.com", member: DANA };

interface SeedRecipient {
  who: Who;
  roleKey: string;
  status: "pending" | "sent" | "viewed" | "signed" | "declined";
  /** Hours ago it was viewed and finished, when it was. */
  viewed?: number;
  done?: number;
  declineReason?: string;
}

interface SeedAgreement {
  id: string;
  template: string;
  title: string;
  client: string;
  matter: string | null;
  owner: string;
  status: "draft" | "sent" | "viewed" | "completed" | "declined" | "expired";
  /** Hours ago it was made and sent. */
  made: number;
  sent?: number;
  expiresIn?: number;
  valueCents?: number;
  variables: VariableValues;
  recipients: SeedRecipient[];
  /** A draft someone asked a lawyer to approve before it's sent, still waiting: who asked whom, hours ago. */
  approval?: { by: string; approver: string; note: string; asked: number };
}

const BELLHAVEN_VARS = {
  "Client.Name": "Bellhaven Marine Supply Inc.",
  "Client.Address": "410 Harbor Road, Portland, ME 04101",
  "Firm.Name": "Marrow & Lisle LLP",
  "Lawyer.Name": "Dana Okafor",
  "Lawyer.Email": "dana@example.com",
};
const RIDGEWAY_VARS = {
  "Client.Name": "Ridgeway Holdings LLC",
  "Firm.Name": "Marrow & Lisle LLP",
  "Lawyer.Name": "Dana Okafor",
  "Lawyer.Email": "dana@example.com",
  "Contact.Name": "Elena Voss",
  "Contact.Email": "elena.voss@example.com",
};

const AGREEMENTS: SeedAgreement[] = [
  {
    id: SEED_AGREEMENTS.engagementCompleted,
    template: "a9ee0000-0000-4000-8000-000000000001",
    title: "Engagement letter · Bellhaven contract dispute",
    client: BELLHAVEN,
    matter: CONTRACT_DISPUTE,
    owner: DANA,
    status: "completed",
    made: 24 * 12,
    sent: 24 * 11,
    valueCents: 500000,
    variables: {
      ...BELLHAVEN_VARS,
      "Contact.Name": "Marcus Hale",
      "Matter.Name": "Bellhaven contract dispute",
      "Agreement.Date": "December 1, 2026",
      "Engagement.Scope": "the breach-of-contract claim against Northwind Freight, through trial if needed",
      "Fee.HourlyRate": "$450",
      "Fee.Retainer": "$5,000",
    },
    recipients: [
      { who: MARCUS, roleKey: "client", status: "signed", viewed: 24 * 11 - 2, done: 24 * 10 },
      { who: DANA_SIGNS, roleKey: "firm", status: "signed", viewed: 24 * 10 - 1, done: 24 * 10 - 2 },
    ],
  },
  {
    id: SEED_AGREEMENTS.hourlyViewed,
    template: "a9ee0000-0000-4000-8000-000000000002",
    title: "Hourly fee agreement · Bellhaven lease renewal",
    client: BELLHAVEN,
    matter: LEASE_RENEWAL,
    owner: DANA,
    status: "viewed",
    made: 72,
    sent: 50,
    expiresIn: 24 * 12,
    valueCents: 250000,
    variables: {
      ...BELLHAVEN_VARS,
      "Matter.Name": "Bellhaven lease renewal",
      "Agreement.Date": "December 11, 2026",
      "Fee.PartnerRate": "$450",
      "Fee.AssociateRate": "$310",
      "Fee.ParalegalRate": "$160",
      "Fee.Retainer": "$2,500",
    },
    recipients: [
      { who: JORDAN, roleKey: "client", status: "viewed", viewed: 20 },
      // In order: Dana's link opens once Jordan has signed.
      { who: DANA_SIGNS, roleKey: "firm", status: "pending" },
    ],
  },
  {
    id: SEED_AGREEMENTS.waiverSent,
    template: "a9ee0000-0000-4000-8000-000000000006",
    title: "Conflict waiver · Bellhaven Marine Supply Inc.",
    client: BELLHAVEN,
    matter: CONTRACT_DISPUTE,
    owner: SAM,
    status: "sent",
    made: 7,
    sent: 5,
    expiresIn: 24 * 7,
    variables: {
      ...BELLHAVEN_VARS,
      "Lawyer.Name": "Sam Reyes",
      "Lawyer.Email": "sam@example.com",
      "Contact.Name": "Marcus Hale",
      "Matter.Name": "Bellhaven contract dispute",
      "Agreement.Date": "December 13, 2026",
      "Conflict.Description":
        "Our firm represented Northwind Freight in an unrelated lease matter that closed in 2024. We hold no confidential information relevant to your dispute.",
    },
    recipients: [{ who: MARCUS, roleKey: "client", status: "sent" }],
  },
  {
    id: SEED_AGREEMENTS.ndaWalledDraft,
    template: "a9ee0000-0000-4000-8000-000000000005",
    title: "Mutual NDA · Ridgeway acquisition review",
    client: RIDGEWAY,
    matter: RIDGEWAY_ACQUISITION,
    owner: SAM,
    status: "draft",
    made: 3,
    variables: { ...RIDGEWAY_VARS, "Matter.Name": "Ridgeway acquisition review", "Agreement.Date": "December 13, 2026" },
    recipients: [{ who: ELENA, roleKey: "party_a", status: "pending" }],
  },
  {
    id: SEED_AGREEMENTS.flatDeclined,
    template: "a9ee0000-0000-4000-8000-000000000003",
    title: "Flat fee agreement · Ridgeway Holdings LLC",
    client: RIDGEWAY,
    matter: null,
    owner: DANA,
    status: "declined",
    made: 24 * 6,
    sent: 24 * 5,
    valueCents: 1200000,
    variables: {
      ...RIDGEWAY_VARS,
      "Matter.Name": "Annual entity compliance review",
      "Engagement.Scope": "review Ridgeway's subsidiaries' annual filings and board minutes for 2026",
      "Fee.Flat": "$12,000",
    },
    recipients: [
      { who: ELENA, roleKey: "client", status: "declined", viewed: 24 * 4, done: 24 * 4 - 1, declineReason: "We'd like to discuss the fee before signing." },
    ],
  },
  {
    id: SEED_AGREEMENTS.contingencyExpired,
    template: "a9ee0000-0000-4000-8000-000000000004",
    title: "Contingency fee agreement · Bellhaven contract dispute",
    client: BELLHAVEN,
    matter: CONTRACT_DISPUTE,
    owner: SAM,
    status: "expired",
    made: 24 * 45,
    sent: 24 * 44,
    expiresIn: -24 * 14,
    variables: {
      ...BELLHAVEN_VARS,
      "Lawyer.Name": "Sam Reyes",
      "Matter.Name": "Bellhaven contract dispute",
      "Fee.ContingencyPercent": "33⅓%",
    },
    recipients: [
      { who: MARCUS, roleKey: "client", status: "viewed", viewed: 24 * 40 },
      { who: { name: "Sam Reyes", email: "sam@example.com", member: SAM }, roleKey: "firm", status: "pending" },
    ],
  },
  {
    id: SEED_AGREEMENTS.engagementDraft,
    template: "a9ee0000-0000-4000-8000-000000000001",
    title: "Engagement letter · Bellhaven lease renewal",
    client: BELLHAVEN,
    matter: LEASE_RENEWAL,
    owner: PRIYA,
    status: "draft",
    made: 26,
    approval: {
      by: PRIYA,
      approver: DANA,
      asked: 5,
      note: "Scope and rates match what Jordan agreed on Thursday's call. OK to send?",
    },
    variables: {
      ...BELLHAVEN_VARS,
      "Contact.Name": "Jordan Pike",
      "Contact.Email": "jordan.pike@example.com",
      "Matter.Name": "Bellhaven lease renewal",
      "Agreement.Date": "December 12, 2026",
      // Filled in, as it was when Priya asked Dana to approve it.
      "Engagement.Scope": "the renewal of Bellhaven's lease at 410 Harbor Road, through signing",
      "Fee.HourlyRate": "$450",
      "Fee.Retainer": "$3,000",
    },
    recipients: [
      { who: JORDAN, roleKey: "client", status: "pending" },
      { who: DANA_SIGNS, roleKey: "firm", status: "pending" },
    ],
  },
];

const label = (who: Who) => `${who.name} (${who.email})`;
const IPS = ["203.0.113.24", "198.51.100.7", "203.0.113.81"];
const BROWSER = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";

/** Seeds the clients' contacts and the agreements, once: skipped when the first agreement is there. */
export async function seedLocalAgreements(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from public.agreements where id = $1", [AGREEMENTS[0]!.id]);
    if (first.rows.length > 0) return;
    const firm = await q.query("select 1 from public.workspaces where id = $1", [FIRM]);
    if (firm.rows.length === 0) return;

    for (const c of CONTACTS) {
      await q.query(
        `insert into public.people (id, workspace_id, client_id, first_name, last_name, email, title, created_by)
         select $1, $2, $3, $4, $5, $6, $7, $8
         where exists (select 1 from public.clients where id = $3 and workspace_id = $2 and deleted_at is null)
         on conflict (id) do nothing`,
        [c.id, FIRM, c.client, c.first, c.last, c.email, c.title, DANA],
      );
    }
    const templates = await q.query<{ id: string; body: string }>("select id, body from public.agreement_templates where workspace_id is null");
    const bodies = new Map(templates.rows.map((t) => [t.id, t.body]));
    for (const a of AGREEMENTS) await seedOne(q, a, bodies);
  });
}

async function seedOne(q: Queryable, a: SeedAgreement, bodies: Map<string, string>): Promise<void> {
  const body = bodies.get(a.template);
  if (!body) return;
  const ok = await q.query(
    `select 1 where exists (select 1 from public.clients where id = $1 and workspace_id = $3 and deleted_at is null)
       and ($2::uuid is null or exists (select 1 from public.matters where id = $2 and workspace_id = $3 and deleted_at is null))
       and exists (select 1 from public.workspace_members where workspace_id = $3 and user_id = $4)`,
    [a.client, a.matter, FIRM, a.owner],
  );
  if (ok.rows.length === 0) return;

  const content = markupToDoc(body);
  // Frozen as send_agreement freezes it: the text and its values, fingerprinted by the database.
  const sentContent = a.sent !== undefined ? { content, variables: a.variables } : null;
  // One clock for the whole agreement, so steps at the same hour keep their order.
  const now = Date.now();
  const ago = (h: number | undefined) => (h === undefined ? null : new Date(now - h * 3600_000).toISOString());
  const completedAt = a.status === "completed" ? ago(Math.min(...a.recipients.map((r) => r.done ?? 0))) : null;

  const inserted = await q.query<{ content_hash: string | null }>(
    `insert into public.agreements (id, workspace_id, client_id, matter_id, title, status, content, body_text, variables,
       template_id, value_cents, signing_order, expires_at, owner_id, created_by, updated_by, created_at, updated_at,
       sent_at, sent_by, completed_at, sent_content, content_hash)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11, $12, $13, $14, $14, $14, $15, $16, $17, $18, $19, $20::jsonb,
       encode(sha256(convert_to($20::jsonb::text, 'UTF8')), 'hex'))
     returning content_hash`,
    [
      a.id, FIRM, a.client, a.matter, a.title, a.status, JSON.stringify(content), agreementText(content, a.variables),
      JSON.stringify(a.variables), a.template, a.valueCents ?? null, a.recipients.length > 1,
      a.expiresIn === undefined ? null : new Date(now + a.expiresIn * 3600_000).toISOString(),
      a.owner, ago(a.made), ago(a.sent ?? a.made), ago(a.sent), a.sent === undefined ? null : a.owner, completedAt,
      sentContent ? JSON.stringify(sentContent) : null,
    ],
  );
  const hash = inserted.rows[0]?.content_hash ?? null;
  // The insert trigger wrote "created" now; it happened when the agreement was made.
  await q.query("update public.agreement_events set at = $2 where agreement_id = $1 and kind = 'created'", [a.id, ago(a.made)]);

  const owner = await q.query<{ name: string }>("select coalesce(nullif(display_name, ''), email) as name from public.profiles where id = $1", [a.owner]);
  const ownerName = owner.rows[0]?.name ?? "Someone";
  const event = (kind: string, at: string | null, actor: string | null, extra: { recipient?: string; actorId?: string | null; ip?: string; details?: object } = {}) =>
    q.query(
      `insert into public.agreement_events (agreement_id, workspace_id, recipient_id, kind, actor_id, actor_label, at, ip, user_agent, details)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [a.id, FIRM, extra.recipient ?? null, kind, extra.actorId ?? null, actor, at, extra.ip ?? null, extra.ip ? BROWSER : null, JSON.stringify(extra.details ?? {})],
    );

  if (a.sent !== undefined) await event("sent", ago(a.sent), ownerName, { actorId: a.owner, details: { hash } });
  let order = 0;
  for (const r of a.recipients) {
    order += 1;
    const rec = await q.query<{ id: string }>(
      `insert into public.agreement_recipients (agreement_id, workspace_id, person_id, name, email, role, role_key, signing_order,
         color, status, viewed_at, completed_at, decline_reason, created_at)
       values ($1, $2, $3, $4, $5, 'signer', $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
      [a.id, FIRM, r.who.person ?? null, r.who.name, r.who.email, r.roleKey, order, (order - 1) % 8, r.status, ago(r.viewed), ago(r.done), r.declineReason ?? null, ago(a.made)],
    );
    const rid = rec.rows[0]!.id;
    const ip = r.who.member ? undefined : IPS[(order - 1) % IPS.length];
    if (r.viewed !== undefined) await event("viewed", ago(r.viewed), label(r.who), { recipient: rid, actorId: r.who.member ?? null, ip });
    if (r.status === "signed") {
      await event("signed", ago(r.done), label(r.who), { recipient: rid, actorId: r.who.member ?? null, ip });
      // What they filled in, as signing fills it: a typed signature, their name and email, the day in the firm's time.
      for (const f of fieldsIn(content).filter((x) => x.role === r.roleKey)) {
        const typed = f.kind === "signature" ? r.who.name : f.kind === "initials" ? initials(r.who.name) : null;
        const plain = f.kind === "name" ? r.who.name : f.kind === "email" ? r.who.email : f.kind === "checkbox" ? "true" : null;
        if (!typed && !plain && f.kind !== "date") continue;
        await q.query(
          `insert into public.agreement_field_values (agreement_id, workspace_id, field_id, recipient_id, kind, value, method, at)
           select $1, $2, $3, $4, $5,
             case when $5 = 'date' then to_char($8::timestamptz at time zone coalesce(w.timezone, 'UTC'), 'FMMonth FMDD, YYYY') else $6 end,
             $7, $8
           from public.workspaces w where w.id = $2`,
          [a.id, FIRM, f.id, rid, f.kind, typed ?? plain, typed ? "typed" : null, ago(r.done)],
        );
      }
    }
    if (r.status === "declined") await event("declined", ago(r.done), label(r.who), { recipient: rid, ip, details: { reason: r.declineReason } });
    // Still to sign an open agreement: a working link, as sending opened it, already passed on by the owner. A signed
    // one keeps its client's link, which opens the signed copy now, and their copy went out too.
    const open = (a.status === "sent" || a.status === "viewed") && (r.status === "sent" || r.status === "viewed");
    const copied = a.status === "completed" && !r.who.member;
    if (open || copied) {
      const token = randomBytes(32).toString("hex");
      await q.query("update public.agreement_recipients set token_hash = encode(sha256(convert_to($2, 'UTF8')), 'hex') where id = $1", [rid, token]);
      await q.query(
        `insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path,
           created_at, created_by, handled_at, handled_by, handled_how)
         values ($1, $2, $3, 'request', $4, $5, $6, $7, $8, $9, $10, $9, $10, 'mailed')`,
        [a.id, FIRM, rid, r.who.name, r.who.email, `Please sign: ${a.title}`, `Marrow & Lisle LLP has sent you ${a.title} to review and sign.`, `/sign/${token}`, ago(a.sent), a.owner],
      );
      if (copied) {
        await q.query(
          `insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path,
             created_at, handled_at, handled_by, handled_how)
           values ($1, $2, $3, 'completed', $4, $5, $6, $7, $8, $9, $9::timestamptz + interval '20 minutes', $10, 'mailed')`,
          [a.id, FIRM, rid, r.who.name, r.who.email, `Completed: ${a.title}`, `Everyone has signed ${a.title}. A copy is kept with Marrow & Lisle LLP.`, `/sign/${token}`, completedAt, a.owner],
        );
      }
    }
  }
  if (a.status === "completed") {
    // The signed record's fingerprint, worked out as signing works it out: the text as sent and every value.
    const sealed = await q.query<{ content_hash: string }>(
      `update public.agreements set content_hash = encode(sha256(convert_to(jsonb_build_object(
         'sent', sent_content,
         'values', coalesce((select jsonb_agg(jsonb_build_object('field', v.field_id, 'value', v.value, 'method', v.method, 'image', v.image)
                                              order by v.field_id)
                             from public.agreement_field_values v where v.agreement_id = $1), '[]'::jsonb))::text, 'UTF8')), 'hex')
       where id = $1 returning content_hash`,
      [a.id],
    );
    await event("completed", completedAt, null, { details: { hash: sealed.rows[0]!.content_hash, sent_hash: hash } });
  }
  if (a.approval) {
    // Asked as public.request_agreement_approval asks: the request, its step on the trail, and the approver's notice.
    const { by, approver, note, asked } = a.approval;
    const names = await q.query<{ id: string; name: string }>(
      "select id, coalesce(nullif(display_name, ''), email) as name from public.profiles where id in ($1, $2)",
      [by, approver],
    );
    const nameOf = (id: string) => names.rows.find((r) => r.id === id)?.name ?? "Someone";
    await q.query(
      `insert into public.agreement_approvals (agreement_id, workspace_id, requested_by, approver_id, note, status, requested_at)
       values ($1, $2, $3, $4, $5, 'pending', $6)`,
      [a.id, FIRM, by, approver, note, ago(asked)],
    );
    await event("approval_requested", ago(asked), nameOf(by), {
      actorId: by,
      details: { approver: nameOf(approver), approver_id: approver, note },
    });
    await q.query(
      `insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, actor_id, created_at)
       values ($1, $2, 'approval', $3, $4, $5, $6, $7)`,
      [FIRM, approver, a.matter ? "matter" : "client", a.matter ?? a.client, a.id, by, ago(asked)],
    );
  }
  const expiredAt = a.status === "expired" ? new Date(now + (a.expiresIn ?? 0) * 3600_000).toISOString() : null;
  if (expiredAt) await event("expired", expiredAt, null);
  // Its owner is told how it ended, as private.agreement_outcome tells them (not by their own signature).
  const refused = a.recipients.find((r) => r.status === "declined");
  if (expiredAt || refused) {
    await q.query(
      `insert into public.notifications (workspace_id, user_id, kind, object, record_id, agreement_id, detail, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        FIRM,
        a.owner,
        refused ? "agreement_declined" : "agreement_expired",
        a.matter ? "matter" : "client",
        a.matter ?? a.client,
        a.id,
        refused?.who.name ?? null,
        refused ? ago(refused.done) : expiredAt,
      ],
    );
  }
}

/** "Marcus Hale" → "MH": initials as a signer would type them. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
