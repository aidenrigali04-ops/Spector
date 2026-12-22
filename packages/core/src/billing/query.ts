import { isDay } from "./dates";
import { MAX_CENTS } from "./money";

/*
 * The invoices list's address (M5): its tab, search, filters, sort and page, read from and written to the URL.
 * Anything unknown or malformed is dropped, so a hand-edited address shows a list, never an error. Browser-safe.
 */

export const INVOICE_TABS = ["all", "draft", "outstanding", "past_due", "paid"] as const;
export type InvoiceTab = (typeof INVOICE_TABS)[number];

export const INVOICE_TAB_LABELS: Record<InvoiceTab, string> = {
  all: "All",
  draft: "Draft",
  outstanding: "Outstanding",
  past_due: "Past due",
  paid: "Paid",
};

export const INVOICE_SORTS = ["created_desc", "created_asc", "due_asc", "due_desc", "amount_desc", "amount_asc", "number_desc", "number_asc"] as const;
export type InvoiceSort = (typeof INVOICE_SORTS)[number];

export const INVOICE_PAGE_SIZE = 25;

export interface InvoiceQuery {
  tab: InvoiceTab;
  search: string;
  clientId: string | null;
  matterId: string | null;
  createdFrom: string | null;
  createdTo: string | null;
  dueFrom: string | null;
  dueTo: string | null;
  amountMinCents: number | null;
  amountMaxCents: number | null;
  sort: InvoiceSort;
  page: number;
}

export const DEFAULT_INVOICE_QUERY: InvoiceQuery = {
  tab: "all",
  search: "",
  clientId: null,
  matterId: null,
  createdFrom: null,
  createdTo: null,
  dueFrom: null,
  dueTo: null,
  amountMinCents: null,
  amountMaxCents: null,
  sort: "created_desc",
  page: 1,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: string | null) => (v && UUID.test(v) ? v.toLowerCase() : null);
const day = (v: string | null) => (v && isDay(v) ? v : null);
const cents = (v: string | null) => {
  if (!v || !/^\d{1,10}$/.test(v)) return null;
  const n = Number(v);
  return n <= MAX_CENTS ? n : null;
};

export function parseInvoiceQuery(params: URLSearchParams): InvoiceQuery {
  const tab = params.get("tab");
  const sort = params.get("sort");
  const page = params.get("page");
  return {
    tab: (INVOICE_TABS as readonly string[]).includes(tab ?? "") ? (tab as InvoiceTab) : "all",
    search: (params.get("q") ?? "").trim().slice(0, 200),
    clientId: uuid(params.get("client")),
    matterId: uuid(params.get("matter")),
    createdFrom: day(params.get("created_from")),
    createdTo: day(params.get("created_to")),
    dueFrom: day(params.get("due_from")),
    dueTo: day(params.get("due_to")),
    amountMinCents: cents(params.get("amount_min")),
    amountMaxCents: cents(params.get("amount_max")),
    sort: (INVOICE_SORTS as readonly string[]).includes(sort ?? "") ? (sort as InvoiceSort) : "created_desc",
    page: page && /^\d{1,6}$/.test(page) && Number(page) >= 1 ? Number(page) : 1,
  };
}

/** The address for a query, with nothing written for a default, so the plain list's address stays plain. */
export function invoiceQueryToParams(query: InvoiceQuery): URLSearchParams {
  const p = new URLSearchParams();
  if (query.tab !== "all") p.set("tab", query.tab);
  if (query.search) p.set("q", query.search);
  if (query.clientId) p.set("client", query.clientId);
  if (query.matterId) p.set("matter", query.matterId);
  if (query.createdFrom) p.set("created_from", query.createdFrom);
  if (query.createdTo) p.set("created_to", query.createdTo);
  if (query.dueFrom) p.set("due_from", query.dueFrom);
  if (query.dueTo) p.set("due_to", query.dueTo);
  if (query.amountMinCents !== null) p.set("amount_min", String(query.amountMinCents));
  if (query.amountMaxCents !== null) p.set("amount_max", String(query.amountMaxCents));
  if (query.sort !== "created_desc") p.set("sort", query.sort);
  if (query.page > 1) p.set("page", String(query.page));
  return p;
}

/** How many filters are in force, not counting the tab, search, sort or page. */
export function invoiceFilterCount(query: InvoiceQuery): number {
  return [
    query.clientId,
    query.matterId,
    query.createdFrom ?? query.createdTo,
    query.dueFrom ?? query.dueTo,
    query.amountMinCents ?? query.amountMaxCents,
  ].filter((v) => v !== null).length;
}
