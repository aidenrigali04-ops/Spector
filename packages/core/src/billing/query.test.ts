import { describe, expect, it } from "vitest";
import { DEFAULT_INVOICE_QUERY, invoiceFilterCount, invoiceQueryToParams, parseInvoiceQuery, type InvoiceQuery } from "./query";

const CLIENT = "5eed0000-0000-4000-8000-00000000c001";
const MATTER = "5eed0000-0000-4000-8000-00000000a773";

describe("the invoices list's address", () => {
  it("parseInvoiceQuery drops unknown or malformed values and round-trips through invoiceQueryToParams", () => {
    expect(parseInvoiceQuery(new URLSearchParams(""))).toEqual(DEFAULT_INVOICE_QUERY);
    expect(invoiceQueryToParams(DEFAULT_INVOICE_QUERY).toString()).toBe("");

    const full: InvoiceQuery = {
      tab: "past_due",
      search: "acme lease",
      clientId: CLIENT,
      matterId: MATTER,
      createdFrom: "2026-02-01",
      createdTo: "2026-12-31",
      dueFrom: "2026-03-01",
      dueTo: "2027-01-31",
      amountMinCents: 100_000,
      amountMaxCents: 5_000_000,
      sort: "amount_desc",
      page: 3,
    };
    expect(parseInvoiceQuery(invoiceQueryToParams(full))).toEqual(full);
    expect(invoiceFilterCount(full)).toBe(5);
    expect(invoiceFilterCount(DEFAULT_INVOICE_QUERY)).toBe(0);

    const junk = new URLSearchParams({
      tab: "everything",
      q: `  ${"x".repeat(300)}  `,
      client: "not-a-uuid",
      matter: "'; drop table invoices; --",
      created_from: "2026-02-30",
      created_to: "yesterday",
      due_from: "2026-13-01",
      amount_min: "-5",
      amount_max: "1e9",
      sort: "random()",
      page: "0",
      extra: "ignored",
    });
    const parsed = parseInvoiceQuery(junk);
    expect(parsed).toEqual({ ...DEFAULT_INVOICE_QUERY, search: "x".repeat(200) });
    expect(parseInvoiceQuery(new URLSearchParams({ page: "2.5" })).page).toBe(1);
    expect(parseInvoiceQuery(new URLSearchParams({ amount_max: "99999999999" })).amountMaxCents).toBeNull();
    expect(parseInvoiceQuery(new URLSearchParams({ client: CLIENT.toUpperCase() })).clientId).toBe(CLIENT);
  });
});
