import "server-only";
import { DEFAULT_AGREEMENTS_QUERY } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import type { PreviewLine } from "../docs/queries";
import { row, rows } from "../sql";
import { listAgreementsOn, listAgreementTemplatesOn, ONLY_BLANKS, type AgreementReader, type AgreementRow, type AgreementTemplate } from "./queries";

/*
 * What the document desk shows beside the list: the agreements waiting on the reader, each with why, and the first
 * lines of each agreement for its page. Read as the reader, as every list is.
 */

/** An agreement only the reader can move on: to sign or approve, to approve before it's sent, or sent back to change. */
export interface WaitingOnYou extends AgreementRow {
  why: "sign" | "approval" | "changes";
  /** Who asked for the approval, or who asked for the changes. */
  asked_by: string | null;
  /** What they said. */
  note: string | null;
}

/** The most the desk shows; past it, "Show all". */
const WAITING_LIMIT = 4;

const FIRST: WaitingOnYou["why"][] = ["sign", "approval", "changes"];

/** What waits on the reader: what they sign first (soonest to expire first), then approvals, then changes asked for. */
export async function waitingOnYouOn(q: Queryable, reader: AgreementReader, limit = WAITING_LIMIT): Promise<{ items: WaitingOnYou[]; total: number }> {
  // The same set "Show all" lists, so the count is what it shows; what they sign first, so however many wait, the one
  // that expires soonest is among those read.
  const { agreements, counts } = await listAgreementsOn(
    q,
    reader,
    { ...DEFAULT_AGREEMENTS_QUERY, owner: "turn" },
    50,
    "status = 'draft', expires_at nulls last, last_activity_at desc, id",
  );
  const drafts = agreements.filter((a) => a.status === "draft").map((a) => a.id);
  const asked =
    drafts.length === 0
      ? []
      : await rows<{ agreement_id: string; by: string | null; note: string | null }>(
          q,
          `select x.agreement_id, coalesce(nullif(p.display_name, ''), p.email) as by,
             case when x.status = 'changes' then x.decision_note else x.note end as note
           from public.agreement_approvals x
           left join public.profiles p on p.id = case when x.status = 'changes' then x.approver_id else x.requested_by end
           where x.workspace_id = $1 and x.agreement_id = any($2::uuid[]) and x.status in ('pending', 'changes')`,
          [reader.firm.id, drafts],
        );
  const from = new Map(asked.map((x) => [x.agreement_id, x]));
  const never = "9999";
  const items = agreements
    .map((a): WaitingOnYou => {
      const why = a.status !== "draft" ? "sign" : a.approval_hold === "changes" ? "changes" : "approval";
      return { ...a, why, asked_by: from.get(a.id)?.by ?? null, note: from.get(a.id)?.note ?? null };
    })
    .sort(
      (a, b) =>
        FIRST.indexOf(a.why) - FIRST.indexOf(b.why) ||
        (a.why === "sign" ? (a.expires_at ?? never).localeCompare(b.expires_at ?? never) : 0),
    );
  return { items: items.slice(0, limit), total: counts.all };
}

/** The templates to start from, the ones the firm has made the most agreements from first; then its own, then Spector's. */
export async function templatesToStartOn(q: Queryable, reader: AgreementReader): Promise<AgreementTemplate[]> {
  const templates = await listAgreementTemplatesOn(q, reader);
  const used = await rows<{ template_id: string; n: number }>(
    q,
    "select template_id, count(*)::int as n from public.agreements where workspace_id = $1 and template_id is not null group by template_id",
    [reader.firm.id],
  );
  const uses = new Map(used.map((u) => [u.template_id, u.n]));
  return templates.sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
}

/** How much of an agreement's text its page on the desk reads. */
const PREVIEW_CHARS = 900;
const PREVIEW_LINES = 10;

/** A text's first lines as a page shows them: its title first, the fields people fill left out. */
export function pageLines(text: string): PreviewLine[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !ONLY_BLANKS.test(line))
    .slice(0, PREVIEW_LINES)
    .map((line, i) => ({ heading: i === 0 && line.length <= 80, text: line.slice(0, 200) }));
}

/** The first lines of each of these agreements, by id. */
export async function previewsOn(q: Queryable, reader: AgreementReader, ids: string[]): Promise<Record<string, PreviewLine[]>> {
  if (ids.length === 0) return {};
  const found = await rows<{ id: string; text: string }>(
    q,
    `select id, left(body_text, ${PREVIEW_CHARS}) as text from public.agreements where workspace_id = $1 and id = any($2::uuid[]) and deleted_at is null`,
    [reader.firm.id, ids],
  );
  return Object.fromEntries(found.map((a) => [a.id, pageLines(a.text)]));
}

/** Whether the firm has any agreement the reader can see: an empty desk of their own says where the others are. */
export async function firmHasAgreementsOn(q: Queryable, reader: AgreementReader): Promise<boolean> {
  return (await row(q, "select 1 from public.agreements where workspace_id = $1 and deleted_at is null limit 1", [reader.firm.id])) !== null;
}
