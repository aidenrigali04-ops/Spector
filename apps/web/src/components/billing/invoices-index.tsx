"use client";

import {
  DISPLAY_STATUS_LABELS,
  INVOICE_PAGE_SIZE,
  INVOICE_TABS,
  INVOICE_TAB_LABELS,
  formatMoney,
  invoiceFilterCount,
  invoiceQueryToParams,
  parseMoney,
  type DisplayStatus,
  type InvoiceQuery,
  type InvoiceSort,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, FileText, Plus, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createInvoiceDraft } from "@/app/(paper)/(app)/invoices/actions";
import { STATUS_TONES, formatDay, formatInstantDay } from "@/lib/billing";
import type { AwaitingApproval, Choice, InvoiceList, InvoiceRow } from "@/server/billing/invoices";
import { Pagination } from "../crm/pagination";
import { BillingNav } from "./billing-nav";
import { ExportButton } from "./export-dialog";
import { MoneyBar } from "./money-bar";
import { Badge, Button, Callout, Chip, Dialog, EmptyState, Field, FOCUS_RING, Input, Popover, Select, Table, TBody, TD, TH, THead } from "../ui";

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:px-6";
const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;
const ALL = "all";

/** The list's address for a query. */
function addressOf(query: InvoiceQuery): string {
  const params = invoiceQueryToParams(query).toString();
  return "/invoices" + (params ? "?" + params : "");
}

/** The status as a pill: always the word, the colour only with it. A past-due one says by how many days. */
export function InvoiceStatusBadge({ status, daysPastDue }: { status: DisplayStatus; daysPastDue: number }) {
  const title = status === "past_due" && daysPastDue > 0 ? `${daysPastDue} ${daysPastDue === 1 ? "day" : "days"} past due` : undefined;
  return (
    <Badge tone={STATUS_TONES[status]} title={title}>
      {DISPLAY_STATUS_LABELS[status]}
    </Badge>
  );
}

/** The firm's invoices the reader can see: by status, searched, filtered, sorted and paged. The address is the state. */
export function InvoicesIndex({
  query,
  list,
  choices,
  matters,
  awaiting = [],
  runsOn = false,
  exportsOn = false,
  timeZone,
}: {
  query: InvoiceQuery;
  list: InvoiceList;
  choices: { clients: Choice[]; matters: (Choice & { clientId: string })[] };
  matters: Choice[];
  /** Drafts whose approval was asked of the reader. */
  awaiting?: AwaitingApproval[];
  /** Whether the database has billing runs yet. */
  runsOn?: boolean;
  /** Whether the database can record an export yet. */
  exportsOn?: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const [text, setText] = useState(query.search);
  // `applied` is the search last sent to the address, so its own arrival doesn't overwrite what was typed since.
  const [sync, setSync] = useState({ seen: query.search, applied: query.search });
  if (sync.seen !== query.search) {
    if (query.search !== sync.applied) setText(query.search);
    setSync({ seen: query.search, applied: query.search });
  }

  /** A change to the tab, search, filters or sort starts again at the first page. */
  const change = (patch: Partial<InvoiceQuery>) => router.push(addressOf({ ...query, ...patch, page: 1 }));

  const applySearch = (search: string) => {
    setSync((s) => ({ ...s, applied: search }));
    router.push(addressOf({ ...query, search, page: 1 }));
  };

  useEffect(() => {
    const next = text.trim().slice(0, 200);
    if (next === query.search || next === sync.applied) return;
    const timer = setTimeout(() => {
      setSync((s) => ({ ...s, applied: next }));
      router.push(addressOf({ ...query, search: next, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [text, query, sync.applied, router]);

  const clear = () => {
    setText("");
    setSync((s) => ({ ...s, applied: "" }));
    router.push(addressOf({ ...query, ...NO_FILTERS, search: "", page: 1 }));
  };

  const filtered = invoiceFilterCount(query) > 0 || query.search !== "";
  const matterChoices = query.clientId ? choices.matters.filter((m) => m.clientId === query.clientId) : choices.matters;
  const chips = chipsOf(query, choices);

  if (!list.any) {
    return (
      <div className={FRAME}>
        <BillingNav current="invoices" seesBilling />
        <p className="text-sm text-muted">{DESCRIPTION}</p>
        <EmptyState art={<FileText aria-hidden className="size-8 text-icon" />} title="No invoices yet" action={
            <span className="flex flex-wrap justify-center gap-2">
              {runsOn ? <BillClientsLink /> : null}
              <CreateInvoice matters={matters} />
            </span>
          }>
          Start one from a matter. It stays a draft until it is finalized.
        </EmptyState>
      </div>
    );
  }

  const from = (list.page - 1) * INVOICE_PAGE_SIZE + 1;
  const to = from + list.rows.length - 1;

  return (
    <div className={FRAME}>
      <BillingNav current="invoices" seesBilling />
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-muted">{DESCRIPTION}</p>
        {exportsOn ? <ExportButton of={{ list: "invoices", params: invoiceQueryToParams(query).toString(), count: list.total }} /> : null}
        {runsOn ? <BillClientsLink /> : null}
        <CreateInvoice matters={matters} />
      </div>

      {awaiting.length ? (
        <Callout tone="info" title={awaiting.length === 1 ? "1 draft is waiting for your approval" : `${awaiting.length} drafts are waiting for your approval`}>
          <ul className="flex flex-col gap-1">
            {awaiting.map((a) => (
              <li key={a.id}>
                <Link href={`/invoices/${a.id}`} className={`rounded-sm font-medium underline ${FOCUS_RING}`}>
                  {a.label}
                </Link>
                <span className="text-ink-2">
                  {" "}
                  · {formatMoney(a.totalCents)}
                  {a.requestedByName ? ` · asked by ${a.requestedByName}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
      <MoneyBar bar={list.bar} hrefOf={(tab) => addressOf({ ...query, ...NO_FILTERS, search: "", tab, page: 1 })} />

      <nav aria-label="Invoice status" className="flex flex-wrap gap-2">
        {INVOICE_TABS.map((tab) => {
          const total = list.tabs.find((t) => t.tab === tab);
          const current = query.tab === tab;
          return (
            <Link
              key={tab}
              href={addressOf({ ...query, tab, page: 1 })}
              aria-current={current ? "page" : undefined}
              className={clsx(
                "flex min-w-36 flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2 transition-colors duration-[var(--dur-fast)]",
                current ? "border-cta bg-cta-soft" : "border-line bg-card hover:bg-surface",
                FOCUS_RING,
              )}
            >
              <span className={clsx("text-sm", current ? "font-medium text-cta-ink" : "text-ink-2")}>{INVOICE_TAB_LABELS[tab]}</span>
              <span className="text-lg font-semibold text-ink tabular-nums">{(total?.count ?? 0).toLocaleString("en-US")}</span>
              {total && total.cents !== null ? <span className="text-sm text-muted tabular-nums">{formatMoney(total.cents)}</span> : null}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Search invoices"
          placeholder="Search invoices"
          leading={<Search aria-hidden />}
          className="w-full sm:w-64"
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") applySearch(text.trim().slice(0, 200));
          }}
        />
        <Select
          aria-label="Client"
          className="w-full sm:w-48"
          value={query.clientId ?? ALL}
          onValueChange={(v) => {
            const clientId = v === ALL ? null : v;
            // A matter of another client can't stay chosen.
            const keeps = clientId === null || choices.matters.some((m) => m.id === query.matterId && m.clientId === clientId);
            change({ clientId, matterId: keeps ? query.matterId : null });
          }}
          options={[{ value: ALL, label: "All clients" }, ...choices.clients.map((c) => ({ value: c.id, label: c.label }))]}
        />
        <Select
          aria-label="Matter"
          className="w-full sm:w-48"
          value={query.matterId ?? ALL}
          onValueChange={(v) => change({ matterId: v === ALL ? null : v })}
          options={[{ value: ALL, label: "All matters" }, ...matterChoices.map((m) => ({ value: m.id, label: m.label }))]}
        />
        <MoreFilters query={query} onApply={change} />
      </div>

      {chips.length > 0 || filtered ? (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <Chip key={chip.label} label={chip.label} removeLabel={`Remove filter: ${chip.label}`} onRemove={() => change(chip.without)} />
          ))}
          {filtered ? (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : null}

      {list.rows.length === 0 ? (
        filtered || query.tab === "all" || list.total > 0 ? (
          <EmptyState
            title="No invoices match"
            action={
              <Button onClick={clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState title={`No ${INVOICE_TAB_LABELS[query.tab].toLowerCase()} invoices`} />
        )
      ) : (
        <>
          <Table label="Invoices">
            <THead>
              <tr>
                <SortTH label="Amount" align="right" first="amount_desc" second="amount_asc" sort={query.sort} onSort={(sort) => change({ sort })} />
                <TH>Status</TH>
                <SortTH label="Invoice" first="number_desc" second="number_asc" sort={query.sort} onSort={(sort) => change({ sort })} />
                <TH>Client</TH>
                <TH>Matter</TH>
                <SortTH label="Due" first="due_asc" second="due_desc" sort={query.sort} onSort={(sort) => change({ sort })} />
                <SortTH label="Created" first="created_desc" second="created_asc" sort={query.sort} onSort={(sort) => change({ sort })} />
              </tr>
            </THead>
            <TBody>
              {list.rows.map((row) => (
                <Row key={row.id} row={row} timeZone={timeZone} />
              ))}
            </TBody>
          </Table>
          <div className="flex flex-wrap items-center gap-3">
            <p aria-live="polite" className="mr-auto text-sm text-muted tabular-nums">
              {from.toLocaleString("en-US")}–{to.toLocaleString("en-US")} of {list.total.toLocaleString("en-US")}
            </p>
            <Pagination
              page={list.page}
              pageCount={list.pageCount}
              hrefFor={(page) => addressOf({ ...query, page })}
              onPage={(page) => router.push(addressOf({ ...query, page }))}
            />
          </div>
        </>
      )}
    </div>
  );
}

const DESCRIPTION = "What the firm has billed, by status, and what each status adds up to.";

const NO_FILTERS = {
  clientId: null,
  matterId: null,
  createdFrom: null,
  createdTo: null,
  dueFrom: null,
  dueTo: null,
  amountMinCents: null,
  amountMaxCents: null,
} satisfies Partial<InvoiceQuery>;

function Row({ row, timeZone }: { row: InvoiceRow; timeZone: string }) {
  const owed = row.status === "open" || row.status === "past_due" || row.status === "partially_paid";
  return (
    <tr>
      <TD numeric className="font-medium">
        {formatMoney(row.totalCents)}
        {owed && row.amountDueCents !== row.totalCents ? <span className="block text-xs font-normal text-muted">{formatMoney(row.amountDueCents)} due</span> : null}
      </TD>
      <TD>
        <InvoiceStatusBadge status={row.status} daysPastDue={row.daysPastDue} />
      </TD>
      <TD className="font-medium whitespace-nowrap">
        <Link href={`/invoices/${row.id}`} className={LINK}>
          {row.status === "draft" || !row.number ? "Draft" : row.number}
        </Link>
      </TD>
      <TD className="text-ink-2">
        <Link href={`/clients/${row.clientId}`} className={LINK}>
          {row.clientName}
        </Link>
      </TD>
      <TD className="text-ink-2">
        <Link href={`/matters/${row.matterId}`} className={LINK}>
          {row.matterLabel}
        </Link>
      </TD>
      <TD className="whitespace-nowrap text-ink-2">{row.dueOn ? formatDay(row.dueOn) : "—"}</TD>
      <TD className="whitespace-nowrap text-ink-2">{formatInstantDay(row.createdAt, timeZone)}</TD>
    </tr>
  );
}

/** A column heading that sorts: the first press sorts one way, the next the other. */
function SortTH({
  label,
  align,
  first,
  second,
  sort,
  onSort,
}: {
  label: string;
  align?: "right";
  first: InvoiceSort;
  second: InvoiceSort;
  sort: InvoiceSort;
  onSort: (sort: InvoiceSort) => void;
}) {
  const on = sort === first || sort === second;
  const ascending = sort.endsWith("_asc");
  return (
    <TH align={align} aria-sort={on ? (ascending ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(sort === first ? second : first)}
        className={clsx("inline-flex items-center gap-1 rounded-sm hover:text-ink [&>svg]:size-3", on && "text-ink", FOCUS_RING)}
      >
        {label}
        {on ? ascending ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden /> : null}
      </button>
    </TH>
  );
}

interface FilterChip {
  label: string;
  without: Partial<InvoiceQuery>;
}

function rangeLabel(what: string, from: string | null, to: string | null): string {
  if (from && to) return `${what} ${from} – ${to}`;
  return from ? `${what} from ${from}` : `${what} to ${to}`;
}

function chipsOf(query: InvoiceQuery, choices: { clients: Choice[]; matters: Choice[] }): FilterChip[] {
  const chips: FilterChip[] = [];
  if (query.clientId) {
    const name = choices.clients.find((c) => c.id === query.clientId)?.label;
    chips.push({ label: name ? `Client: ${name}` : "Client", without: { clientId: null } });
  }
  if (query.matterId) {
    const name = choices.matters.find((m) => m.id === query.matterId)?.label;
    chips.push({ label: name ? `Matter: ${name}` : "Matter", without: { matterId: null } });
  }
  const day = (d: string | null) => (d ? formatDay(d) : null);
  const money = (c: number | null) => (c === null ? null : formatMoney(c));
  if (query.createdFrom || query.createdTo)
    chips.push({ label: rangeLabel("Created", day(query.createdFrom), day(query.createdTo)), without: { createdFrom: null, createdTo: null } });
  if (query.dueFrom || query.dueTo) chips.push({ label: rangeLabel("Due", day(query.dueFrom), day(query.dueTo)), without: { dueFrom: null, dueTo: null } });
  if (query.amountMinCents !== null || query.amountMaxCents !== null)
    chips.push({ label: rangeLabel("Amount", money(query.amountMinCents), money(query.amountMaxCents)), without: { amountMinCents: null, amountMaxCents: null } });
  return chips;
}

const draftOf = (query: InvoiceQuery) => ({
  createdFrom: query.createdFrom ?? "",
  createdTo: query.createdTo ?? "",
  dueFrom: query.dueFrom ?? "",
  dueTo: query.dueTo ?? "",
  amountMin: query.amountMinCents === null ? "" : formatMoney(query.amountMinCents),
  amountMax: query.amountMaxCents === null ? "" : formatMoney(query.amountMaxCents),
});

const BAD_AMOUNT = "Enter an amount, like 1,250.00.";

/** An amount as typed: null when left empty, "bad" when it isn't an amount of $0.00 or more. */
function amountOf(typed: string): number | null | "bad" {
  if (typed.trim() === "") return null;
  const cents = parseMoney(typed);
  return cents === null || cents < 0 ? "bad" : cents;
}

/** The date and amount ranges, set together and applied at once. */
function MoreFilters({ query, onApply }: { query: InvoiceQuery; onApply: (patch: Partial<InvoiceQuery>) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftOf(query));
  const [bad, setBad] = useState({ min: false, max: false });
  const set = (patch: Partial<ReturnType<typeof draftOf>>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const min = amountOf(draft.amountMin);
    const max = amountOf(draft.amountMax);
    setBad({ min: min === "bad", max: max === "bad" });
    if (min === "bad" || max === "bad") return;
    setOpen(false);
    onApply({
      createdFrom: draft.createdFrom || null,
      createdTo: draft.createdTo || null,
      dueFrom: draft.dueFrom || null,
      dueTo: draft.dueTo || null,
      amountMinCents: min,
      amountMaxCents: max,
    });
  };

  const date = (label: string, key: "createdFrom" | "createdTo" | "dueFrom" | "dueTo") => (
    <Field label={label}>{({ id }) => <Input id={id} type="date" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />}</Field>
  );
  const amount = (label: string, key: "amountMin" | "amountMax", invalid: boolean) => (
    <Field label={label} error={invalid ? BAD_AMOUNT : undefined}>
      {({ id, describedBy }) => (
        <Input id={id} aria-describedby={describedBy} invalid={invalid} inputMode="decimal" placeholder="$0.00" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />
      )}
    </Field>
  );

  return (
    <Popover
      label="More filters"
      align="end"
      className="w-80"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setDraft(draftOf(query));
          setBad({ min: false, max: false });
        }
      }}
      trigger={
        <Button>
          <SlidersHorizontal aria-hidden />
          More filters
        </Button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          {date("Created from", "createdFrom")}
          {date("Created to", "createdTo")}
          {date("Due from", "dueFrom")}
          {date("Due to", "dueTo")}
          {amount("Amount from", "amountMin", bad.min)}
          {amount("Amount to", "amountMax", bad.max)}
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary">
            Apply
          </Button>
        </div>
      </form>
    </Popover>
  );
}

/** To billing many matters at once. */
function BillClientsLink() {
  return (
    <Button asChild>
      <Link href="/invoices/runs">Bill clients</Link>
    </Button>
  );
}

/** Create invoice: choose the matter, and its draft opens in the editor. */
function CreateInvoice({ matters }: { matters: Choice[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [matterId, setMatterId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createInvoiceDraft(matterId);
      if (!r.ok) return setError(r.message);
      setOpen(false);
      router.push("/invoices/" + r.id + "/edit");
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setError(null);
      }}
      trigger={
        <Button variant="primary">
          <Plus aria-hidden />
          Create invoice
        </Button>
      }
      title="New invoice"
      description="An invoice bills one matter. It stays a draft until it is finalized."
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Matter">
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={matterId}
              onValueChange={setMatterId}
              placeholder={matters.length ? "Choose a matter" : "No matters you can bill on"}
              disabled={matters.length === 0}
              options={matters.map((m) => ({ value: m.id, label: m.label }))}
            />
          )}
        </Field>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !matterId}>
            Start draft
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** For someone whose role doesn't see billing: nothing is counted or listed. */
export function InvoicesClosed() {
  return (
    <div className={FRAME}>
      <EmptyState title="Invoices aren't open to your role">Owners, admins, attorneys and billing staff see the firm&apos;s invoices.</EmptyState>
    </div>
  );
}

export function InvoicesError() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 md:px-6">
      <Callout tone="danger" title="Invoices didn't load">
        Something went wrong reading them. Reload the page to try again.
      </Callout>
    </div>
  );
}
