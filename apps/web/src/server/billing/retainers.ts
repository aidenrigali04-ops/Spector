import "server-only";
import type { Queryable } from "@spector/db";
import type { EmailRecipient } from "@/lib/billing-email";
import type { Letterhead } from "@/lib/billing-letterhead";
import {
  retainerState,
  type RetainerDetail,
  type RetainerEvent,
  type RetainerPayCanceled,
  type RetainerPayView,
  type RetainerRow,
  type RetainerSetup,
} from "@/lib/billing-retainers";
import { firmDbFromEnv } from "@/lib/db";
import { call, row, rows } from "@/server/sql";
import { emailOn } from "./email";
import { letterheadSql } from "./letterhead";
import { isPayLinkToken, payLinkHash, retainerLinkToken } from "./pay-link";
import { hasRetainers, readRetainerPaymentsOn } from "./payments";
import { billingTodayOn } from "./time";

/*
 * Retainer requests (M5, Slice 5c): the firm asks a client to pay money in advance on a matter, and all of it goes into
 * trust. Read as the signed-in member, so one on a matter they can't open, or whose billing they don't see, isn't there.
 */

type Env = Record<string, string | undefined>;

/** The most the list shows, newest first. */
export const RETAINERS_SHOWN = 500;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const COLUMNS = `r.id::text as id, r.status, r.amount_cents::float8 as "amountCents", r.received_cents::float8 as "receivedCents",
  (select coalesce(sum(p.amount_cents), 0)::float8 from public.payments p where p.retainer_id = r.id and p.status = 'processing') as "processingCents",
  r.asked_on::text as "askedOn", r.due_on::text as "dueOn", m.id::text as "matterId", m.name as "matterName", c.id::text as "clientId", c.name as "clientName"`;
const FROM = `public.retainer_requests r join public.matters m on m.id = r.matter_id join public.clients c on c.id = m.client_id`;

const withState = (today: string) => (r: Omit<RetainerRow, "state">): RetainerRow => ({ ...r, state: retainerState(r, today) });

/** The firm's requests the reader can see, newest first. */
export async function readRetainersOn(q: Queryable, firmId: string): Promise<{ rows: RetainerRow[]; today: string }> {
  const today = await billingTodayOn(q, firmId);
  const found = await rows<Omit<RetainerRow, "state">>(q, `select ${COLUMNS} from ${FROM} where r.workspace_id = $1 order by r.created_at desc, r.id limit ${RETAINERS_SHOWN}`, [firmId]);
  return { rows: found.map(withState(today)), today };
}

/** The open requests on a matter, or on any of a client's: the soonest to pay first. Null before the live database has them. */
export async function openRetainersOn(q: Queryable, firmId: string, kind: "client" | "matter", id: string): Promise<RetainerRow[] | null> {
  if (!(await hasRetainers(q))) return null;
  const today = await billingTodayOn(q, firmId);
  const found = await rows<Omit<RetainerRow, "state">>(
    q,
    `select ${COLUMNS} from ${FROM} where r.workspace_id = $1 and ${kind === "client" ? "m.client_id" : "m.id"} = $2 and r.status = 'open' order by r.due_on, r.created_at, r.id limit 20`,
    [firmId, id],
  );
  return found.map(withState(today));
}

/** One request with its payments and its timeline, or null. */
export async function readRetainerOn(q: Queryable, firmId: string, id: string): Promise<RetainerDetail | null> {
  if (!UUID.test(id)) return null;
  const today = await billingTodayOn(q, firmId);
  const found = await row<Omit<RetainerDetail, "state" | "payments" | "events">>(
    q,
    `select ${COLUMNS}, m.number as "matterNumber", w.name as "firmName", ${letterheadSql("r.workspace_id")} as letterhead, coalesce(w.timezone, 'UTC') as "timeZone", r.note, r.recipients,
            exists (select 1 from public.email_outbox o where o.retainer_id = r.id and o.status in ('queued', 'sending')) as "emailWaiting"
     from ${FROM} join public.workspaces w on w.id = r.workspace_id where r.id = $1 and r.workspace_id = $2`,
    [id, firmId],
  );
  if (!found) return null;
  const events = await rows<RetainerEvent>(
    q,
    `select e.type, p.display_name as "actorName", e.at, e.details from public.retainer_events e left join public.profiles p on p.id = e.actor_id
     where e.retainer_id = $1 order by e.at, e.id`,
    [id],
  );
  return {
    ...withState(today)(found),
    matterNumber: found.matterNumber,
    firmName: found.firmName,
    letterhead: found.letterhead,
    timeZone: found.timeZone,
    note: found.note,
    recipients: found.recipients,
    emailWaiting: found.emailWaiting,
    payments: await readRetainerPaymentsOn(q, id),
    events: events.map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
  };
}

/** What asking on a matter starts from: the people its bills go to, as a new invoice names them. Null for a matter they can't bill on. */
export async function retainerSetupOn(q: Queryable, firmId: string, matterId: string, env: Env = process.env): Promise<RetainerSetup | null> {
  const m = await row<{ matterName: string; clientId: string; firmName: string; letterhead: Letterhead | null }>(
    q,
    `select m.name as "matterName", m.client_id::text as "clientId", w.name as "firmName", ${letterheadSql("m.workspace_id")} as letterhead from public.matters m join public.workspaces w on w.id = m.workspace_id
     where m.id = $1 and m.workspace_id = $2 and m.deleted_at is null and m.status <> 'closed' and private.can_see_invoice_on(m.workspace_id, m.id) and not private.views_matter_only(m.id)`,
    [matterId, firmId],
  );
  if (!m) return null;
  const NAME = "btrim(p.first_name || ' ' || coalesce(p.last_name, ''))";
  const REACHED = "p.deleted_at is null and p.email ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'";
  const onMatter = await rows<EmailRecipient>(
    q,
    `select ${NAME} as name, p.email from public.matter_parties mp join public.people p on p.id = mp.person_id
     where mp.matter_id = $1 and mp.role = 'billing_contact' and ${REACHED} order by 1, 2`,
    [matterId],
  );
  const contacts = onMatter.length
    ? onMatter
    : await rows<EmailRecipient>(q, `select ${NAME} as name, p.email from public.people p where p.client_id = $1 and p.workspace_id = $2 and 'billing_contact' = any (p.client_roles) and ${REACHED} order by 1, 2`, [
        m.clientId,
        firmId,
      ]);
  const seen = new Set<string>();
  const once = contacts.filter((c) => !seen.has(c.email.toLowerCase()) && seen.add(c.email.toLowerCase()));
  return { matterId, matterName: m.matterName, firmName: m.firmName, letterhead: m.letterhead, contacts: once.slice(0, 10), today: await billingTodayOn(q, firmId), emailOn: emailOn(env) };
}

/** Where a request is paid. */
export const retainerPayPath = (id: string, env: Env = process.env): string => `/pay/${retainerLinkToken(id, env)}`;

/** A request's payment link, registered as the member: the database refuses one they can't see. Returns its path. */
export async function registerRetainerLinkOn(q: Queryable, id: string, env: Env = process.env): Promise<string> {
  await row(q, "select 1 as one from public.retainer_pay_link_register($1, $2)", [id, payLinkHash(retainerLinkToken(id, env))]);
  return retainerPayPath(id, env);
}

interface RawRetainerPage {
  status: "open" | "paid" | "canceled";
  firm_name: string;
  client_name: string;
  matter_name: string;
  matter_number: string | null;
  asked_on: string;
  due_on: string;
  past_due: boolean;
  note: string | null;
  /** Absent until the database has the firm's trust instructions. */
  payment_instructions?: string | null;
  amount_cents: number;
  received_cents: number;
  left_cents: number;
  time_zone: string;
  paid_at: string | null;
  payments: { method: RetainerPayView["payments"][number]["method"]; status: RetainerPayView["payments"][number]["status"]; amount_cents: number; received_on: string; card_last4: string | null; settles_on: string | null }[];
}

/** The pay page's request, or null for a link that isn't one. With `viewed`, the opening is on its timeline (once a firm day). */
export async function readRetainerPage(token: string, viewed: boolean, env: Env = process.env): Promise<RetainerPayView | RetainerPayCanceled | null> {
  if (!isPayLinkToken(token)) return null;
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  const raw = await db.asServer(async (q) => ((await hasRetainers(q)) ? call<RawRetainerPage | null>(q, "public.retainer_page($1, $2)", [token, viewed]) : null));
  if (!raw) return null;
  if (raw.status === "canceled") return { status: "canceled", firmName: raw.firm_name };
  return {
    status: raw.status,
    firmName: raw.firm_name,
    clientName: raw.client_name,
    matterName: raw.matter_name,
    matterNumber: raw.matter_number,
    askedOn: raw.asked_on,
    dueOn: raw.due_on,
    pastDue: raw.past_due,
    note: raw.note,
    paymentInstructions: raw.payment_instructions ?? null,
    amountCents: Number(raw.amount_cents),
    receivedCents: Number(raw.received_cents),
    leftCents: Number(raw.left_cents),
    timeZone: raw.time_zone,
    paidAt: raw.paid_at,
    payments: raw.payments.map((p) => ({ method: p.method, status: p.status, amountCents: Number(p.amount_cents), receivedOn: p.received_on, cardLast4: p.card_last4, settlesOn: p.settles_on })),
  };
}
