"use client";

import {
  CONFLICTS_STATUSES,
  MATTER_PROPERTIES,
  MATTER_TABLE,
  daysInStage,
  DEFAULT_MATTER_QUERY,
  dueLabel,
  matterQueryToParams,
  matterViewParams,
  PAGE_SIZES,
  parseMatterQuery,
  placeMatterFilters,
  shownColumns,
  type ColumnSpec,
  type MatterLayout,
  type MatterQuery,
  type MatterStatus,
  type PageSize,
  matterSegmentParams,
  MATTER_VIEWS,
  MATTER_VIEW_NAMES,
  matterStageLabel,
} from "@spector/core";
import { clsx } from "clsx";
import { Check, ChevronDown, Kanban, Settings2, Table2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import type { Option } from "@/server/crm/clients";
import type { MatterRow, PipelineChoice } from "@/server/crm/matters";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, EmptyState, floating, menuItem, menuLabel, Monogram, Segmented, Skeleton, Tip } from "../ui";
import { DateCell, EmptyCell, TextCell, TimeCell } from "./cells";
import { CardFields, useTableColumns } from "./edit-columns";
import { IndexMenu } from "./clients-index";
import { CreateMatterButton } from "./create-matter-sheet";
import { IndexTable, IndexTableSkeleton, useRow, type IndexColumn } from "./index-table";
import { rememberList } from "./list-memory";
import { StageEditor } from "./stage-editor";
import { IndexFooter } from "./pagination";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";
import { useCustomCells, useCustomTable, useFilterProperties } from "./custom-index";
import { AdvancedFilters, MoreFilters } from "./filter-builder";
import { useFilterWords, WORDS_PLACEHOLDER } from "./filter-words";
import { FilterMenu, pill, SearchBox } from "./quick-filters";
import { BulkBar, fixedSegmentIn, type SegmentOption } from "./bulk-bar";
import { useIndexExport } from "./export-dialog";
import { useSaveAsSegment } from "./segments";
import { FilterChips, matterFacts, PhoneFacts } from "./phone-list";
import { IndexToolbar, useIndexSelection, useIndexState, useShownRows } from "./record-index";
import { dateOnly, MATTER_STATUS } from "./record-parts";
import { TabLinks } from "./tab-links";
import { ViewChanges, ViewTabs, type ViewIndex } from "./view-tabs";

/*
 * Matters on the shared record index, as HubSpot's deals: the views, the quick filters and the
 * table's columns. The query lives in the address (see @spector/core's parseMatterQuery); this file
 * turns clicks into new queries, and the server renders the rows for them.
 */

const hrefOf = (query: MatterQuery) => {
  const params = matterQueryToParams(query).toString();
  return params ? `/matters?${params}` : "/matters";
};

const VIEWS = MATTER_VIEWS.map((key) => ({ key, label: MATTER_VIEW_NAMES[key] }));

/** How Matters opens and keeps its views. Table or Board, and the board's pipeline, stay as each person left them. */
const MATTER_INDEX: ViewIndex<MatterQuery> = {
  builtIns: VIEWS,
  path: "/matters",
  defaults: DEFAULT_MATTER_QUERY,
  parse: parseMatterQuery,
  toParams: matterQueryToParams,
  viewParams: matterViewParams,
};

const CLEARED = { q: "", lead: [], practice: [], status: [], more: [], adv: [] } satisfies Partial<MatterQuery>;
const FILTERS = Object.keys(CLEARED) as (keyof typeof CLEARED)[];

const matterName = (r: MatterRow) => r.name;

const isFiltered = (q: MatterQuery) => Boolean(q.q || q.lead.length || q.practice.length || q.status.length || q.more.length || q.adv.length);

const STATUS_OPTIONS = (["intake", "open", "closed"] as const).map((value) => ({ value, label: MATTER_STATUS[value] }));

const SEARCH = { label: "Search matters", placeholder: "Name, number or client" };

export function MatterViewTabs({ stalled }: { stalled: number }) {
  return <ViewTabs index={MATTER_INDEX} counts={{ stalled }} />;
}

/** Where the index is narrow (beside the preview), only the icons show, as HubSpot's switch has; the names stay for screen readers. */
const LAYOUTS: { value: MatterLayout; label: React.ReactNode }[] = [
  {
    value: "table",
    label: (
      <>
        <Table2 aria-hidden />
        <span className="@max-[720px]/index:sr-only">Table</span>
      </>
    ),
  },
  {
    value: "board",
    label: (
      <>
        <Kanban aria-hidden />
        <span className="@max-[720px]/index:sr-only">Board</span>
      </>
    ),
  },
];

export function MatterToolbar({
  leads,
  practices,
  pipelines,
  canEditStages = false,
  timeZone,
  segments,
  inWords = false,
}: {
  /** Whether the search box can turn words into filters (`clients-filters`). */
  inWords?: boolean;
  leads: Option[];
  practices: string[];
  pipelines: PipelineChoice[];
  /** The firm's matter segments, for the Segment filter and Add to segment. */
  segments: SegmentOption[];
  /** An owner or admin: Edit stages sits beside the pipeline it edits. */
  canEditStages?: boolean;
  timeZone: string;
}) {
  const { query, navigate } = useIndexState<MatterQuery>();
  const selection = useIndexSelection();
  const choices = { members: leads, practices, segments };
  const properties = useFilterProperties(MATTER_PROPERTIES);
  const keep = useSaveAsSegment("matter", matterSegmentParams(query), { conditions: [...query.more, ...query.adv.flat()], segments, search: query.q });
  const update = (patch: Partial<MatterQuery>) => {
    const next: MatterQuery = { ...query, ...patch, page: 1 };
    navigate(next, matterQueryToParams(next));
  };
  const words = useFilterWords<MatterQuery>({
    object: "matter",
    on: inWords,
    query,
    filters: FILTERS,
    view: query.view === "all" ? null : MATTER_VIEW_NAMES[query.view],
    place: placeMatterFilters,
    show: (next) => navigate(next, matterQueryToParams(next)),
  });
  if (selection.count) {
    return (
      <BulkBar
        object="matter"
        noun={["matter", "matters"]}
        params={matterQueryToParams(query).toString()}
        choices={{ attorneys: leads, practices }}
        assign={{ property: "lead_id", label: "Assign lead" }}
        segments={segments}
        inSegment={fixedSegmentIn(query.more, segments)}
      />
    );
  }
  /** The board's pipeline and the layout are where you are, not a filter: Back returns from them. */
  const go = (patch: Partial<MatterQuery>) => {
    const next: MatterQuery = { ...query, ...patch, page: 1 };
    navigate(next, matterQueryToParams(next), "push");
  };
  return (
    <IndexToolbar>
      {query.layout === "board" ? <PipelineMenu pipelines={pipelines} current={query.pipeline} onPick={(pipeline) => go({ pipeline })} /> : null}
      {query.layout === "board" ? <CardFields card={query.card} onChange={(card) => navigate({ ...query, card }, matterQueryToParams({ ...query, card }))} /> : null}
      {query.layout === "board" && canEditStages ? <EditStages pipelines={pipelines} current={query.pipeline} timeZone={timeZone} /> : null}
      {/* Where the index is narrow (a phone, or beside the preview) the filters take a row of their own, under the pipeline and the layout. */}
      <div role="search" aria-label="Filter matters" className="order-last flex min-w-0 grow basis-full flex-wrap items-center gap-2 @min-[960px]/index:order-none @min-[960px]/index:basis-0">
        <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.matter : SEARCH.placeholder} value={query.q} onSearch={(q) => update({ q })} offer={words.offer} />
        <FilterChips>
          <FilterMenu label="Lead attorney" options={leads} selected={query.lead} onChange={(lead) => update({ lead })} emptyText="No attorneys yet" />
          <FilterMenu
            label="Practice area"
            options={practices.map((p) => ({ value: p, label: p }))}
            selected={query.practice}
            onChange={(practice) => update({ practice })}
            emptyText="No practice areas yet"
          />
          <FilterMenu label="Status" options={STATUS_OPTIONS} selected={query.status} onChange={(status) => update({ status: status as MatterStatus[] })} />
          <MoreFilters properties={properties} conditions={query.more} onChange={(more) => update({ more })} choices={choices} />
          <AdvancedFilters properties={properties} groups={query.adv} onChange={(adv) => update({ adv })} choices={choices} keep={keep} />
          {isFiltered(query) ? (
            <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
              Clear filters
            </Button>
          ) : null}
          <ViewChanges index={MATTER_INDEX} />
        </FilterChips>
        {words.note}
      </div>
      <Segmented aria-label="Layout" value={query.layout} options={LAYOUTS} onValueChange={(layout) => go({ layout })} className="ml-auto" />
    </IndexToolbar>
  );
}

/** Edit stages for the pipeline the board shows, as HubSpot's board offers its admins. */
function EditStages({ pipelines, current, timeZone }: { pipelines: PipelineChoice[]; current: string | null; timeZone: string }) {
  const [editing, setEditing] = useState(false);
  const pipeline = pipelines.find((p) => p.id === current) ?? pipelines.find((p) => p.kind === "intake");
  if (!pipeline) return null;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
        <Settings2 aria-hidden className="size-4" />
        Edit stages
      </Button>
      {/* Mounted while open: each opening reads the stages as they're saved now. */}
      {editing ? <StageEditor key={pipeline.id} pipeline={pipeline} timeZone={timeZone} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

/** Which pipeline the board shows: Intake, or a practice area's work. HubSpot's deals board has the same. */
function PipelineMenu({ pipelines, current, onPick }: { pipelines: PipelineChoice[]; current: string | null; onPick: (pipeline: string | null) => void }) {
  const intake = pipelines.find((p) => p.kind === "intake");
  // An address naming a pipeline that's gone shows intake, as the board does.
  const shown = pipelines.find((p) => p.id === current) ?? intake;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={clsx(pill, "border-line-strong bg-card text-ink shadow-button hover:bg-surface data-[state=open]:bg-surface")}>
        <span className="truncate">
          <span className="text-muted">Pipeline:</span> {shown?.name ?? "Intake"}
        </span>
        <ChevronDown aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto")}
        >
          <DropdownMenu.Label className={menuLabel}>Pipeline</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={shown?.id ?? ""}
            onValueChange={(id) => {
              if (id === shown?.id) return;
              onPick(id === intake?.id ? null : id);
            }}
          >
            {pipelines.map((p) => (
              <DropdownMenu.RadioItem key={p.id} value={p.id} className={clsx(menuItem, "relative pr-2 pl-8")}>
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span className="truncate">{p.name}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const NUMBER_SORT = { key: "number", first: "asc" } as const;
const NAME_SORT = { key: "name", first: "asc" } as const;
const CONFLICTS_LABEL = Object.fromEntries(CONFLICTS_STATUSES.map((c) => [c.value, c.label]));

/** A day the firm keeps ("2026-03-15"), as the table shows it; a dash for none. */
function DayCell({ day }: { day: string | null }) {
  return day ? (
    <time dateTime={day} className="tabular-nums">
      {dateOnly(day)}
    </time>
  ) : (
    <EmptyCell />
  );
}

/** Its soonest open task, and when it's due: in the firm's warning color once overdue. */
function NextTaskCell({ task, now, timeZone }: { task: MatterRow["nextTask"]; now: Date; timeZone: string }) {
  if (!task) return <EmptyCell>No open tasks</EmptyCell>;
  const due = task.dueAt ? dueLabel(new Date(task.dueAt), now, timeZone) : null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate" title={task.title}>
        {task.title}
      </span>{" "}
      {due ? <span className={clsx("ml-auto shrink-0 text-xs tabular-nums", due.overdue ? "font-medium text-warn" : "text-muted")}>{due.text}</span> : null}
    </span>
  );
}

/** Its stage, and once it has sat there past the stage's limit, for how many days. */
function StageCell({ row, now, timeZone }: { row: MatterRow; now: Date; timeZone: string }) {
  const stage = row.status === "open" ? (row.workStage ?? row.intakeStage) : row.intakeStage;
  const days = daysInStage(row.stageEnteredAt, now, timeZone);
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{matterStageLabel(row)}</span>
      {row.stalled ? (
        <Tip label={`In ${stage} for ${days} days. Matters stall in ${stage} after ${row.stalledAfterDays} ${row.stalledAfterDays === 1 ? "day" : "days"}.`} side="top">
          <span className="shrink-0 cursor-default text-xs font-medium text-warn tabular-nums">
            <span aria-hidden>{days}d</span>
            <span className="sr-only">Stalled, {days} days in this stage</span>
          </span>
        </Tip>
      ) : null}
    </span>
  );
}

/** The client, a link to its record; reached by Tab on the keyboard's row. */
function ClientCell({ row }: { row: MatterRow }) {
  const { active } = useRow();
  return (
    <Link
      href={`/clients/${row.clientId}`}
      tabIndex={active ? 0 : -1}
      className="flex min-w-0 items-center gap-2 rounded-sm text-ink-2 outline-offset-[-2px] hover:text-cta-ink hover:underline hover:decoration-cta-line hover:underline-offset-2"
    >
      {row.clientKind === "person" ? <Avatar name={row.clientName} size="xs" className="size-5! text-2xs! tracking-tight" /> : <Monogram name={row.clientName} />}
      <span className="truncate" title={row.clientName}>
        {row.clientName}
      </span>
    </Link>
  );
}

export function MattersTable({
  rows,
  total,
  page,
  pageSize,
  now,
  timeZone,
  firmIsEmpty,
  choices,
}: {
  rows: MatterRow[];
  total: number;
  page: number;
  /** The page size these rows were read with. The menu shows a new choice at once; the range waits for its rows. */
  pageSize: PageSize;
  /** When the rows were read, so every relative time and day in a stage on the page agrees. */
  now: string;
  timeZone: string;
  firmIsEmpty: boolean;
  /** Who can lead a matter, for the cell edited in place. */
  choices: Omit<PropertyChoices, "names">;
}) {
  const { query, navigate, pending } = useIndexState<MatterQuery>();
  const { preview, openRecord } = useShell();

  const selection = useIndexSelection();
  useShownRows(rows, total);
  useIndexExport({ object: "matter", noun: ["matter", "matters"], params: matterQueryToParams(query).toString(), total });

  const cells = useMemo<Record<string, Pick<IndexColumn<MatterRow>, "render" | "sort">>>(() => {
    const at = new Date(now);
    // Saved, the row keeps its place until the list is read again.
    const editable = (r: MatterRow, key: string, value: string | null) => (
      <EditableCell
        object="matter"
        id={r.id}
        rowName={r.name}
        def={propertyDef("matter", key)}
        value={value}
        choices={{
          ...choices,
          names: {
            ...(r.leadId ? { [r.leadId]: r.leadName } : {}),
            ...(r.originatingId ? { [r.originatingId]: r.originatingName } : {}),
          },
        }}
        timeZone={timeZone}
      />
    );
    return {
      client: { sort: { key: "client", first: "asc" }, render: (r) => <ClientCell row={r} /> },
      stage: { render: (r) => <StageCell row={r} now={at} timeZone={timeZone} /> },
      status: { render: (r) => MATTER_STATUS[r.status] },
      lead: { render: (r) => editable(r, "lead_id", r.leadId) },
      originating: { render: (r) => editable(r, "originating_id", r.originatingId) },
      practice: { render: (r) => <TextCell value={r.practiceArea} /> },
      jurisdiction: { render: (r) => editable(r, "jurisdiction", r.jurisdiction) },
      fee_terms: { render: (r) => editable(r, "fee_terms", r.feeTerms) },
      // Set from the matter's Conflicts card, by its search and review.
      conflicts: { render: (r) => CONFLICTS_LABEL[r.conflictsStatus] },
      engagement: { render: (r) => editable(r, "engagement_status", r.engagementStatus) },
      next_task: { render: (r) => <NextTaskCell task={r.nextTask} now={at} timeZone={timeZone} /> },
      opened: { sort: { key: "opened", first: "desc" }, render: (r) => <DayCell day={r.openedOn} /> },
      closed: { render: (r) => <DayCell day={r.closedOn} /> },
      last_activity: {
        sort: { key: "last_activity", first: "desc" },
        render: (r) => <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />,
      },
      created: { render: (r) => <DateCell at={r.createdAt} timeZone={timeZone} /> },
    };
  }, [now, timeZone, choices]);

  // The record's "Matters" link comes back to this list as it is now.
  useEffect(() => rememberList("matters", hrefOf(query)), [query]);

  const openId = preview.open && preview.tab === "record" && preview.record?.kind === "matter" ? preview.record.id : undefined;
  const previewRow = (r: MatterRow) => openRecord({ kind: "matter", id: r.id, label: r.name });

  const go = (patch: Partial<MatterQuery>, history: "replace" | "push" = "replace") => {
    const next: MatterQuery = { ...query, ...patch };
    navigate(next, matterQueryToParams(next), history);
  };

  const table = useCustomTable(MATTER_TABLE);
  const custom = useCustomCells<MatterRow>("matter", matterName, timeZone);
  const { columns, widthOf, resize, editor } = useTableColumns<MatterRow>({ table, cols: query.cols, cells: { ...cells, ...custom }, onChange: (cols) => go({ cols }) });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="Matters"
        rows={rows}
        lead={{ key: "number", header: "Number", width: widthOf("number"), sort: NUMBER_SORT, render: (r) => <span className="tabular-nums">{r.number}</span> }}
        name={{
          header: "Matter",
          width: widthOf("name"),
          sort: NAME_SORT,
          text: (r) => r.name,
          href: (r) => `/matters/${r.id}`,
          render: (r) => (
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-ink" title={r.name}>
                {r.name}
              </span>
              <PhoneFacts>{matterFacts(r)}</PhoneFacts>
            </span>
          ),
        }}
        columns={columns}
        onResize={resize}
        end={editor}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as MatterQuery["sort"], page: 1 })}
        selected={selection.ids}
        onSelectedChange={selection.select}
        openId={openId}
        onPreview={previewRow}
        pending={pending}
        empty={<MattersEmpty firmIsEmpty={firmIsEmpty} query={query} onClear={() => go({ ...CLEARED, page: 1 })} />}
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

function MattersEmpty({ firmIsEmpty, query, onClear }: { firmIsEmpty: boolean; query: MatterQuery; onClear: () => void }) {
  if (firmIsEmpty) {
    return (
      <EmptyState title="No matters yet" action={<CreateMatterButton />}>
        Open the firm&apos;s first matter for one of its clients. It starts in intake, as a new lead.
      </EmptyState>
    );
  }
  if (isFiltered(query)) {
    return (
      <EmptyState title="No matters match" action={<Button onClick={onClear}>Clear filters</Button>}>
        Try other words, or fewer filters.
      </EmptyState>
    );
  }
  if (query.view === "mine")
    return <EmptyState title="You don't lead any matters yet">Matters you&apos;re the lead attorney on show up here.</EmptyState>;
  if (query.view === "intake")
    return <EmptyState title="Nothing in intake">New leads show up here until they open, or close without opening.</EmptyState>;
  if (query.view === "stalled")
    return <EmptyState title="Nothing has stalled">Matters that sit in a stage longer than the stage allows show up here.</EmptyState>;
  return <EmptyState title="No matters" />;
}

export function MatterActions() {
  return (
    <>
      <IndexMenu records="/matters/records" />
      <CreateMatterButton />
    </>
  );
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function MattersIndexFallback({ inWords = false }: { inWords?: boolean }) {
  return (
    <>
      <TabLinks
        label="Views"
        current=""
        tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: v.key === "all" ? "/matters" : `/matters?view=${v.key}` }))}
      />
      <IndexToolbar>
        <div className="order-last flex min-w-0 grow basis-full flex-wrap items-center gap-2 @min-[960px]/index:order-none @min-[960px]/index:basis-0">
          <SearchBox label={SEARCH.label} placeholder={inWords ? WORDS_PLACEHOLDER.matter : SEARCH.placeholder} value="" onSearch={() => {}} disabled />
          <FilterChips>
            {["Lead attorney", "Practice area", "Status"].map((label) => (
              <FilterMenu key={label} label={label} options={[]} selected={[]} onChange={() => {}} disabled />
            ))}
          </FilterChips>
        </div>
        {/* Where the layout switch will be: the address, still unread, says which layout. */}
        <Skeleton className="ml-auto h-8 w-40" />
      </IndexToolbar>
      <MatterResultsSkeleton />
    </>
  );
}

/** The rows' shape while they load: the columns the address asks for, at their widths. */
export function MatterResultsSkeleton({ cols = null }: { cols?: ColumnSpec[] | null }) {
  const [number, name, ...rest] = shownColumns(useCustomTable(MATTER_TABLE), cols);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton
        lead={{ header: number!.label, width: number!.width }}
        name={{ header: name!.label, width: name!.width }}
        columns={rest.map((c) => ({ key: c.key, header: c.label, width: c.width, align: c.align }))}
      />
      <div className="h-11 shrink-0 border-t border-line" />
    </div>
  );
}

/** The list couldn't be read. Says so, and offers to try again. */
export function MattersLoadError() {
  const router = useRouter();
  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-line">
      <EmptyState title="Couldn't load matters" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
        The matter list didn&apos;t load. Try again in a moment.
      </EmptyState>
    </div>
  );
}
