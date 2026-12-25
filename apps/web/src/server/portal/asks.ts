import "server-only";
import type { RequestNoteKind, RequestState, RequestWants, UploadCheck } from "@spector/core/portal";
import { unstable_rethrow } from "next/navigation";
import { evidenceStore } from "@/lib/evidence-storage";
import { asViewer, call, row, rows } from "../sql";
import { UUID } from "./client";
import { refusal, type PortalChange } from "./people";

/*
 * What the firm asked clients for through the portal (Phase 3, Slice 4), as its members see and change it: read and
 * written as the signed-in member, so the matter's wall decides. Nothing is sent: asking gives a link to pass on.
 */

export interface AskedFile {
  id: string;
  name: string;
  bytes: number;
  pages: number | null;
  checks: UploadCheck[];
  covers: "all" | "part" | null;
  sent_at: string;
  /** The record it is, once it's filed; or the one the matter's Records already hold that's the same file. */
  record: string | null;
  already: boolean;
}

/** The latest request for a part of something a matter waits for. */
export interface PortalAsked {
  id: string;
  part_id: string;
  person: string;
  /** They've used a link for this client. */
  been: boolean;
  /** Whether it shows to them there now. */
  shows: boolean;
  /** They don't have the portal for this client any more. */
  off: boolean;
  wants: RequestWants;
  what: string;
  example: string | null;
  from: string | null;
  to: string | null;
  asked_by: string | null;
  asked_at: string;
  open_until: string;
  state: RequestState;
  opened_at: string | null;
  notes: { id: string; kind: RequestNoteKind; body: string | null; at: string; by: string | null }[];
  files: AskedFile[];
}

/** By part. Read apart from the page it shows on, which stands without it: empty when it can't be read. */
export async function portalAsked(partIds: readonly string[]): Promise<Map<string, PortalAsked>> {
  if (!partIds.length) return new Map();
  try {
    const asked = await asViewer((q) => call<PortalAsked[]>(q, "public.portal_asked($1::uuid[])", [partIds]));
    return new Map(asked.map((a) => [a.part_id, a]));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read what clients were asked for", err);
    return new Map();
  }
}

export interface Ask {
  matterId: string;
  /** Null for something the matter isn't waiting for yet. */
  partId: string | null;
  accessId: string;
  wants: RequestWants;
  what: string;
  example: string;
  /** Days, or empty. */
  from: string;
  to: string;
  until: string;
}

/** Where to send them: the request's page, or a link that signs them in first and opens it. */
export interface AskLink {
  path: string;
  name: string;
  email: string;
  /** The firm, as the message with it names it. */
  firm: string;
  openUntil: string;
  /** When the link signs them in: it works once, until then. */
  signsInUntil: string | null;
}
export type AskResult = { ok: true; link: AskLink } | { ok: false; message: string };

async function passOn(sql: string, params: unknown[]): Promise<AskResult> {
  try {
    return await asViewer(async (q, viewer) => {
      const r = await call<{ request: string; address: string; open_until: string; name: string; email: string; token: string | null; link_expires_at: string | null }>(q, sql, params);
      return {
        ok: true,
        link: {
          path: r.token ? `/portal/${r.address}/join/${r.token}?to=${r.request}` : `/portal/${r.address}/requests/${r.request}`,
          name: r.name,
          email: r.email,
          firm: viewer.firm.name,
          openUntil: r.open_until,
          signsInUntil: r.link_expires_at,
        },
      };
    });
  } catch (err) {
    return refusal(err);
  }
}

export async function askInPortal(a: Ask): Promise<AskResult> {
  if (![a.matterId, a.accessId, ...(a.partId === null ? [] : [a.partId])].every((id) => UUID.test(id))) return { ok: false, message: NOT_THERE };
  const asked = { wants: a.wants, what: a.what, example: a.example, from: a.from, to: a.to, until: a.until };
  return passOn("public.portal_ask($1, $2, $3, $4)", [a.matterId, a.partId, a.accessId, JSON.stringify(asked)]);
}

/** The same, for someone asked already. A link that signs them in takes the place of any they haven't used. */
export const requestLink = async (id: string): Promise<AskResult> => (UUID.test(id) ? passOn("public.portal_request_link($1)", [id]) : { ok: false, message: NOT_THERE });

const NOT_THERE = "That isn't there any more. Refresh the page.";

async function change(sql: string, id: string, ...rest: unknown[]): Promise<PortalChange> {
  if (!UUID.test(id)) return { ok: false, message: NOT_THERE };
  try {
    await asViewer((q) => q.query(`select ${sql}`, [id, ...rest]));
    return { ok: true };
  } catch (err) {
    return refusal(err);
  }
}
export const keepRequestOpen = (id: string, day: string) => change("public.portal_request_until($1, nullif($2, '')::date)", id, day);
export const answerRequest = (id: string, words: string) => change("public.portal_request_reply($1, $2)", id, words);
export const stopAsking = (id: string) => change("public.portal_request_close($1)", id);

/** How long a link to a client's file opens it. */
const READ_SECONDS = 120;

/** Where a file a client sent opens, for whoever can open its matter. */
export async function sentFileLink(uploadId: string): Promise<string | null> {
  if (!UUID.test(uploadId)) return null;
  const path = await asViewer((q) =>
    row<{ path: string }>(q, "select workspace_id::text || '/' || matter_id::text || '/' || id::text || '.pdf' as path from public.portal_uploads where id = $1 and removed_at is null", [uploadId]),
  );
  return path ? ((await evidenceStore()?.signRead(path.path, READ_SECONDS)) ?? null) : null;
}

/** The records a part's files became when it was accepted, that nothing has read yet. Empty when they can't be listed: the part is accepted all the same. */
export async function filedUnread(partId: string): Promise<string[]> {
  try {
    const found = await asViewer((q) =>
      rows<{ id: string }>(
        q,
        `select f.id from public.portal_requests r join public.portal_uploads u on u.request_id = r.id join public.evidence_files f on f.id = u.id
         where r.part_id = $1 and r.state = 'accepted' and f.status = 'queued' and f.removed_at is null`,
        [partId],
      ),
    );
    return found.map((f) => f.id);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not list what was filed for a client's answer", err);
    return [];
  }
}
