"use client";

import {
  clientQueryToParams,
  DEFAULT_CLIENT_QUERY,
  PAGE_SIZES,
  type ActivityWindow,
  type ClientQuery,
  type ClientStatus,
  type ClientView,
  type PageSize,
} from "@specter/core";
import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import type { ClientRow, Option } from "@/server/crm/clients";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, Dialog, DialogClose, EmptyState, floating, menuItem, Monogram } from "../ui";
import { AttentionCell, CopyCellButton, DateCell, MattersCell, STATUS_LABELS, TimeCell } from "./cells";
import { IndexTable, IndexTableSkeleton, type IndexColumn } from "./index-table";
import { PageSizeMenu, Pagination } from "./pagination";
import { FilterMenu, SearchBox } from "./quick-filters";
import { rememberClientList } from "./list-memory";
import { IndexToolbar, useIndexState } from "./record-index";
import { ViewTabs } from "./view-tabs";
import { CreateClientButton } from "./create-client-dialog";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";

/*
 * Clients on the shared record index: the views, the quick filters and the table's columns.
 * The query lives in the address (see @specter/core's parseClientQuery); this file turns clicks
 * into new queries, and the server renders the rows for them.
 */

const hrefOf = (query: ClientQuery) => {
  const params = clientQueryToParams(query).toString();
  return params ? `/clients?${params}` : "/clients";
};

const VIEWS: { key: ClientView; label: string }[] = [
  { key: "all", label: "All clients" },
  { key: "mine", label: "My clients" },
  { key: "leads", label: "Leads" },
  { key: "attention", label: "Needs attention" },
];

/** A view starts unfiltered, keeping how you like the list shown: its sort and page size. */
const viewQuery = (view: ClientView, from: ClientQuery): ClientQuery => ({
  ...DEFAULT_CLIENT_QUERY,
  attorney: [],
  status: [],
  practice: [],
  view,
  sort: from.sort.map((s) => ({ ...s })),
  pageSize: from.pageSize,
});

const CLEARED = {
  q: "",
  attorney: [],
  status: [],
  practice: [],
  activity: null,
} satisfies Partial<ClientQuery>;

const isFiltered = (q: ClientQuery) =>
  Boolean(q.q || q.attorney.length || q.status.length || q.practice.length || q.activity);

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
  const { query, navigate } = useIndexState<ClientQuery>();
  return (
    <ViewTabs
      label="Views"
      current={query.view}
      tabs={VIEWS.map((v) => ({
        key: v.key,
        label: v.label,
        href: hrefOf(viewQuery(v.key, query)),
        count: v.key === "attention" ? attention : undefined,
      }))}
      onSelect={(key) => {
        const next = viewQuery(key as ClientView, query);
        navigate(next, clientQueryToParams(next), "push");
      }}
    />
  );
}

export function ClientToolbar({
  attorneys,
  practices,
}: {
  attorneys: Option[];
  practices: string[];
}) {
  const { query, navigate } = useIndexState<ClientQuery>();
  const update = (patch: Partial<ClientQuery>) => {
    const next: ClientQuery = { ...query, ...patch, page: 1 };
    navigate(next, clientQueryToParams(next));
  };
  return (
    <IndexToolbar>
      <div
        role="search"
        aria-label="Filter clients"
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
      >
        <SearchBox
          label="Search clients"
          placeholder="Name, email, phone or matter number"
          value={query.q}
          onSearch={(q) => update({ q })}
        />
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
        {isFiltered(query) ? (
          <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </IndexToolbar>
  );
}

const NAME = { header: "Name", width: 288, sort: { key: "name", first: "asc" } } as const;

const SHAPES = [
  { key: "status", header: "Status", width: 116 },
  { key: "attorney", header: "Attorney", width: 184 },
  { key: "practice", header: "Practice area", width: 168 },
  { key: "matters", header: "Open matters", width: 136, align: "right" },
  { key: "last_activity", header: "Last activity", width: 144 },
  { key: "email", header: "Email", width: 256 },
  { key: "phone", header: "Phone", width: 176 },
  { key: "created", header: "Created", width: 128 },
] as const;

const shape = (key: (typeof SHAPES)[number]["key"]) => SHAPES.find((s) => s.key === key)!;

export function ClientsTable({
  rows,
  total,
  page,
  pageSize,
  now,
  timeZone,
  firmIsEmpty,
  choices,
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
}) {
  const { query, navigate, pending } = useIndexState<ClientQuery>();
  const { preview, openRecord } = useShell();

  // Selection belongs to the rows on screen: another page or filter starts with none.
  const rowsKey = rows.map((r) => r.id).join();
  const [selection, setSelection] = useState({ key: rowsKey, ids: new Set<string>() });
  const selected = selection.key === rowsKey ? selection.ids : new Set<string>();
  const setSelected = (ids: Set<string>) => setSelection({ key: rowsKey, ids });

  const columns = useMemo<IndexColumn<ClientRow>[]>(() => {
    const at = new Date(now);
    // A cell that edits in place: saved, the row keeps its place until the list is read again.
    const editable = (r: ClientRow, key: string, value: string | null, copyable?: "email" | "phone") => (
      <EditableCell
        object="client"
        id={r.id}
        rowName={r.name}
        def={propertyDef("client", key)}
        value={value}
        choices={{ ...choices, names: r.responsibleId ? { [r.responsibleId]: r.responsibleName } : undefined }}
        timeZone={timeZone}
        extra={copyable ? (shown) => (typeof shown === "string" && shown ? <CopyCellButton value={shown} what={copyable} /> : null) : undefined}
      />
    );
    const list: IndexColumn<ClientRow>[] = [
      {
        ...shape("status"),
        sort: { key: "status", first: "asc" },
        render: (r) => editable(r, "status", r.status),
      },
      {
        ...shape("attorney"),
        sort: { key: "attorney", first: "asc" },
        render: (r) => editable(r, "responsible_id", r.responsibleId),
      },
      { ...shape("practice"), render: (r) => editable(r, "practice_area", r.practiceArea) },
      {
        ...shape("matters"),
        sort: { key: "matters", first: "desc" },
        render: (r) => <MattersCell open={r.openMatters} intake={r.intakeMatters} />,
      },
      {
        ...shape("last_activity"),
        sort: { key: "last_activity", first: "desc" },
        render: (r) => (
          <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />
        ),
      },
      { ...shape("email"), render: (r) => editable(r, "email", r.email, "email") },
      { ...shape("phone"), render: (r) => editable(r, "phone", r.phone, "phone") },
      {
        ...shape("created"),
        sort: { key: "created", first: "desc" },
        render: (r) => <DateCell at={r.createdAt} timeZone={timeZone} />,
      },
    ];
    // Needs attention says why, beside the status.
    if (query.view === "attention") {
      list.splice(1, 0, {
        key: "attention",
        header: "Why",
        width: 232,
        render: (r) => (
          <AttentionCell overdueTasks={r.overdueTasks} unansweredEmails={r.unansweredEmails} />
        ),
      });
    }
    return list;
  }, [now, timeZone, query.view, choices]);

  // The record's "Clients" link comes back to this list as it is now.
  useEffect(() => rememberClientList(hrefOf(query)), [query]);

  const openId =
    preview.open && preview.tab === "record" && preview.record?.kind === "client"
      ? preview.record.id
      : undefined;
  const previewRow = (r: ClientRow) => openRecord({ kind: "client", id: r.id, label: r.name });

  const go = (patch: Partial<ClientQuery>, history: "replace" | "push" = "replace") => {
    const next: ClientQuery = { ...query, ...patch };
    navigate(next, clientQueryToParams(next), history);
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="Clients"
        rows={rows}
        name={{
          ...NAME,
          text: (r) => r.name,
          href: (r) => `/clients/${r.id}`,
          render: (r) => (
            <span className="flex min-w-0 items-center gap-2.5">
              {r.kind === "person" ? (
                <Avatar name={r.name} size="xs" className="size-5! text-[8px]!" />
              ) : (
                <Monogram name={r.name} />
              )}
              <span className="truncate font-medium text-ink" title={r.name}>
                {r.name}
              </span>
            </span>
          ),
        }}
        columns={columns}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as ClientQuery["sort"], page: 1 })}
        selected={selected}
        onSelectedChange={setSelected}
        openId={openId}
        onPreview={previewRow}
        pending={pending}
        empty={
          <ClientsEmpty
            firmIsEmpty={firmIsEmpty}
            query={query}
            onClear={() => go({ ...CLEARED, page: 1 })}
          />
        }
      />
      {total > 0 ? (
        <footer className="flex h-11 shrink-0 items-center gap-3 border-t border-line px-4 md:px-6">
          <p aria-live="polite" className="text-sm text-muted tabular-nums">
            {from.toLocaleString("en-US")}–{to.toLocaleString("en-US")} of{" "}
            {total.toLocaleString("en-US")}
          </p>
          {selected.size ? (
            <p className="flex items-center gap-2 text-sm text-ink">
              <span className="font-medium">{selected.size} selected</span>
              <Button variant="link" size="sm" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
            </p>
          ) : null}
          <div className="ml-auto flex items-center gap-3">
            <Pagination
              page={page}
              pageCount={pageCount}
              hrefFor={(p) => hrefOf({ ...query, page: p })}
              onPage={(p) => go({ page: p }, "push")}
            />
            <PageSizeMenu
              value={query.pageSize}
              sizes={PAGE_SIZES}
              onChange={(pageSize) => go({ pageSize, page: 1 })}
            />
          </div>
        </footer>
      ) : null}
    </div>
  );
}

function ClientsEmpty({
  firmIsEmpty,
  query,
  onClear,
}: {
  firmIsEmpty: boolean;
  query: ClientQuery;
  onClear: () => void;
}) {
  if (firmIsEmpty) {
    return (
      <EmptyState
        art={<ProductLogo product="clients" size={40} />}
        title="No clients yet"
        action={
          <>
            <CreateClientButton />
            <ImportButton />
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
        Clients with an overdue task, or an email waiting two days for a reply, show up here.
      </EmptyState>
    );
  }
  return <EmptyState title="No clients" />;
}

/** Import. Until importing from a spreadsheet is built, it says so and points to Create client. */
export function ImportButton() {
  return (
    <Dialog
      trigger={<Button>Import</Button>}
      title="Import clients"
      footer={
        <DialogClose asChild>
          <Button>Close</Button>
        </DialogClose>
      }
    >
      <p className="text-sm text-ink-2">
        Importing a client list from a CSV or Excel file, with column matching and a check for
        duplicates, isn&apos;t available yet. Until it is, add clients one at a time with Create
        client.
      </p>
    </Dialog>
  );
}

/** The index's Actions, as HubSpot's: what's about the list rather than one client. */
function ClientIndexMenu() {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="gap-1 data-[state=open]:bg-surface">
          Actions
          <ChevronDown aria-hidden className="size-3.5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className={clsx(floating, "min-w-44")}>
          <DropdownMenu.Item asChild className={menuItem}>
            <Link href="/clients/deleted">Recently deleted</Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ClientActions() {
  return (
    <>
      <ClientIndexMenu />
      <ImportButton />
      <CreateClientButton />
    </>
  );
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function ClientsIndexFallback() {
  return (
    <>
      <ViewTabs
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
          <SearchBox
            label="Search clients"
            placeholder="Name, email, phone or matter number"
            value=""
            onSearch={() => {}}
            disabled
          />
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
        </div>
      </IndexToolbar>
      <ClientResultsSkeleton />
    </>
  );
}

export function ClientResultsSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton name={NAME} columns={[...SHAPES]} />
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
