import "server-only";
import {
  askedView,
  CLIENT_PROPERTIES,
  clientTable,
  CLIENT_VIEW_NAMES,
  CONFLICTS_STATUSES,
  ENGAGEMENT_STATUSES,
  FEE_TERMS,
  INDIVIDUAL_STATUS_NAMES,
  MATTER_STATUS_OPTIONS,
  MATTER_TABLE,
  MATTER_VIEW_NAMES,
  matterStageLabel,
  parseClientQuery,
  parseMatterQuery,
  parsePersonQuery,
  PERSON_PROPERTIES,
  PERSON_TABLE,
  PERSON_VIEW_NAMES,
  customKey,
  customName,
  customValueText,
  shownColumns,
  withCustomColumns,
  zonedParts,
  type CustomProperty,
  type TableColumn,
  type TableColumns,
  type XlsxCell,
} from "@spector/core";
import { viewerSeesBilling } from "@/server/billing/invoices";
import { getViewer } from "@/server/viewer";
import { listClients, type ClientRow } from "./clients";
import { firmProperties } from "./custom-properties";
import { segmentGone, type IndexRead, type RecordObject } from "./filters";
import { listMatters, type MatterRow } from "./matters";
import { firmMembers } from "./members";
import { listPeople, type PersonRow } from "./people";
import { resolveView, viewsFor } from "./views";

/*
 * An export, as HubSpot's Export view: the records the address's view, search and filters match, or
 * just the rows selected, in the table's order and with the table's columns. Each value is the
 * table's in words (a status's label, an attorney's name), without the table's shorthand: a count
 * of none is 0, an empty value is an empty cell, and days and times are dates a spreadsheet sorts.
 */

/** The most records one export holds; record_exports holds to the same. */
export const EXPORT_LIMIT = 10_000;
/** PostgREST answers with at most this many rows a read (max_rows in supabase/config.toml). */
const CHUNK = 1_000;

export interface ExportSheet {
  /** "Clients", "People" or "Matters": the sheet's name, and the file's. */
  title: string;
  /** The view the records came from, as its tab names it. */
  view: string;
  /** The saved view they came from, if any: the audit line names it only if the firm may see it. */
  viewId: string | null;
  header: string[];
  rows: XlsxCell[][];
}

export type Exported = { ok: true; sheet: ExportSheet } | { ok: false; reason: "view_missing" | "segment_missing" | "too_many" };

type Values<R> = Record<string, (row: R, timeZone: string) => XlsxCell>;

const TITLE: Record<RecordObject, string> = { client: "Clients", person: "People", matter: "Matters" };

const labelOf = (options: readonly { value: string; label: string }[], value: string | null) =>
  value === null ? null : (options.find((o) => o.value === value)?.label ?? value);
const optionsOf = (properties: readonly { key: string; options?: readonly { value: string; label: string }[] }[], key: string) =>
  properties.find((p) => p.key === key)?.options ?? [];

/** A moment on the firm's clock: a date and time Excel sorts, and "2026-12-05 14:30" in a CSV. */
const time = (at: string | null, timeZone: string): XlsxCell => (at ? zonedParts(new Date(at), timeZone) : null);
/** The firm's day a moment fell on. */
const day = (at: string, timeZone: string): XlsxCell => ({ date: zonedParts(new Date(at), timeZone).date });
/** A day the firm keeps as a day ("2021-03-15"). */
const kept = (date: string | null): XlsxCell => (date ? { date } : null);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const CLIENT_STATUS = optionsOf(CLIENT_PROPERTIES, "status");
const CONTACT_ROLES = optionsOf(PERSON_PROPERTIES, "contact_roles");
const PARTY_ROLES = optionsOf(PERSON_PROPERTIES, "party_roles");

const CLIENT_VALUES: Values<ClientRow> = {
  name: (r) => r.name,
  status: (r) => labelOf(CLIENT_STATUS, r.status),
  // Why it needs attention, as the cell's badges say it.
  attention: (r) =>
    [
      r.overdueInvoices ? plural(r.overdueInvoices, "overdue invoice", "overdue invoices") : null,
      r.overdueTasks ? plural(r.overdueTasks, "overdue task", "overdue tasks") : null,
      r.unansweredEmails ? (r.unansweredEmails === 1 ? "Email waiting" : `${r.unansweredEmails} emails waiting`) : null,
      r.stalledMatters ? plural(r.stalledMatters, "stalled matter", "stalled matters") : null,
    ]
      .filter(Boolean)
      .join(", ") || null,
  attorney: (r) => r.responsibleName,
  originating: (r) => r.originatingName,
  practice: (r) => r.practiceArea,
  matters: (r) => r.openMatters,
  intake: (r) => r.intakeMatters,
  last_activity: (r, tz) => time(r.lastActivityAt, tz),
  email: (r) => r.email,
  phone: (r) => r.phone,
  website: (r) => r.domain,
  industry: (r) => r.industry,
  source: (r) => r.source,
  // Its lines in one cell, as the table shows them.
  address: (r) => r.address?.replace(/\s*\n\s*/g, ", ") ?? null,
  // As the AI use cell says it: whether anyone has asked matters.
  ai_consent: (r) => (r.aiConsent === true ? "Allowed" : r.aiConsent === false ? "Declined" : "Not on file"),
  client_since: (r) => kept(r.clientSince),
  overdue_tasks: (r) => r.overdueTasks,
  unanswered_emails: (r) => r.unansweredEmails,
  stalled_matters: (r) => r.stalledMatters,
  due: (r) => r.dueCents / 100,
  created: (r, tz) => day(r.createdAt, tz),
};

const PERSON_VALUES: Values<PersonRow> = {
  name: (r) => r.name,
  email: (r) => r.email,
  phone: (r) => r.phone,
  title: (r) => (r.record === "client" ? null : r.title),
  company: (r) => (r.record === "client" ? null : r.company),
  client: (r) => (r.record === "client" && r.status ? INDIVIDUAL_STATUS_NAMES[r.status] : r.clientName),
  // Their roles at their client, then on the firm's matters, each once.
  roles: (r) =>
    [
      ...r.contactRoles.map((role) => labelOf(CONTACT_ROLES, role)),
      ...r.partyRoles.filter((role) => !(r.contactRoles as string[]).includes(role)).map((role) => labelOf(PARTY_ROLES, role)),
    ].join(", ") || null,
  last_activity: (r, tz) => time(r.lastActivityAt, tz),
  created: (r, tz) => day(r.createdAt, tz),
};

const MATTER_VALUES: Values<MatterRow> = {
  number: (r) => r.number,
  name: (r) => r.name,
  client: (r) => r.clientName,
  stage: (r) => matterStageLabel(r),
  status: (r) => labelOf(MATTER_STATUS_OPTIONS, r.status),
  lead: (r) => r.leadName,
  originating: (r) => r.originatingName,
  practice: (r) => r.practiceArea,
  jurisdiction: (r) => r.jurisdiction,
  fee_terms: (r) => labelOf(FEE_TERMS, r.feeTerms),
  conflicts: (r) => labelOf(CONFLICTS_STATUSES, r.conflictsStatus),
  engagement: (r) => labelOf(ENGAGEMENT_STATUSES, r.engagementStatus),
  next_task: (r, tz) => (r.nextTask ? (r.nextTask.dueAt ? `${r.nextTask.title} (due ${zonedParts(new Date(r.nextTask.dueAt), tz).date})` : r.nextTask.title) : null),
  opened: (r) => kept(r.openedOn),
  closed: (r) => kept(r.closedOn),
  last_activity: (r, tz) => time(r.lastActivityAt, tz),
  created: (r, tz) => day(r.createdAt, tz),
};

/** Reads every page of a list, a thousand rows at a time; too_many past the limit. */
async function readAll<R>(list: (page: number) => Promise<{ rows: R[]; total: number; page: number }>): Promise<R[] | null> {
  const rows: R[] = [];
  for (let page = 1; ; page++) {
    const read = await list(page);
    if (read.total > EXPORT_LIMIT) return null;
    // Records deleted meanwhile moved the end before this page: the list read an earlier one again.
    if (read.page !== page) return rows;
    rows.push(...read.rows);
    if (read.rows.length < CHUNK || rows.length >= read.total) return rows;
  }
}

/**
 * A table with the firm's own properties as columns, and each one's value as the table shows it: a choice's label,
 * a person's name, money and numbers as numbers, a date as a day. Only live properties are columns, so an archived
 * one's values are never written.
 */
async function withCustom<R extends { custom: Record<string, unknown> }>(
  object: RecordObject,
  table: TableColumns,
  values: Values<R>,
  cols: readonly { key: string }[] | null,
): Promise<{ table: TableColumns; values: Values<R> }> {
  if (!cols?.some((c) => customKey(c.key) !== null)) return { table, values };
  const defs: CustomProperty[] = await firmProperties(object);
  const names = defs.some((d) => d.type === "person") ? new Map((await firmMembers()).map((m) => [m.id, m.name])) : new Map<string, string>();
  const custom: Values<R> = {};
  for (const d of defs) {
    custom[customName(d.key)] = (r) => {
      const value = r.custom[d.key];
      if (value === null || value === undefined) return null;
      if ((d.type === "money" || d.type === "number") && typeof value === "number") return value;
      if (d.type === "date" && typeof value === "string") return { date: value };
      return customValueText(d, value, { nameOf: (id) => names.get(id) });
    };
  }
  return { table: withCustomColumns(table, defs), values: { ...values, ...custom } };
}

function sheetOf<R>(title: string, view: string, columns: readonly TableColumn[], values: Values<R>, rows: readonly R[], timeZone: string): ExportSheet {
  const shown = columns.filter((c) => values[c.key]);
  return {
    title,
    view,
    viewId: null,
    header: shown.map((c) => c.label),
    rows: rows.map((r) => shown.map((c) => values[c.key]!(r, timeZone))),
  };
}

/**
 * The sheet for an index's address (`params`, as the table reads it), or only the selected `ids` in
 * it. A saved view deleted since is refused: read as All, it would be every record in the firm.
 */
export async function exportRecords(object: RecordObject, params: string, ids: readonly string[] | null): Promise<Exported> {
  const address = new URLSearchParams(params);
  const viewer = await getViewer();
  const timeZone = viewer.firm.timezone;
  const read: IndexRead = { pageSize: CHUNK, ...(ids ? { ids } : {}) };
  const saved = askedView(address);
  const savedName = saved ? (await viewsFor(object)).find((v) => v.id === saved.id)?.name : undefined;
  const from = (sheet: ExportSheet): Exported => ({ ok: true, sheet: { ...sheet, viewId: savedName === undefined ? null : saved!.id } });

  if (object === "client") {
    const { query, missing } = await resolveView(object, address, parseClientQuery);
    if (missing) return { ok: false, reason: "view_missing" };
    if (await segmentGone(object, query)) return { ok: false, reason: "segment_missing" };
    const rows = await readAll((page) => listClients({ ...query, page }, read));
    if (!rows) return { ok: false, reason: "too_many" };
    const { table, values } = await withCustom("client", clientTable(await viewerSeesBilling()), CLIENT_VALUES, query.cols);
    const columns = shownColumns(table, query.cols, query.view);
    return from(sheetOf(TITLE.client, savedName ?? CLIENT_VIEW_NAMES[query.view], columns, values, rows, timeZone));
  }
  if (object === "person") {
    const { query, missing } = await resolveView(object, address, parsePersonQuery);
    if (missing) return { ok: false, reason: "view_missing" };
    if (await segmentGone(object, query)) return { ok: false, reason: "segment_missing" };
    const rows = await readAll((page) => listPeople({ ...query, page }, read));
    if (!rows) return { ok: false, reason: "too_many" };
    const { table, values } = await withCustom("person", PERSON_TABLE, PERSON_VALUES, query.cols);
    const columns = shownColumns(table, query.cols);
    return from(sheetOf(TITLE.person, savedName ?? PERSON_VIEW_NAMES[query.view], columns, values, rows, timeZone));
  }
  const { query, missing } = await resolveView(object, address, parseMatterQuery);
  if (missing) return { ok: false, reason: "view_missing" };
  if (await segmentGone(object, query)) return { ok: false, reason: "segment_missing" };
  const rows = await readAll((page) => listMatters({ ...query, page }, read));
  if (!rows) return { ok: false, reason: "too_many" };
  const { table, values } = await withCustom("matter", MATTER_TABLE, MATTER_VALUES, query.cols);
  const columns = shownColumns(table, query.cols);
  return from(sheetOf(TITLE.matter, savedName ?? MATTER_VIEW_NAMES[query.view], columns, values, rows, timeZone));
}

/** A cell in CSV's words: a day as "2026-12-05", a time as "2026-12-05 14:30", empty as "". */
export function csvText(cell: XlsxCell): string {
  if (cell === null) return "";
  if (typeof cell === "number") return String(cell);
  if (typeof cell === "string") return cell;
  return cell.time ? `${cell.date} ${cell.time}` : cell.date;
}

/** "Clients – Leads – 2026-12-07.csv", on the firm's calendar; a view's name keeps only what a file name can hold. */
export function exportFileName(sheet: Pick<ExportSheet, "title" | "view">, format: "csv" | "xlsx", now: Date, timeZone: string): string {
  const view = sheet.view
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return `${[sheet.title, view, zonedParts(now, timeZone).date].filter(Boolean).join(" – ")}.${format}`;
}
