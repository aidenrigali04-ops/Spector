"use client";

import {
  DEFAULT_PERSON_QUERY,
  PAGE_SIZES,
  PERSON_ROLES,
  personQueryToParams,
  type ClientStatus,
  type EditableObject,
  type PersonQuery,
  type PersonRole,
  type PersonView,
} from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { PersonRow } from "@/server/crm/people";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, EmptyState, Monogram } from "../ui";
import { CopyCellButton, DateCell, EmptyCell, StatusCell, TimeCell } from "./cells";
import { IndexMenu } from "./clients-index";
import { IndexTable, IndexTableSkeleton, useRow, type IndexColumn } from "./index-table";
import { rememberList } from "./list-memory";
import { IndexFooter } from "./pagination";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";
import { FilterMenu, SearchBox } from "./quick-filters";
import { IndexToolbar, useIndexState } from "./record-index";
import { OPPOSED, PARTY_ROLE, ROLE_LABEL } from "./record-parts";
import { ViewTabs } from "./view-tabs";

/*
 * People on the shared record index, as HubSpot's contacts: the people at the firm's clients, the
 * parties and counsel on its matters, and its individual clients, in one list. The query lives in
 * the address (see @spector/core's parsePersonQuery); the server renders the rows for it. A person's
 * name opens their record; an individual client's opens the client's.
 */

const hrefOf = (query: PersonQuery) => {
  const params = personQueryToParams(query).toString();
  return params ? `/clients/people?${params}` : "/clients/people";
};

const VIEWS: { key: PersonView; label: string }[] = [
  { key: "all", label: "All people" },
  { key: "contacts", label: "Client contacts" },
  { key: "individuals", label: "Individual clients" },
  { key: "parties", label: "Parties and counsel" },
];

/** A view starts unfiltered, keeping how you like the list shown: its sort and page size. */
const viewQuery = (view: PersonView, from: PersonQuery): PersonQuery => ({
  ...DEFAULT_PERSON_QUERY,
  role: [],
  view,
  sort: from.sort.map((s) => ({ ...s })),
  pageSize: from.pageSize,
});

const CLEARED = { q: "", role: [] } satisfies Partial<PersonQuery>;
const isFiltered = (q: PersonQuery) => Boolean(q.q || q.role.length);

/** A role's name, at a client or on a matter (Billing contact and Decision maker are both). */
const ROLE_NAME: Record<PersonRole, string> = { ...PARTY_ROLE, ...ROLE_LABEL };
const ROLE_OPTIONS = PERSON_ROLES.map((value) => ({ value, label: ROLE_NAME[value] }));

/** An individual client in the Client column: themselves, and where they stand. */
const INDIVIDUAL: Record<ClientStatus, string> = { lead: "Individual lead", client: "Individual client", former: "Former individual client" };

/** Email and phone edit in place, on the person's record or the individual client's. */
const NO_CHOICES: PropertyChoices = { attorneys: [], practices: [] };

const SEARCH = { label: "Search people", placeholder: "Name, email, phone or client" };

export function PeopleViewTabs() {
  const { query, navigate } = useIndexState<PersonQuery>();
  return (
    <ViewTabs
      label="Views"
      current={query.view}
      tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: hrefOf(viewQuery(v.key, query)) }))}
      onSelect={(key) => {
        const next = viewQuery(key as PersonView, query);
        navigate(next, personQueryToParams(next), "push");
      }}
    />
  );
}

export function PeopleToolbar() {
  const { query, navigate } = useIndexState<PersonQuery>();
  const update = (patch: Partial<PersonQuery>) => {
    const next: PersonQuery = { ...query, ...patch, page: 1 };
    navigate(next, personQueryToParams(next));
  };
  return (
    <IndexToolbar>
      <div role="search" aria-label="Filter people" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <SearchBox label={SEARCH.label} placeholder={SEARCH.placeholder} value={query.q} onSearch={(q) => update({ q })} />
        <FilterMenu label="Role" options={ROLE_OPTIONS} selected={query.role} onChange={(role) => update({ role: role as PersonRole[] })} />
        {isFiltered(query) ? (
          <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </IndexToolbar>
  );
}

const NAME = { header: "Name", width: 248, sort: { key: "name", first: "asc" } } as const;

const SHAPES = [
  { key: "email", header: "Email", width: 264 },
  { key: "phone", header: "Phone", width: 200 },
  { key: "client", header: "Client", width: 232 },
  { key: "roles", header: "Roles", width: 248 },
  { key: "last_activity", header: "Last activity", width: 144 },
  { key: "created", header: "Created", width: 128 },
] as const;

const shape = (key: (typeof SHAPES)[number]["key"]) => SHAPES.find((s) => s.key === key)!;

/** Where a row's name leads: a person's record, or an individual client's. */
const recordHref = (r: PersonRow) => (r.record === "client" ? `/clients/${r.id}` : `/clients/people/${r.id}`);

export function PeopleTable({
  rows,
  total,
  page,
  pageSize,
  now,
  timeZone,
  firmHasNoOne,
}: {
  rows: PersonRow[];
  total: number;
  page: number;
  /** The page size these rows were read with. The menu shows a new choice at once; the range waits for its rows. */
  pageSize: (typeof PAGE_SIZES)[number];
  /** When the rows were read, so every relative time on the page agrees. */
  now: string;
  timeZone: string;
  firmHasNoOne: boolean;
}) {
  const { query, navigate, pending } = useIndexState<PersonQuery>();
  const { preview, openRecord } = useShell();

  // Selection belongs to the rows on screen: another page or filter starts with none.
  const rowsKey = rows.map((r) => r.id).join();
  const [selection, setSelection] = useState({ key: rowsKey, ids: new Set<string>() });
  const selected = selection.key === rowsKey ? selection.ids : new Set<string>();
  const setSelected = (ids: Set<string>) => setSelection({ key: rowsKey, ids });

  const columns = useMemo<IndexColumn<PersonRow>[]>(() => {
    const at = new Date(now);
    // Saved, the row keeps its place until the list is read again.
    const editable = (r: PersonRow, key: "email" | "phone", value: string | null) => {
      const object: EditableObject = r.record === "client" ? "client" : "person";
      return (
        <EditableCell
          object={object}
          id={r.id}
          rowName={r.name}
          def={propertyDef(object, key)}
          value={value}
          choices={NO_CHOICES}
          timeZone={timeZone}
          extra={(shown) => (typeof shown === "string" && shown ? <CopyCellButton value={shown} what={key} /> : null)}
        />
      );
    };
    return [
      { ...shape("email"), render: (r) => editable(r, "email", r.email) },
      { ...shape("phone"), render: (r) => editable(r, "phone", r.phone) },
      { ...shape("client"), sort: { key: "client", first: "asc" }, render: (r) => <ClientCell row={r} /> },
      { ...shape("roles"), render: (r) => <RolesCell row={r} /> },
      {
        ...shape("last_activity"),
        sort: { key: "last_activity", first: "desc" },
        render: (r) => <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />,
      },
      { ...shape("created"), sort: { key: "created", first: "desc" }, render: (r) => <DateCell at={r.createdAt} timeZone={timeZone} /> },
    ];
  }, [now, timeZone]);

  // The record's "People" link comes back to this list as it is now.
  useEffect(() => rememberList("people", hrefOf(query)), [query]);

  const shown = preview.open && preview.tab === "record" ? preview.record : null;
  const openId = shown && (shown.kind === "person" || shown.kind === "client") ? shown.id : undefined;
  const previewRow = (r: PersonRow) => openRecord({ kind: r.record === "client" ? "client" : "person", id: r.id, label: r.name });

  const go = (patch: Partial<PersonQuery>, history: "replace" | "push" = "replace") => {
    const next: PersonQuery = { ...query, ...patch };
    navigate(next, personQueryToParams(next), history);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="People"
        rows={rows}
        name={{
          ...NAME,
          text: (r) => r.name,
          href: recordHref,
          render: (r) => (
            <span className="flex min-w-0 items-center gap-2.5">
              <Avatar name={r.name} size="xs" className="size-5! text-[8px]!" />
              <span className="truncate font-medium text-ink" title={r.name}>
                {r.name}
              </span>
            </span>
          ),
        }}
        columns={columns}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as PersonQuery["sort"], page: 1 })}
        selected={selected}
        onSelectedChange={setSelected}
        openId={openId}
        onPreview={previewRow}
        pending={pending}
        empty={<PeopleEmpty firmHasNoOne={firmHasNoOne} query={query} onClear={() => go({ ...CLEARED, page: 1 })} />}
      />
      <IndexFooter
        total={total}
        page={page}
        pageSize={pageSize}
        sizes={PAGE_SIZES}
        chosenSize={query.pageSize}
        selected={selected.size}
        onClearSelection={() => setSelected(new Set())}
        hrefFor={(p) => hrefOf({ ...query, page: p })}
        onPage={(p) => go({ page: p }, "push")}
        onPageSize={(size) => go({ pageSize: size, page: 1 })}
      />
    </div>
  );
}

/** The client a person is a contact at, a link to its record; or, for an individual client, themselves and where they stand. */
function ClientCell({ row }: { row: PersonRow }) {
  const { active } = useRow();
  if (row.record === "client" && row.status) return <StatusCell status={row.status} label={INDIVIDUAL[row.status]} />;
  if (!row.clientId || !row.clientName) return <EmptyCell />;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Monogram name={row.clientName} />
      <Link
        href={`/clients/${row.clientId}`}
        tabIndex={active ? 0 : -1}
        className="truncate rounded-sm hover:text-cta-ink hover:underline hover:decoration-cta-line hover:underline-offset-2"
      >
        {row.clientName}
      </Link>
    </span>
  );
}

/** Their roles at their client, then on the firm's matters; the other side of a matter marked, as the conflict check marks it. */
function RolesCell({ row }: { row: PersonRow }) {
  const roles = [
    ...row.contactRoles.map((r) => ({ key: r as string, label: ROLE_LABEL[r], opposed: false })),
    ...row.partyRoles
      .filter((r) => !(row.contactRoles as string[]).includes(r))
      .map((r) => ({ key: r as string, label: PARTY_ROLE[r], opposed: OPPOSED.has(r) })),
  ];
  if (!roles.length) return <EmptyCell />;
  return (
    <span title={roles.map((r) => r.label).join(", ")}>
      {roles.map((r, i) => (
        <Fragment key={r.key}>
          {i ? ", " : null}
          <span className={r.opposed ? "font-medium text-warn" : undefined}>{r.label}</span>
        </Fragment>
      ))}
    </span>
  );
}

function PeopleEmpty({ firmHasNoOne, query, onClear }: { firmHasNoOne: boolean; query: PersonQuery; onClear: () => void }) {
  if (firmHasNoOne) {
    return (
      <EmptyState art={<ProductLogo product="clients" size={40} />} title="No people yet">
        The people at your clients join this list as you add them to a client, under People on its record.
      </EmptyState>
    );
  }
  if (isFiltered(query)) {
    return (
      <EmptyState title="No people match" action={<Button onClick={onClear}>Clear filters</Button>}>
        Try other words, or fewer roles.
      </EmptyState>
    );
  }
  if (query.view === "contacts") {
    return <EmptyState title="No client contacts yet">People you add to a client show up here, with their roles there.</EmptyState>;
  }
  if (query.view === "individuals") {
    return <EmptyState title="No individual clients">Clients who are people rather than organizations show up here.</EmptyState>;
  }
  if (query.view === "parties") {
    return <EmptyState title="No parties or counsel yet">The other side, their counsel and anyone else on the firm&apos;s matters show up here.</EmptyState>;
  }
  return <EmptyState title="No people" />;
}

/** The index's Actions: Recently deleted, as on Clients. People join from a client's record or a matter. */
export function PeopleActions() {
  return <IndexMenu />;
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function PeopleIndexFallback() {
  return (
    <>
      <ViewTabs
        label="Views"
        current=""
        tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: v.key === "all" ? "/clients/people" : `/clients/people?view=${v.key}` }))}
      />
      <IndexToolbar>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <SearchBox label={SEARCH.label} placeholder={SEARCH.placeholder} value="" onSearch={() => {}} disabled />
          <FilterMenu label="Role" options={[]} selected={[]} onChange={() => {}} disabled />
        </div>
      </IndexToolbar>
      <PeopleResultsSkeleton />
    </>
  );
}

export function PeopleResultsSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton name={NAME} columns={[...SHAPES]} />
      <div className="h-11 shrink-0 border-t border-line" />
    </div>
  );
}

export function PeopleLoadError() {
  const router = useRouter();
  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-line">
      <EmptyState title="Couldn't load people" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
        The list of people didn&apos;t load. Try again in a moment.
      </EmptyState>
    </div>
  );
}
