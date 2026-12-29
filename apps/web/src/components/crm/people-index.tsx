"use client";

import {
  DEFAULT_PERSON_QUERY,
  PAGE_SIZES,
  parsePersonQuery,
  PERSON_PROPERTIES,
  PERSON_ROLES,
  PERSON_TABLE,
  personQueryToParams,
  personViewParams,
  placePersonFilters,
  shownColumns,
  type ColumnSpec,
  type EditableObject,
  type PersonQuery,
  type PersonRole,
  personSegmentParams,
  PERSON_VIEWS,
  PERSON_VIEW_NAMES,
  INDIVIDUAL_STATUS_NAMES,
} from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo } from "react";
import type { PersonRow } from "@/server/crm/people";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, EmptyState, Monogram } from "../ui";
import { ImportButton } from "./import-sheet";
import { CopyCellButton, DateCell, EmptyCell, StatusCell, TextCell, TimeCell } from "./cells";
import { useTableColumns } from "./edit-columns";
import { IndexMenu } from "./clients-index";
import { IndexTable, IndexTableSkeleton, useRow, type IndexColumn } from "./index-table";
import { rememberList } from "./list-memory";
import { IndexFooter } from "./pagination";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";
import { useCustomCells, useCustomTable, useFilterProperties } from "./custom-index";
import { AdvancedFilters, MoreFilters } from "./filter-builder";
import { useFilterWords, WORDS_PLACEHOLDER } from "./filter-words";
import { FilterMenu, SearchBox } from "./quick-filters";
import { BulkBar, fixedSegmentIn, type SegmentOption } from "./bulk-bar";
import { useIndexExport } from "./export-dialog";
import { useSaveAsSegment } from "./segments";
import { FilterChips, personFacts, PhoneFacts } from "./phone-list";
import { IndexToolbar, useIndexSelection, useIndexState, useShownRows } from "./record-index";
import { OPPOSED, PARTY_ROLE, ROLE_LABEL } from "./record-parts";
import { TabLinks } from "./tab-links";
import { ViewChanges, ViewTabs, type ViewIndex } from "./view-tabs";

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

const VIEWS = PERSON_VIEWS.map((key) => ({ key, label: PERSON_VIEW_NAMES[key] }));

/** How People opens and keeps its views. */
const PEOPLE_INDEX: ViewIndex<PersonQuery> = {
  builtIns: VIEWS,
  path: "/clients/people",
  defaults: DEFAULT_PERSON_QUERY,
  parse: parsePersonQuery,
  toParams: personQueryToParams,
  viewParams: personViewParams,
};

const CLEARED = { q: "", role: [], more: [], adv: [] } satisfies Partial<PersonQuery>;
const FILTERS = Object.keys(CLEARED) as (keyof typeof CLEARED)[];
const isFiltered = (q: PersonQuery) => Boolean(q.q || q.role.length || q.more.length || q.adv.length);

/** A role's name, at a client or on a matter (Billing contact and Decision maker are both). */
const ROLE_NAME: Record<PersonRole, string> = { ...PARTY_ROLE, ...ROLE_LABEL };
const ROLE_OPTIONS = PERSON_ROLES.map((value) => ({ value, label: ROLE_NAME[value] }));

/** An individual client in the Client column: themselves, and where they stand. */
/** Email and phone edit in place, on the person's record or the individual client's. */
const NO_CHOICES: PropertyChoices = { attorneys: [], practices: [] };

const SEARCH = { label: "Search people", placeholder: "Name, email, phone or client" };

const personName = (r: PersonRow) => r.name;
const isClientRow = (r: PersonRow) => r.record === "client";

export function PeopleViewTabs() {
  return <ViewTabs index={PEOPLE_INDEX} />;
}

export function PeopleToolbar({ segments, inWords = false }: { segments: SegmentOption[]; /** Whether the search box can turn words into filters (`clients-filters`). */ inWords?: boolean }) {
  const { query, navigate } = useIndexState<PersonQuery>();
  const selection = useIndexSelection();
  const choices = { members: [], practices: [], segments };
  const properties = useFilterProperties(PERSON_PROPERTIES);
  const keep = useSaveAsSegment("person", personSegmentParams(query), { conditions: [...query.more, ...query.adv.flat()], segments, search: query.q });
  const update = (patch: Partial<PersonQuery>) => {
    const next: PersonQuery = { ...query, ...patch, page: 1 };
    navigate(next, personQueryToParams(next));
  };
  const words = useFilterWords<PersonQuery>({
    object: "person",
    on: inWords,
    query,
    filters: FILTERS,
    view: query.view === "all" ? null : PERSON_VIEW_NAMES[query.view],
    place: placePersonFilters,
    show: (next) => navigate(next, personQueryToParams(next)),
  });
  if (selection.count) {
    return (
      <BulkBar
        object="person"
        noun={["person", "people"]}
        params={personQueryToParams(query).toString()}
        choices={{ attorneys: [], practices: [] }}
        segments={segments}
        inSegment={fixedSegmentIn(query.more, segments)}
      />
    );
  }
  return (
    <IndexToolbar>
      <div role="search" aria-label="Filter people" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.person : SEARCH.placeholder} value={query.q} onSearch={(q) => update({ q })} offer={words.offer} />
        <FilterChips>
          <FilterMenu label="Role" options={ROLE_OPTIONS} selected={query.role} onChange={(role) => update({ role: role as PersonRole[] })} />
          <MoreFilters properties={properties} conditions={query.more} onChange={(more) => update({ more })} choices={choices} />
          <AdvancedFilters properties={properties} groups={query.adv} onChange={(adv) => update({ adv })} choices={choices} keep={keep} />
          {isFiltered(query) ? (
            <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
              Clear filters
            </Button>
          ) : null}
          <ViewChanges index={PEOPLE_INDEX} />
        </FilterChips>
        {words.note}
      </div>
    </IndexToolbar>
  );
}

const NAME_SORT = { key: "name", first: "asc" } as const;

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

  const selection = useIndexSelection();
  useShownRows(rows, total);
  useIndexExport({ object: "person", noun: ["person", "people"], params: personQueryToParams(query).toString(), total });

  const cells = useMemo<Record<string, Pick<IndexColumn<PersonRow>, "render" | "sort">>>(() => {
    const at = new Date(now);
    // Saved, the row keeps its place until the list is read again.
    const editable = (r: PersonRow, key: "email" | "phone" | "title" | "company", value: string | null) => {
      const object: EditableObject = r.record === "client" ? "client" : "person";
      // An individual client has no job title or company of its own: its record says who it is.
      if (object === "client" && (key === "title" || key === "company")) return <TextCell value={value} />;
      return (
        <EditableCell
          object={object}
          id={r.id}
          rowName={r.name}
          def={propertyDef(object, key)}
          value={value}
          choices={NO_CHOICES}
          timeZone={timeZone}
          extra={key === "email" || key === "phone" ? (shown) => (typeof shown === "string" && shown ? <CopyCellButton value={shown} what={key} /> : null) : undefined}
        />
      );
    };
    return {
      email: { render: (r) => editable(r, "email", r.email) },
      phone: { render: (r) => editable(r, "phone", r.phone) },
      title: { render: (r) => editable(r, "title", r.title) },
      company: { render: (r) => editable(r, "company", r.company) },
      client: { sort: { key: "client", first: "asc" }, render: (r) => <ClientCell row={r} /> },
      roles: { render: (r) => <RolesCell row={r} /> },
      last_activity: {
        sort: { key: "last_activity", first: "desc" },
        render: (r) => <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />,
      },
      created: { sort: { key: "created", first: "desc" }, render: (r) => <DateCell at={r.createdAt} timeZone={timeZone} /> },
    };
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

  const table = useCustomTable(PERSON_TABLE);
  // An individual client among People holds the firm's client properties, not its person ones: nothing to edit here.
  const custom = useCustomCells<PersonRow>("person", personName, timeZone, isClientRow);
  const { columns, widthOf, resize, editor } = useTableColumns<PersonRow>({ table, cols: query.cols, cells: { ...cells, ...custom }, onChange: (cols) => go({ cols }) });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="People"
        rows={rows}
        name={{
          header: "Name",
          width: widthOf("name"),
          sort: NAME_SORT,
          text: (r) => r.name,
          href: recordHref,
          render: (r) => (
            <span className="flex min-w-0 items-center gap-2.5">
              <Avatar name={r.name} size="xs" className="size-5! text-2xs! tracking-tight" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-ink" title={r.name}>
                  {r.name}
                </span>
                <PhoneFacts>{personFacts(r)}</PhoneFacts>
              </span>
            </span>
          ),
        }}
        columns={columns}
        onResize={resize}
        end={editor}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as PersonQuery["sort"], page: 1 })}
        selected={selection.ids}
        onSelectedChange={selection.select}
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
  if (row.record === "client" && row.status) return <StatusCell status={row.status} label={INDIVIDUAL_STATUS_NAMES[row.status]} />;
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

export function PeopleEmpty({ firmHasNoOne, query, onClear }: { firmHasNoOne: boolean; query: PersonQuery; onClear: () => void }) {
  if (firmHasNoOne) {
    return (
      <EmptyState title="No people yet" action={<ImportButton object="person" />}>
        The people at your clients join this list as you add them to a client, under People on its record, or bring
        them in from a spreadsheet.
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

/** The index's Actions, as on Clients, and Import. People also join from a client's record or a matter. */
export function PeopleActions() {
  return (
    <>
      <IndexMenu duplicates="/clients/people/duplicates" />
      <ImportButton object="person" />
    </>
  );
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function PeopleIndexFallback({ inWords = false }: { inWords?: boolean }) {
  return (
    <>
      <TabLinks
        label="Views"
        current=""
        tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: v.key === "all" ? "/clients/people" : `/clients/people?view=${v.key}` }))}
      />
      <IndexToolbar>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.person : SEARCH.placeholder} value="" onSearch={() => {}} disabled />
          <FilterChips>
            <FilterMenu label="Role" options={[]} selected={[]} onChange={() => {}} disabled />
          </FilterChips>
        </div>
      </IndexToolbar>
      <PeopleResultsSkeleton />
    </>
  );
}

/** The rows' shape while they load: the columns the address asks for, at their widths. */
export function PeopleResultsSkeleton({ cols = null }: { cols?: ColumnSpec[] | null }) {
  const [name, ...rest] = shownColumns(useCustomTable(PERSON_TABLE), cols);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton name={{ header: name!.label, width: name!.width }} columns={rest.map((c) => ({ key: c.key, header: c.label, width: c.width, align: c.align }))} />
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
