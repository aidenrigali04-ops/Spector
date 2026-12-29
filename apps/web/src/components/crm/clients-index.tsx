"use client";

import {
  CLIENT_PROPERTIES,
  clientTable,
  clientQueryToParams,
  clientViewParams,
  DEFAULT_CLIENT_QUERY,
  PAGE_SIZES,
  parseClientQuery,
  placeClientFilters,
  shownColumns,
  type ActivityWindow,
  type ClientQuery,
  type ClientStatus,
  type ColumnSpec,
  type PageSize,
  type PropertyValue,
  clientSegmentParams,
  CLIENT_VIEWS,
  CLIENT_VIEW_NAMES,
} from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import type { ClientRow, Option } from "@/server/crm/clients";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, EmptyState, floating, menuItem, menuSeparator, Monogram } from "../ui";
import { ImportButton } from "./import-sheet";
import { AttentionCell, CopyCellButton, CountCell, DateCell, DueCell, MattersCell, STATUS_LABELS, TextCell, TimeCell } from "./cells";
import { useCurrentIndexEditor, useTableColumns } from "./edit-columns";
import { ExportDialog, useCurrentIndexExport, useIndexExport, type IndexExport } from "./export-dialog";
import { IndexTable, IndexTableSkeleton, type IndexColumn } from "./index-table";
import { IndexFooter } from "./pagination";
import { AdvancedFilters, MoreFilters } from "./filter-builder";
import { useFilterWords, WORDS_PLACEHOLDER } from "./filter-words";
import { FilterMenu, SearchBox } from "./quick-filters";
import { rememberClientList } from "./list-memory";
import { BulkBar, fixedSegmentIn, type SegmentOption } from "./bulk-bar";
import { useSaveAsSegment } from "./segments";
import { clientFacts, FilterChips, PhoneFacts } from "./phone-list";
import { IndexToolbar, useIndexSelection, useIndexState, useShownRows } from "./record-index";
import { TabLinks } from "./tab-links";
import { ViewChanges, ViewTabs, type ViewIndex } from "./view-tabs";
import { CreateClientButton } from "./create-client-dialog";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";
import { useCustomCells, useCustomTable, useFilterProperties } from "./custom-index";

/*
 * Clients on the shared record index: the views, the quick filters and the table's columns.
 * The query lives in the address (see @spector/core's parseClientQuery); this file turns clicks
 * into new queries, and the server renders the rows for them.
 */

const hrefOf = (query: ClientQuery) => {
  const params = clientQueryToParams(query).toString();
  return params ? `/clients?${params}` : "/clients";
};

const VIEWS = CLIENT_VIEWS.map((key) => ({ key, label: CLIENT_VIEW_NAMES[key] }));

/** How Clients opens and keeps its views. */
const CLIENT_INDEX: ViewIndex<ClientQuery> = {
  builtIns: VIEWS,
  path: "/clients",
  defaults: DEFAULT_CLIENT_QUERY,
  parse: parseClientQuery,
  toParams: clientQueryToParams,
  viewParams: clientViewParams,
};

const CLEARED = {
  q: "",
  attorney: [],
  status: [],
  practice: [],
  activity: null,
  more: [],
  adv: [],
} satisfies Partial<ClientQuery>;

const FILTERS = Object.keys(CLEARED) as (keyof typeof CLEARED)[];
const SEARCH = { label: "Search clients", placeholder: "Name, email, phone or matter number" };

const clientName = (r: ClientRow) => r.name;

const isFiltered = (q: ClientQuery) =>
  Boolean(q.q || q.attorney.length || q.status.length || q.practice.length || q.activity || q.more.length || q.adv.length);

const STATUS_OPTIONS = (["lead", "client", "former"] as const).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

const ACTIVITY_OPTIONS: { value: ActivityWindow; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "over30d", label: "More than 30 days ago" },
  { value: "over90d", label: "More than 90 days ago" },
  { value: "never", label: "No activity" },
];

export function ClientViewTabs({ attention }: { attention: number }) {
  return <ViewTabs index={CLIENT_INDEX} counts={{ attention }} />;
}

export function ClientToolbar({
  attorneys,
  practices,
  segments,
  inWords = false,
}: {
  attorneys: Option[];
  practices: string[];
  /** Whether the search box can turn words into filters (`clients-filters`). */
  inWords?: boolean;
  /** The firm's client segments, for the Segment filter and Add to segment. */
  segments: SegmentOption[];
}) {
  const choices = { members: attorneys, practices, segments };
  const properties = useFilterProperties(CLIENT_PROPERTIES);
  const { query, navigate } = useIndexState<ClientQuery>();
  const selection = useIndexSelection();
  const keep = useSaveAsSegment("client", clientSegmentParams(query), { conditions: [...query.more, ...query.adv.flat()], segments, search: query.q });
  const update = (patch: Partial<ClientQuery>) => {
    const next: ClientQuery = { ...query, ...patch, page: 1 };
    navigate(next, clientQueryToParams(next));
  };
  const words = useFilterWords<ClientQuery>({
    object: "client",
    on: inWords,
    query,
    filters: FILTERS,
    view: query.view === "all" ? null : CLIENT_VIEW_NAMES[query.view],
    place: placeClientFilters,
    show: (next) => navigate(next, clientQueryToParams(next)),
  });
  if (selection.count) {
    return (
      <BulkBar
        object="client"
        noun={["client", "clients"]}
        params={clientQueryToParams(query).toString()}
        choices={{ attorneys, practices }}
        assign={{ property: "responsible_id", label: "Assign attorney" }}
        segments={segments}
        inSegment={fixedSegmentIn(query.more, segments)}
      />
    );
  }
  return (
    <IndexToolbar>
      <div
        role="search"
        aria-label="Filter clients"
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
      >
        <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.client : SEARCH.placeholder} value={query.q} onSearch={(q) => update({ q })} offer={words.offer} />
        <FilterChips>
          <FilterMenu
            label="Attorney"
            options={attorneys}
            selected={query.attorney}
            onChange={(attorney) => update({ attorney })}
            emptyText="No attorneys yet"
          />
          <FilterMenu
            label="Status"
            options={STATUS_OPTIONS}
            selected={query.status}
            onChange={(status) => update({ status: status as ClientStatus[] })}
          />
          <FilterMenu
            label="Practice area"
            options={practices.map((p) => ({ value: p, label: p }))}
            selected={query.practice}
            onChange={(practice) => update({ practice })}
            emptyText="No practice areas yet"
          />
          <FilterMenu
            label="Last activity"
            single
            options={ACTIVITY_OPTIONS}
            selected={query.activity ? [query.activity] : []}
            onChange={([activity]) =>
              update({ activity: (activity as ActivityWindow | undefined) ?? null })
            }
          />
          <MoreFilters properties={properties} conditions={query.more} onChange={(more) => update({ more })} choices={choices} />
          <AdvancedFilters properties={properties} groups={query.adv} onChange={(adv) => update({ adv })} choices={choices} keep={keep} />
          {isFiltered(query) ? (
            <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
              Clear filters
            </Button>
          ) : null}
          <ViewChanges index={CLIENT_INDEX} />
        </FilterChips>
        {words.note}
      </div>
    </IndexToolbar>
  );
}

const NAME_SORT = { key: "name", first: "asc" } as const;

export function ClientsTable({
  rows,
  total,
  page,
  pageSize,
  now,
  timeZone,
  firmIsEmpty,
  choices,
  seesBilling,
}: {
  rows: ClientRow[];
  total: number;
  page: number;
  /** The page size these rows were read with. The menu shows a new choice at once; the range waits for its rows. */
  pageSize: PageSize;
  /** When the rows were read, so every relative time on the page agrees. */
  now: string;
  timeZone: string;
  firmIsEmpty: boolean;
  /** Who can be picked as an attorney, and the firm's practice areas, for cells edited in place. */
  choices: Omit<PropertyChoices, "names">;
  /** Whether the reader sees billing: only then is Amount due theirs to show. */
  seesBilling: boolean;
}) {
  const { query, navigate, pending } = useIndexState<ClientQuery>();
  const { preview, openRecord } = useShell();
  const selection = useIndexSelection();
  useShownRows(rows, total);
  useIndexExport({ object: "client", noun: ["client", "clients"], params: clientQueryToParams(query).toString(), total });

  const cells = useMemo<Record<string, Pick<IndexColumn<ClientRow>, "render" | "sort">>>(() => {
    const at = new Date(now);
    // A cell that edits in place: saved, the row keeps its place until the list is read again.
    const editable = (r: ClientRow, key: string, value: PropertyValue, copyable?: "email" | "phone") => (
      <EditableCell
        object="client"
        id={r.id}
        rowName={r.name}
        def={propertyDef("client", key)}
        value={value}
        choices={{
          ...choices,
          names: {
            ...(r.responsibleId ? { [r.responsibleId]: r.responsibleName } : {}),
            ...(r.originatingId ? { [r.originatingId]: r.originatingName } : {}),
          },
        }}
        timeZone={timeZone}
        extra={copyable ? (shown) => (typeof shown === "string" && shown ? <CopyCellButton value={shown} what={copyable} /> : null) : undefined}
      />
    );
    return {
      status: { sort: { key: "status", first: "asc" }, render: (r) => editable(r, "status", r.status) },
      // Why it needs attention: its overdue invoices and tasks, unanswered emails and stalled matters.
      attention: {
        render: (r) => <AttentionCell overdueInvoices={r.overdueInvoices} overdueTasks={r.overdueTasks} unansweredEmails={r.unansweredEmails} stalledMatters={r.stalledMatters} />,
      },
      attorney: { sort: { key: "attorney", first: "asc" }, render: (r) => editable(r, "responsible_id", r.responsibleId) },
      originating: { render: (r) => editable(r, "originating_id", r.originatingId) },
      practice: { render: (r) => editable(r, "practice_area", r.practiceArea) },
      matters: { sort: { key: "matters", first: "desc" }, render: (r) => <MattersCell open={r.openMatters} intake={r.intakeMatters} /> },
      intake: { render: (r) => <CountCell value={r.intakeMatters} /> },
      last_activity: {
        sort: { key: "last_activity", first: "desc" },
        render: (r) => <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />,
      },
      email: { render: (r) => editable(r, "email", r.email, "email") },
      phone: { render: (r) => editable(r, "phone", r.phone, "phone") },
      website: { render: (r) => editable(r, "domain", r.domain) },
      industry: { render: (r) => editable(r, "industry", r.industry) },
      source: { render: (r) => editable(r, "source", r.source) },
      // Lines of an address don't fit a row: the record edits it.
      address: { render: (r) => <TextCell value={r.address?.replace(/\s*\n\s*/g, ", ") ?? null} /> },
      ai_consent: { render: (r) => editable(r, "ai_consent", r.aiConsent) },
      client_since: { render: (r) => editable(r, "client_since", r.clientSince) },
      overdue_tasks: { render: (r) => <CountCell value={r.overdueTasks} /> },
      unanswered_emails: { render: (r) => <CountCell value={r.unansweredEmails} /> },
      stalled_matters: { render: (r) => <CountCell value={r.stalledMatters} /> },
      due: { render: (r) => <DueCell cents={r.dueCents} overdue={r.overdueInvoices} /> },
      created: { sort: { key: "created", first: "desc" }, render: (r) => <DateCell at={r.createdAt} timeZone={timeZone} /> },
    };
  }, [now, timeZone, choices]);

  const go = (patch: Partial<ClientQuery>, history: "replace" | "push" = "replace") => {
    const next: ClientQuery = { ...query, ...patch };
    navigate(next, clientQueryToParams(next), history);
  };

  const table = useCustomTable(clientTable(seesBilling));
  const custom = useCustomCells<ClientRow>("client", clientName, timeZone);
  const { columns, widthOf, resize, editor } = useTableColumns<ClientRow>({
    table,
    view: query.view,
    cols: query.cols,
    cells: { ...cells, ...custom },
    onChange: (cols) => go({ cols }),
  });

  // The record's "Clients" link comes back to this list as it is now.
  useEffect(() => rememberClientList(hrefOf(query)), [query]);

  const openId =
    preview.open && preview.tab === "record" && preview.record?.kind === "client"
      ? preview.record.id
      : undefined;
  const previewRow = (r: ClientRow) => openRecord({ kind: "client", id: r.id, label: r.name });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="Clients"
        rows={rows}
        name={{
          header: "Name",
          width: widthOf("name"),
          sort: NAME_SORT,
          text: (r) => r.name,
          href: (r) => `/clients/${r.id}`,
          render: (r) => (
            <span className="flex min-w-0 items-center gap-2.5">
              {r.kind === "person" ? (
                <Avatar name={r.name} size="xs" className="size-5! text-2xs! tracking-tight" />
              ) : (
                <Monogram name={r.name} />
              )}
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-ink" title={r.name}>
                  {r.name}
                </span>
                <PhoneFacts>{clientFacts(r)}</PhoneFacts>
              </span>
            </span>
          ),
        }}
        columns={columns}
        onResize={resize}
        end={editor}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as ClientQuery["sort"], page: 1 })}
        selected={selection.ids}
        onSelectedChange={selection.select}
        openId={openId}
        onPreview={previewRow}
        pending={pending}
        empty={
          <ClientsEmpty
            firmIsEmpty={firmIsEmpty}
            seesBilling={seesBilling}
            query={query}
            onClear={() => go({ ...CLEARED, page: 1 })}
          />
        }
      />
      <IndexFooter
        total={total}
        page={page}
        pageSize={pageSize}
        sizes={PAGE_SIZES}
        chosenSize={query.pageSize}
        hrefFor={(p) => hrefOf({ ...query, page: p })}
        onPage={(p) => go({ page: p }, "push")}
        onPageSize={(size) => go({ pageSize: size, page: 1 })}
      />
    </div>
  );
}

function ClientsEmpty({
  firmIsEmpty,
  seesBilling,
  query,
  onClear,
}: {
  firmIsEmpty: boolean;
  seesBilling: boolean;
  query: ClientQuery;
  onClear: () => void;
}) {
  if (firmIsEmpty) {
    return (
      <EmptyState
        title="No clients yet"
        action={
          <>
            <CreateClientButton sending />
            <ImportButton object="client" />
          </>
        }
      >
        Add your first client, or bring your client list in from a spreadsheet.
      </EmptyState>
    );
  }
  if (isFiltered(query)) {
    return (
      <EmptyState
        title="No clients match"
        action={<Button onClick={onClear}>Clear filters</Button>}
      >
        Try other words, or fewer filters.
      </EmptyState>
    );
  }
  if (query.view === "mine")
    return (
      <EmptyState title="None of the firm's clients are yours yet">
        Clients you&apos;re the responsible attorney for show up here.
      </EmptyState>
    );
  if (query.view === "leads")
    return (
      <EmptyState title="No leads right now">
        People and companies who might hire the firm show up here until they become clients.
      </EmptyState>
    );
  if (query.view === "attention") {
    return (
      <EmptyState title="Nothing needs attention">
        Clients with an overdue {seesBilling ? "invoice or task" : "task"}, an email waiting two days for a reply, or a matter stalled in its stage show up here.
      </EmptyState>
    );
  }
  return <EmptyState title="No clients" />;
}

/** An index's Actions, as HubSpot's: what's about the list rather than one record. `duplicates`: its Manage duplicates. */
export function IndexMenu({ duplicates, records }: { duplicates?: string; records?: string } = {}) {
  // Edit columns and Export view belong to the table on screen, which offers them here.
  const editor = useCurrentIndexEditor();
  const exporter = useCurrentIndexExport();
  const [exporting, setExporting] = useState<IndexExport | null>(null);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button className="gap-1 data-[state=open]:bg-surface">
            Actions
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className={clsx(floating, "min-w-44")}>
            {editor ? (
              <DropdownMenu.Item className={menuItem} onSelect={editor.open}>
                {editor.label}
              </DropdownMenu.Item>
            ) : null}
            {exporter ? (
              <DropdownMenu.Item className={menuItem} onSelect={() => setExporting(exporter)}>
                Export view
              </DropdownMenu.Item>
            ) : null}
            {editor || exporter ? <DropdownMenu.Separator className={menuSeparator} /> : null}
            {records ? (
              <DropdownMenu.Item asChild className={menuItem}>
                <Link href={records}>Search records</Link>
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/clients/segments">Segments</Link>
            </DropdownMenu.Item>
            {duplicates ? (
              <DropdownMenu.Item asChild className={menuItem}>
                <Link href={duplicates}>Manage duplicates</Link>
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/clients/imports">Import history</Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/clients/data-quality">Data quality</Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/clients/deleted">Recently deleted</Link>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {exporting ? <ExportDialog target={exporting} ids={null} count={exporting.total} selection={false} onClose={() => setExporting(null)} /> : null}
    </>
  );
}

export function ClientActions() {
  return (
    <>
      <IndexMenu duplicates="/clients/duplicates" />
      <ImportButton object="client" />
      <CreateClientButton sending />
    </>
  );
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function ClientsIndexFallback({ inWords = false }: { inWords?: boolean }) {
  return (
    <>
      <TabLinks
        label="Views"
        current=""
        tabs={VIEWS.map((v) => ({
          key: v.key,
          label: v.label,
          href: v.key === "all" ? "/clients" : `/clients?view=${v.key}`,
        }))}
      />
      <IndexToolbar>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.client : SEARCH.placeholder} value="" onSearch={() => {}} disabled />
          <FilterChips>
            {["Attorney", "Status", "Practice area", "Last activity"].map((label) => (
              <FilterMenu
                key={label}
                label={label}
                options={[]}
                selected={[]}
                onChange={() => {}}
                disabled
              />
            ))}
          </FilterChips>
        </div>
      </IndexToolbar>
      <ClientResultsSkeleton />
    </>
  );
}

/** The rows' shape while they load: the columns the address asks for, at their widths. */
export function ClientResultsSkeleton({ cols = null, view, seesBilling = false }: { cols?: ColumnSpec[] | null; view?: string; seesBilling?: boolean }) {
  const [name, ...rest] = shownColumns(useCustomTable(clientTable(seesBilling)), cols, view);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton name={{ header: name!.label, width: name!.width }} columns={rest.map((c) => ({ key: c.key, header: c.label, width: c.width, align: c.align }))} />
      <div className="h-11 shrink-0 border-t border-line" />
    </div>
  );
}

/** The list couldn't be read. Says so, and offers to try again. */
export function ClientsLoadError() {
  const router = useRouter();
  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-line">
      <EmptyState
        title="Couldn't load clients"
        action={<Button onClick={() => router.refresh()}>Try again</Button>}
      >
        The client list didn&apos;t load. Try again in a moment.
      </EmptyState>
    </div>
  );
}
