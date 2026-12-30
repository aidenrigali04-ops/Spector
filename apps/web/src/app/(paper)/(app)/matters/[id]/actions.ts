"use server";

import { FactKind, FactProposal } from "@spector/core";
import {
  addFact,
  classifyFact,
  correctFact,
  FACT_CLASSIFICATIONS,
  FACT_REASON_MAX,
  FACT_LABEL_MAX,
  FACT_SOURCE_KINDS,
  FACT_SOURCE_REF_MAX,
  FACT_SOURCE_TITLE_MAX,
  FACT_VALUE_MAX,
  getConversation,
  isUuid,
  listQuotablePages,
  listQuotableRecords,
  recordPageText,
  setFactRetired,
  setFactSource,
  FACT_PASSAGE_MAX,
  type FactSourceResult,
  type QuotablePage,
  type QuotableRecord,
  type SpectorDb,
  type FactChange,
  type FactVersionResult,
} from "@spector/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/firm/form-bits";
import {
  FACT_FAILED_COPY,
  FACT_LABEL_REQUIRED,
  FACT_LABEL_TOO_LONG,
  FACT_CONFLICT_COPY,
  FACT_NEEDS_ATTORNEY_COPY,
  FACT_NEEDS_SOURCE_COPY,
  FACT_NOT_FOUND_COPY,
  FACT_REASON_REQUIRED,
  FACT_REASON_TOO_LONG,
  FACT_UNCHANGED_COPY,
  FACT_VALUE_REQUIRED,
  FACT_VALUE_TOO_LONG,
  fromLabel,
  noteLabel,
  SELECTION_TOO_LONG,
  SOURCE_FAILED_COPY,
  SOURCE_KEPT_COPY,
  SOURCE_MOVED_COPY,
  SOURCE_NO_PAGE_COPY,
  SOURCE_PASSAGE_REQUIRED,
  SOURCE_SAME_COPY,
  SOURCE_TOO_LONG,
  SOURCE_UNREAD_COPY,
  type ApproveFactResult,
} from "@/lib/fact-sheet-copy";
import { firmContext } from "@/lib/firm";
import { refAllowed, textInSource, type SourceTexts } from "@/lib/selection-source";
import { errorSummary } from "@/lib/error-summary";
import { viewOnlyWords } from "@/server/crm/view-only";

/**
 * The matter fact sheet's writes (C5). Each runs as the signed-in member; the database decides who may
 * change what and writes the matter's activity line. A fact or matter the member can't read (walled) and
 * a missing one answer the same FACT_NOT_FOUND_COPY. Signed out: /sign-in; firm database off: not found.
 */

const Id = z.string().refine(isUuid);
const Label = z
  .string()
  .trim()
  .min(1, FACT_LABEL_REQUIRED)
  .max(FACT_LABEL_MAX, FACT_LABEL_TOO_LONG);
const Value = z
  .string()
  .trim()
  .min(1, FACT_VALUE_REQUIRED)
  .max(FACT_VALUE_MAX, FACT_VALUE_TOO_LONG);
const Fields = z.object({ kind: FactKind, label: Label, value: Value });
const Reason = z.string().trim().min(1, FACT_REASON_REQUIRED).max(FACT_REASON_MAX, FACT_REASON_TOO_LONG);
/** A change to a fact names the fact, the page to refresh, the version the member was looking at, and why. */
const Change = z.object({ factId: Id, matterId: Id, expectedVersion: Id, reason: Reason });

const field = (data: FormData, name: string) => {
  const v = data.get(name);
  return typeof v === "string" ? v : "";
};

/** The first field error as the form shows it; a bad id or kind is not something the person typed. */
function fieldError(err: z.ZodError): FormState {
  const issue = err.issues[0];
  const at = issue?.path[0];
  if (issue && (at === "label" || at === "value" || at === "reason")) return { error: issue.message, field: at };
  return { error: FACT_NOT_FOUND_COPY };
}

async function change(matterId: string, run: () => Promise<FactChange>): Promise<FormState> {
  try {
    if ((await run()) !== "ok") return { error: FACT_NOT_FOUND_COPY };
  } catch (err) {
    const words = viewOnlyWords(err);
    if (words) return { error: words };
    console.error("Changing the fact sheet failed", errorSummary(err));
    return { error: FACT_FAILED_COPY };
  }
  revalidatePath(`/matters/${matterId}`, "layout");
  return undefined;
}

/** What a new fact may be labelled: never verified, which is a later decision with a source. */
const ADD_LABELS = ["client_reported", "attorney_interpretation", "unresolved"] as const;

/** "Add a fact": fields `matterId`, `kind`, `label`, `value`, `classification` (unresolved when left out). */
export async function addFactAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = Fields.extend({ matterId: Id, classification: z.enum(ADD_LABELS).catch("unresolved") }).safeParse({
    matterId: field(data, "matterId"),
    classification: field(data, "classification"),
    kind: field(data, "kind"),
    label: field(data, "label"),
    value: field(data, "value"),
  });
  if (!parsed.success) return fieldError(parsed.error);
  const { matterId, ...input } = parsed.data;
  return change(matterId, () => addFact(db, member, matterId, input));
}

/** What a refused change says. A conflict saved nothing: the page is refreshed so the member sees the newer version. */
const REFUSED: Partial<Record<FactVersionResult, string>> = {
  conflict: FACT_CONFLICT_COPY,
  // The fields were checked before the database was asked, so what it refuses here is a change that changes nothing.
  invalid: FACT_UNCHANGED_COPY,
  needs_attorney: FACT_NEEDS_ATTORNEY_COPY,
  needs_source: FACT_NEEDS_SOURCE_COPY,
};

async function changeVersion(matterId: string, run: () => Promise<FactVersionResult>): Promise<FormState> {
  let result: FactVersionResult;
  try {
    result = await run();
  } catch (err) {
    const words = viewOnlyWords(err);
    if (words) return { error: words };
    console.error("Changing a fact failed", errorSummary(err));
    return { error: FACT_FAILED_COPY };
  }
  if (result === "saved" || result === "conflict") revalidatePath(`/matters/${matterId}`, "layout");
  if (result === "saved") return undefined;
  return { error: REFUSED[result] ?? FACT_NOT_FOUND_COPY };
}

const changeFields = (data: FormData) => ({
  factId: field(data, "factId"),
  matterId: field(data, "matterId"),
  expectedVersion: field(data, "expectedVersion"),
  reason: field(data, "reason"),
});

/** "Edit": the change's fields with `kind`, `label`, `value`. Saved as a new version; the old one is kept. */
export async function correctFactAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = Change.extend(Fields.shape).safeParse({
    ...changeFields(data),
    kind: field(data, "kind"),
    label: field(data, "label"),
    value: field(data, "value"),
  });
  if (!parsed.success) return fieldError(parsed.error);
  const { factId, matterId, ...input } = parsed.data;
  return changeVersion(matterId, () => correctFact(db, member, factId, input));
}

/** "Change label": the change's fields with `classification`. Verified needs an attorney and a source; the database decides. */
export async function classifyFactAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = Change.extend({ classification: z.enum(FACT_CLASSIFICATIONS) }).safeParse({
    ...changeFields(data),
    classification: field(data, "classification"),
  });
  if (!parsed.success) return fieldError(parsed.error);
  const { factId, matterId, ...input } = parsed.data;
  return changeVersion(matterId, () => classifyFact(db, member, factId, input));
}

/** "Retire" and "Restore": the change's fields with `retired` ("true" or "false"). A fact is never deleted. */
export async function retireFactAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = Change.extend({ retired: z.enum(["true", "false"]) }).safeParse({
    ...changeFields(data),
    retired: field(data, "retired"),
  });
  if (!parsed.success) return fieldError(parsed.error);
  const { factId, matterId, retired, ...input } = parsed.data;
  return changeVersion(matterId, () => setFactRetired(db, member, factId, { ...input, retired: retired === "true" }));
}

type Read<T> = ({ ok: true } & T) | { ok: false; error: string };

/** One read for "Add source", as the member: a matter or record they can't read is empty, like a missing one. */
async function readForSource<T>(run: (db: SpectorDb, member: { userId: string; firmId: string }) => Promise<T>): Promise<Read<{ found: T }>> {
  const { db, member } = await firmContext();
  try {
    return { ok: true, found: await run(db, member) };
  } catch (err) {
    console.error("Reading records for a fact's source failed", errorSummary(err));
    return { ok: false, error: SOURCE_UNREAD_COPY };
  }
}

/** "Add source": the matter's records that have text to link. */
export async function factSourceRecords(matterId: string): Promise<Read<{ found: QuotableRecord[] }>> {
  return readForSource((db, member) => listQuotableRecords(db, member, matterId));
}

/** The pages of one record that have text, without it. */
export async function factSourcePages(fileId: string): Promise<Read<{ found: QuotablePage[] }>> {
  return readForSource((db, member) => listQuotablePages(db, member, fileId));
}

/** One page's text as it stands; null when it's no longer there to read. */
export async function factSourceText(fileId: string, pageNo: number): Promise<Read<{ found: { id: string; text: string } | null }>> {
  return readForSource(async (db, member) => {
    const page = await recordPageText(db, member, fileId, pageNo);
    return page && { id: page.id, text: page.text };
  });
}

const SOURCE_REFUSED: Partial<Record<FactSourceResult, string>> = {
  conflict: FACT_CONFLICT_COPY,
  // The passage was checked before the database was asked, so what it refuses here is the source the fact already has.
  invalid: SOURCE_SAME_COPY,
  has_source: SOURCE_KEPT_COPY,
  no_page: SOURCE_NO_PAGE_COPY,
  moved: SOURCE_MOVED_COPY,
};
const Passage = z.object({ pageId: Id, start: z.number().int().min(0), end: z.number().int().min(1), quote: z.string().min(1) });

/**
 * "Link passage": a passage of the matter's records becomes a typed-in fact's source, in place of one linked before; null
 * takes it off. The database checks the words against the page and keeps the change as a version of the fact.
 */
export async function linkFactSource(input: {
  matterId: string;
  factId: string;
  expectedVersion: string;
  passage: { pageId: string; start: number; end: number; quote: string } | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { db, member } = await firmContext();
  const parsed = z.object({ matterId: Id, factId: Id, expectedVersion: Id, passage: z.unknown() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: FACT_NOT_FOUND_COPY };
  const { matterId, factId, expectedVersion } = parsed.data;
  let passage: z.infer<typeof Passage> | null = null;
  if (input.passage !== null) {
    const p = Passage.safeParse(input.passage);
    if (!p.success || p.data.end <= p.data.start || !p.data.quote.trim()) return { ok: false, error: SOURCE_PASSAGE_REQUIRED };
    if (p.data.quote.length > FACT_PASSAGE_MAX) return { ok: false, error: SOURCE_TOO_LONG };
    passage = p.data;
  }
  let result: FactSourceResult;
  try {
    result = await setFactSource(db, member, factId, { expectedVersion, passage });
  } catch (err) {
    const words = viewOnlyWords(err);
    if (words) return { ok: false, error: words };
    console.error("Linking a fact's source failed", errorSummary(err));
    return { ok: false, error: SOURCE_FAILED_COPY };
  }
  if (result === "saved" || result === "conflict") revalidatePath(`/matters/${matterId}`, "layout");
  return result === "saved" ? { ok: true } : { ok: false, error: SOURCE_REFUSED[result] ?? FACT_NOT_FOUND_COPY };
}

/**
 * "Add" on a proposal under a matter chat's answer: the member approves it, and only now is it stored, with
 * its quote. Announce PROPOSAL_ADDED_COPY on `{ ok: true }`.
 */
export async function approveFactAction(
  matterId: string,
  proposal: FactProposal,
): Promise<ApproveFactResult> {
  const { db, member } = await firmContext();
  const parsed = z
    .object({
      matterId: Id,
      proposal: FactProposal.extend({
        label: Label,
        value: Value,
        quote: z
          .string()
          .trim()
          .max(FACT_VALUE_MAX * 4),
      }),
    })
    .safeParse({ matterId, proposal });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue?.path[1];
    return {
      ok: false,
      error: issue && (at === "label" || at === "value") ? issue.message : FACT_NOT_FOUND_COPY,
    };
  }
  const { kind, label, value, quote } = parsed.data.proposal;
  const state = await change(parsed.data.matterId, () =>
    addFact(db, member, parsed.data.matterId, { kind, label, value, sourceQuote: quote || null }),
  );
  return state?.error ? { ok: false, error: state.error } : { ok: true };
}

const SelectionSource = z
  .object({
    kind: z.enum(FACT_SOURCE_KINDS),
    ref: z.string().trim().min(1).max(FACT_SOURCE_REF_MAX),
    title: z.string().trim().min(1).max(FACT_SOURCE_TITLE_MAX),
  })
  .refine(refAllowed);

/** The real readers for `textInSource`: each as the signed-in member, so a wall or another visitor's check reads as nothing. */
function sourceTexts(
  db: SpectorDb,
  member: Awaited<ReturnType<typeof firmContext>>["member"],
): SourceTexts {
  return {
    async chat(id) {
      const chat = await getConversation(db, member, id);
      return chat
        ? chat.messages.filter((m) => m.role === "assistant").map((m) => m.content)
        : null;
    },
    async check(id) {
      const { readableRunEvents } = await import("@/lib/selection-texts");
      return readableRunEvents(id);
    },
    async opinion(clusterId) {
      const { opinionText } = await import("@/lib/selection-texts");
      return opinionText(clusterId);
    },
  };
}

/**
 * "Add to client context": the selected text, word for word, on the matter's fact sheet, with where it came
 * from (a case, a check or a chat). The source link is checked by kind (a CourtListener https link, or a
 * check's or chat's path in Spector), and the text is checked against that source on the server: found word
 * for word, it is kept as a quote ("From <title>"); not found, or the source can't be read, it is kept as
 * the member's note ("Note on <title>"), never presented as a quote. The member is its approver; the
 * database stamps when, follows the matter's wall and writes the activity line.
 */
export async function addToClientContextAction(
  matterId: string,
  selection: { text: string; source: { kind: string; ref: string; title: string } },
): Promise<ApproveFactResult> {
  const { db, member } = await firmContext();
  const parsed = z
    .object({
      matterId: Id,
      text: z.string().trim().min(1, FACT_VALUE_REQUIRED).max(FACT_VALUE_MAX, SELECTION_TOO_LONG),
      source: SelectionSource,
    })
    .safeParse({ matterId, ...selection });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.path[0] === "text" ? issue.message : FACT_NOT_FOUND_COPY };
  }
  const { text, source } = parsed.data;
  let quoted = false;
  try {
    quoted = await textInSource(text, source, sourceTexts(db, member));
  } catch (err) {
    // A source that can't be read is no proof: the text is kept as the member's note.
    console.error("Checking a selection against its source failed", errorSummary(err));
  }
  const state = await change(parsed.data.matterId, () =>
    addFact(db, member, parsed.data.matterId, {
      kind: "other",
      label: quoted ? fromLabel(source.title) : noteLabel(source.title),
      value: text,
      sourceQuote: quoted ? text : null,
      source,
    }),
  );
  if (state?.error) return { ok: false, error: state.error };
  return quoted ? { ok: true } : { ok: true, note: true };
}
