import "server-only";
import { formatFixes, QUIET_CLIENT_DAYS, QUIET_LEAD_DAYS, type FormatRule } from "@spector/core";
import { asViewer, rows } from "@/server/sql";
import { hubspotDifferences, type HubspotDifference } from "./hubspot-differences";

/*
 * The data quality list (Task 33c), read as the signed-in person, so a record behind a wall they're outside
 * is never listed: formatting fixes (by @spector/core's rules), people at a client with no role, and clients
 * gone quiet; and, where some came from HubSpot, the details that aren't what HubSpot has. Each is a suggestion;
 * the page accepts it through saveProperty. What someone in the firm dismissed stays out while its value is the
 * one they dismissed.
 */

export type QualityObject = "client" | "person";

/** One property that could be written better. */
export interface FormatRow {
  object: QualityObject;
  id: string;
  /** The record's name as it's written now. */
  name: string;
  property: string;
  from: string;
  to: string;
  rules: FormatRule[];
}

/** A person at a client with no role there. */
export interface RoleRow {
  id: string;
  name: string;
  title: string | null;
  client: { id: string; name: string };
}

/** A client gone quiet: a lead with no activity in 90 days, or a client with no open matter and none in a year. */
export interface StaleRow {
  id: string;
  name: string;
  status: "lead" | "client";
  lastActivityAt: string | null;
  createdAt: string;
  /** When it was last active, or added if never: what a dismissal is kept against. */
  since: string;
  reason: "lead" | "quiet";
}

export interface DataQuality {
  formatting: FormatRow[];
  roles: RoleRow[];
  stale: StaleRow[];
  /** Null in a firm that has brought nothing in from HubSpot: its page doesn't mention it. */
  hubspot: HubspotDifference[] | null;
  /** Which lists hold more than they show. */
  limited: { formatting: boolean; roles: boolean; stale: boolean; hubspot: boolean };
}

/** The most rows a list shows at once. */
export const QUALITY_LIMIT = 500;

/** Records read for formatting, per kind: more than the list shows, since some have nothing to fix. */
const SCAN = 2000;

// A broad first pass in the database; @spector/core decides what's a fix. A US number not yet written "(555) 010-0142".
const PHONE = `(phone is not null and length(regexp_replace(phone, '\\D', '', 'g')) in (10, 11) and phone !~ '^\\(\\d{3}\\) \\d{3}-\\d{4}$')`;
const SPACED = (column: string) => `(${column} ~ '\\s\\s' or ${column} ~ '^\\s' or ${column} ~ '\\s$')`;
const ONE_CASE = (column: string) => `(${column} ~ '[[:alpha:]].*[[:alpha:]]' and (${column} = lower(${column}) or ${column} = upper(${column})))`;

interface Dismissal {
  object: QualityObject;
  record_id: string;
  issue: string;
  value: unknown;
}

const key = (object: string, id: string, issue: string) => `${object}:${id}:${issue}`;

export async function dataQuality(at?: Date): Promise<DataQuality> {
  return asViewer(async (q, viewer) => {
    // The clock is read after the session cookie, so the page renders on request (Cache Components refuses a
    // `new Date()` read while prerendering).
    const now = at ?? new Date();
    const firm = viewer.firm.id;
    const [clients, people, roleless, quiet, dismissals] = await Promise.all([
      rows<{ id: string; name: string; email: string | null; phone: string | null }>(
        q,
        `select id, name, email, phone from public.clients
         where workspace_id = $1 and deleted_at is null
           and (${SPACED("name")} or (name ~ '[[:alpha:]].*[[:alpha:]]' and name = lower(name)) or email ~ '[[:upper:]]' or ${PHONE})
         order by name_folded, id limit ${SCAN}`,
        [firm],
      ),
      rows<{ id: string; first_name: string; last_name: string | null; email: string | null; phone: string | null; title: string | null; company: string | null }>(
        q,
        `select id, first_name, last_name, email, phone, title, company from public.people
         where workspace_id = $1 and deleted_at is null
           and (${SPACED("first_name")} or ${SPACED("last_name")} or ${ONE_CASE("first_name")} or ${ONE_CASE("last_name")}
                or ${SPACED("title")} or ${SPACED("company")} or email ~ '[[:upper:]]' or ${PHONE})
         order by name_folded, id limit ${SCAN}`,
        [firm],
      ),
      rows<RoleRow>(
        q,
        `select p.id, concat_ws(' ', p.first_name, p.last_name) as name, p.title, json_build_object('id', c.id, 'name', c.name) as client
         from public.people p join public.clients c on c.id = p.client_id and c.deleted_at is null
         where p.workspace_id = $1 and p.deleted_at is null and p.client_roles = '{}'
         order by c.name_folded, p.name_folded, p.id limit ${QUALITY_LIMIT + 1}`,
        [firm],
      ),
      rows<StaleRow>(
        q,
        `select id, name, status, last_activity_at as "lastActivityAt", created_at as "createdAt",
                coalesce(last_activity_at, created_at) as since,
                case when status = 'lead' then 'lead' else 'quiet' end as reason
         from public.client_index
         where workspace_id = $1
           and ((status = 'lead' and coalesce(last_activity_at, created_at) < $2::timestamptz - make_interval(days => ${QUIET_LEAD_DAYS}))
             or (status = 'client' and open_matters = 0 and coalesce(last_activity_at, created_at) < $2::timestamptz - make_interval(days => ${QUIET_CLIENT_DAYS})))
         order by coalesce(last_activity_at, created_at), id limit ${QUALITY_LIMIT + 1}`,
        [firm, now.toISOString()],
      ),
      rows<Dismissal>(q, "select object, record_id, issue, value from public.data_quality_dismissals where workspace_id = $1", [firm]),
    ]);

    const differing = await hubspotDifferences(q, firm);
    const dismissed = new Map(dismissals.map((d) => [key(d.object, d.record_id, d.issue), d.value]));
    const kept = (object: QualityObject, id: string, issue: string, value: unknown) => {
      const was = dismissed.get(key(object, id, issue));
      return was === undefined || JSON.stringify(was) !== JSON.stringify(value);
    };

    const formatting = [
      ...clients.flatMap((c) => formatFixes("client", c).map((f): FormatRow => ({ object: "client", id: c.id, name: c.name, ...f }))),
      ...people.flatMap((p) => {
        const name = [p.first_name, p.last_name].filter(Boolean).join(" ");
        return formatFixes("person", p).map((f): FormatRow => ({ object: "person", id: p.id, name, ...f }));
      }),
    ].filter((f) => kept(f.object, f.id, `format:${f.property}`, f.from));
    const roles = roleless.filter((r) => kept("person", r.id, "roles", []));
    const stale = quiet.filter((s) => kept("client", s.id, "stale", s.since));

    return {
      formatting: formatting.slice(0, QUALITY_LIMIT),
      roles: roles.slice(0, QUALITY_LIMIT),
      stale: stale.slice(0, QUALITY_LIMIT),
      hubspot: differing && differing.rows.slice(0, QUALITY_LIMIT),
      limited: {
        formatting: formatting.length > QUALITY_LIMIT || clients.length === SCAN || people.length === SCAN,
        roles: roleless.length > QUALITY_LIMIT,
        stale: quiet.length > QUALITY_LIMIT,
        hubspot: Boolean(differing && (differing.limited || differing.rows.length > QUALITY_LIMIT)),
      },
    };
  });
}
