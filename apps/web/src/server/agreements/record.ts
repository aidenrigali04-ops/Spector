import "server-only";
import { exactTime } from "@spector/core";
import { money } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { docTime } from "@/server/docs/queries";
import { asViewer, row, rows } from "@/server/sql";
import { matterOnboardings, type MatterOnboardings } from "./onboarding";
import type { AgreementReader } from "./queries";

/*
 * What a client's or a matter's record shows of its agreements (Agreements, slice 7): the signed ones, the last
 * five to complete, with who signed and the value, and how many are still out for signature or in draft. Read as
 * the signed-in person, so a walled matter's agreements stay walled. Deleted ones aren't counted.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The most signed agreements a record lists. */
export const RECORD_AGREEMENT_LIMIT = 5;

export interface RecordAgreement {
  id: string;
  title: string;
  /** "Ada Moss and Sam Reyes". */
  signers: string;
  /** "$5,000", or "" with no value. */
  value: string;
  /** When it completed: the time today, the date before. */
  when: string;
  exact: string;
}

export interface RecordAgreements {
  /** The client a new agreement on the record is for, and its name; null when it can't be seen or was deleted. */
  client: { id: string; name: string } | null;
  signed: RecordAgreement[];
  signedCount: number;
  /** Out for signature: sent, or opened. */
  out: number;
  drafts: number;
  /** What's left to do on a matter whose engagement was signed (slice 27); a client's record has none. */
  onboarding?: MatterOnboardings;
}

const EMPTY: RecordAgreements = { client: null, signed: [], signedCount: 0, out: 0, drafts: 0 };

const andList = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export async function recordAgreementsOn(q: Queryable, reader: AgreementReader, kind: "client" | "matter", id: string): Promise<RecordAgreements> {
  if (!UUID.test(id)) return EMPTY;
  const firm = reader.firm.id;
  const column = kind === "client" ? "client_id" : "matter_id";
  const [client, counts, signed] = await Promise.all([
    row<{ id: string; name: string }>(
      q,
      kind === "client"
        ? "select c.id, c.name from public.clients c where c.workspace_id = $1 and c.id = $2 and c.deleted_at is null"
        : `select c.id, c.name from public.matters m join public.clients c on c.id = m.client_id
           where m.workspace_id = $1 and m.id = $2 and m.deleted_at is null and c.deleted_at is null`,
      [firm, id],
    ),
    row<{ signed: number; out: number; drafts: number }>(
      q,
      `select count(*) filter (where status = 'completed')::int as signed,
              count(*) filter (where status in ('sent', 'viewed'))::int as out,
              count(*) filter (where status = 'draft')::int as drafts
       from public.agreements where workspace_id = $1 and ${column} = $2 and deleted_at is null`,
      [firm, id],
    ),
    rows<{ id: string; title: string; completed_at: string; value_cents: number | null; currency: string; signers: string[] }>(
      q,
      `select a.id, a.title, a.completed_at, a.value_cents, a.currency,
         coalesce((select array_agg(r.name order by r.completed_at, r.signing_order) from public.agreement_recipients r
                   where r.agreement_id = a.id and r.status in ('signed', 'approved')), '{}') as signers
       from public.agreements a
       where a.workspace_id = $1 and a.${column} = $2 and a.deleted_at is null and a.status = 'completed' and a.completed_at is not null
       order by a.completed_at desc, a.id
       limit ${RECORD_AGREEMENT_LIMIT}`,
      [firm, id],
    ),
  ]);
  const now = new Date();
  const zone = reader.firm.timezone;
  return {
    client,
    signedCount: counts?.signed ?? 0,
    out: counts?.out ?? 0,
    drafts: counts?.drafts ?? 0,
    signed: signed.map((a) => {
      const at = new Date(a.completed_at);
      return {
        id: a.id,
        title: a.title,
        signers: andList(a.signers),
        value: money(a.value_cents, a.currency),
        when: docTime(at, now, zone),
        exact: exactTime(at, zone),
      };
    }),
  };
}

export async function recordAgreements(kind: "client" | "matter", id: string): Promise<RecordAgreements> {
  if (!UUID.test(id)) return EMPTY;
  const [agreements, onboarding] = await Promise.all([
    asViewer((q, viewer) => recordAgreementsOn(q, viewer, kind, id)),
    kind === "matter" ? matterOnboardings(id) : undefined,
  ]);
  return onboarding ? { ...agreements, onboarding } : agreements;
}
