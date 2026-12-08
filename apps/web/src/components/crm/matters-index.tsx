"use client";

import {
  daysInStage,
  DEFAULT_MATTER_QUERY,
  matterQueryToParams,
  PAGE_SIZES,
  type MatterLayout,
  type MatterQuery,
  type MatterStatus,
  type MatterView,
  type PageSize,
} from "@spector/core";
import { clsx } from "clsx";
import { Check, ChevronDown, Kanban, Settings2, Table2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useMemo, useState } from "react";
import type { Option } from "@/server/crm/clients";
import type { MatterRow, PipelineChoice } from "@/server/crm/matters";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Avatar, Button, EmptyState, floating, menuItem, menuLabel, Monogram, Segmented, Skeleton, Tip } from "../ui";
import { EmptyCell, TimeCell } from "./cells";
import { IndexMenu } from "./clients-index";
import { CreateMatterButton } from "./create-matter-sheet";
import { IndexTable, IndexTableSkeleton, useRow, type IndexColumn } from "./index-table";
import { rememberList } from "./list-memory";
import { StageEditor } from "./stage-editor";
import { IndexFooter } from "./pagination";
import { EditableCell, propertyDef, type PropertyChoices } from "./properties";
import { FilterMenu, pill, SearchBox } from "./quick-filters";
import { IndexToolbar, useIndexState } from "./record-index";
import { dateOnly, MATTER_STATUS } from "./record-parts";
import { ViewTabs } from "./view-tabs";

/*
 * Matters on the shared record index, as HubSpot's deals: the views, the quick filters and the
 * table's columns. The query lives in the address (see @spector/core's parseMatterQuery); this file
 * turns clicks into new queries, and the server renders the rows for them.
 */

const hrefOf = (query: MatterQuery) => {
  const params = matterQueryToParams(query).toString();
  return params ? `/matters?${params}` : "/matters";
};

const VIEWS: { key: MatterView; label: string }[] = [
  { key: "all", label: "All matters" },
  { key: "mine", label: "My matters" },
  { key: "intake", label: "Intake" },
  { key: "stalled", label: "Stalled" },
];

/** A view starts unfiltered, keeping how you like the list shown: its sort, page size and layout. */
const viewQuery = (view: MatterView, from: MatterQuery): MatterQuery => ({
  ...DEFAULT_MATTER_QUERY,
  lead: [],
  practice: [],
  status: [],
  view,
  sort: from.sort.map((s) => ({ ...s })),
  pageSize: from.pageSize,
  layout: from.layout,
  pipeline: from.pipeline,
});

const CLEARED = { q: "", lead: [], practice: [], status: [] } satisfies Partial<MatterQuery>;

const isFiltered = (q: MatterQuery) => Boolean(q.q || q.lead.length || q.practice.length || q.status.length);

const STATUS_OPTIONS = (["intake", "open", "closed"] as const).map((value) => ({ value, label: MATTER_STATUS[value] }));

const SEARCH = { label: "Search matters", placeholder: "Name, number or client" };

export function MatterViewTabs({ stalled }: { stalled: number }) {
  const { query, navigate } = useIndexState<MatterQuery>();
  return (
    <ViewTabs
      label="Views"
      current={query.view}
      tabs={VIEWS.map((v) => ({
        key: v.key,
        label: v.label,
        href: hrefOf(viewQuery(v.key, query)),
        count: v.key === "stalled" ? stalled : undefined,
      }))}
      onSelect={(key) => {
        const next = viewQuery(key as MatterView, query);
        navigate(next, matterQueryToParams(next), "push");
      }}
    />
  );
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
}: {
  leads: Option[];
  practices: string[];
  pipelines: PipelineChoice[];
  /** An owner or admin: Edit stages sits beside the pipeline it edits. */
  canEditStages?: boolean;
  timeZone: string;
}) {
  const { query, navigate } = useIndexState<MatterQuery>();
  const update = (patch: Partial<MatterQuery>) => {
    const next: MatterQuery = { ...query, ...patch, page: 1 };
    navigate(next, matterQueryToParams(next));
  };
  /** The board's pipeline and the layout are where you are, not a filter: Back returns from them. */
  const go = (patch: Partial<MatterQuery>) => {
    const next: MatterQuery = { ...query, ...patch, page: 1 };
    navigate(next, matterQueryToParams(next), "push");
  };
  return (
    <IndexToolbar>
      {query.layout === "board" ? <PipelineMenu pipelines={pipelines} current={query.pipeline} onPick={(pipeline) => go({ pipeline })} /> : null}
      {query.layout === "board" && canEditStages ? <EditStages pipelines={pipelines} current={query.pipeline} timeZone={timeZone} /> : null}
      {/* Where the index is narrow (a phone, or beside the preview) the filters take a row of their own, under the pipeline and the layout. */}
      <div role="search" aria-label="Filter matters" className="order-last flex min-w-0 grow basis-full flex-wrap items-center gap-2 @min-[960px]/index:order-none @min-[960px]/index:basis-0">
        <SearchBox label={SEARCH.label} placeholder={SEARCH.placeholder} value={query.q} onSearch={(q) => update({ q })} />
        <FilterMenu label="Lead attorney" options={leads} selected={query.lead} onChange={(lead) => update({ lead })} emptyText="No attorneys yet" />
        <FilterMenu
          label="Practice area"
          options={practices.map((p) => ({ value: p, label: p }))}
          selected={query.practice}
          onChange={(practice) => update({ practice })}
          emptyText="No practice areas yet"
        />
        <FilterMenu label="Status" options={STATUS_OPTIONS} selected={query.status} onChange={(status) => update({ status: status as MatterStatus[] })} />
        {isFiltered(query) ? (
          <Button variant="ghost" size="sm" onClick={() => update(CLEARED)}>
            Clear filters
          </Button>
        ) : null}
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

const NUMBER = { key: "number", header: "Number", width: 104, sort: { key: "number", first: "asc" } } as const;
const NAME = { header: "Matter", width: 280, sort: { key: "name", first: "asc" } } as const;

const SHAPES = [
  { key: "client", header: "Client", width: 232 },
  { key: "stage", header: "Stage", width: 200 },
  { key: "lead", header: "Lead attorney", width: 176 },
  { key: "practice", header: "Practice area", width: 168 },
  { key: "opened", header: "Opened", width: 128 },
  { key: "last_activity", header: "Last activity", width: 144 },
] as const;

const shape = (key: (typeof SHAPES)[number]["key"]) => SHAPES.find((s) => s.key === key)!;

/** The stage a matter shows: where it is in intake, its work stage once open, or the end it reached. */
export function stageLabel(row: Pick<MatterRow, "status" | "intakeStage" | "workStage">): string {
  if (row.status === "intake") return `In intake · ${row.intakeStage}`;
  if (row.status === "open") return row.workStage ?? row.intakeStage;
  return row.intakeStage;
}

/** Its stage, and once it has sat there past the stage's limit, for how many days. */
function StageCell({ row, now, timeZone }: { row: MatterRow; now: Date; timeZone: string }) {
  const stage = row.status === "open" ? (row.workStage ?? row.intakeStage) : row.intakeStage;
  const days = daysInStage(row.stageEnteredAt, now, timeZone);
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{stageLabel(row)}</span>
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
      {row.clientKind === "person" ? <Avatar name={row.clientName} size="xs" className="size-5! text-[8px]!" /> : <Monogram name={row.clientName} />}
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

  // Selection belongs to the rows on screen: another page or filter starts with none.
  const rowsKey = rows.map((r) => r.id).join();
  const [selection, setSelection] = useState({ key: rowsKey, ids: new Set<string>() });
  const selected = selection.key === rowsKey ? selection.ids : new Set<string>();
  const setSelected = (ids: Set<string>) => setSelection({ key: rowsKey, ids });

  const lead = useMemo<IndexColumn<MatterRow>>(() => ({ ...NUMBER, render: (r) => <span className="tabular-nums">{r.number}</span> }), []);

  const columns = useMemo<IndexColumn<MatterRow>[]>(() => {
    const at = new Date(now);
    return [
      { ...shape("client"), sort: { key: "client", first: "asc" }, render: (r) => <ClientCell row={r} /> },
      { ...shape("stage"), render: (r) => <StageCell row={r} now={at} timeZone={timeZone} /> },
      {
        ...shape("lead"),
        // Saved, the row keeps its place until the list is read again.
        render: (r) => (
          <EditableCell
            object="matter"
            id={r.id}
            rowName={r.name}
            def={propertyDef("matter", "lead_id")}
            value={r.leadId}
            choices={{ ...choices, names: r.leadId ? { [r.leadId]: r.leadName } : undefined }}
            timeZone={timeZone}
          />
        ),
      },
      { ...shape("practice"), render: (r) => (r.practiceArea ? <span title={r.practiceArea}>{r.practiceArea}</span> : <EmptyCell />) },
      {
        ...shape("opened"),
        sort: { key: "opened", first: "desc" },
        render: (r) =>
          r.openedOn ? (
            <time dateTime={r.openedOn} className="tabular-nums">
              {dateOnly(r.openedOn)}
            </time>
          ) : (
            <EmptyCell />
          ),
      },
      {
        ...shape("last_activity"),
        sort: { key: "last_activity", first: "desc" },
        render: (r) => <TimeCell at={r.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />,
      },
    ];
  }, [now, timeZone, choices]);

  // The record's "Matters" link comes back to this list as it is now.
  useEffect(() => rememberList("matters", hrefOf(query)), [query]);

  const openId = preview.open && preview.tab === "record" && preview.record?.kind === "matter" ? preview.record.id : undefined;
  const previewRow = (r: MatterRow) => openRecord({ kind: "matter", id: r.id, label: r.name });

  const go = (patch: Partial<MatterQuery>, history: "replace" | "push" = "replace") => {
    const next: MatterQuery = { ...query, ...patch };
    navigate(next, matterQueryToParams(next), history);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTable
        label="Matters"
        rows={rows}
        lead={lead}
        name={{
          ...NAME,
          text: (r) => r.name,
          href: (r) => `/matters/${r.id}`,
          render: (r) => (
            <span className="truncate font-medium text-ink" title={r.name}>
              {r.name}
            </span>
          ),
        }}
        columns={columns}
        sort={query.sort}
        onSort={(sort) => go({ sort: sort as MatterQuery["sort"], page: 1 })}
        selected={selected}
        onSelectedChange={setSelected}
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
        selected={selected.size}
        onClearSelection={() => setSelected(new Set())}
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
      <EmptyState art={<ProductLogo product="matters" size={40} />} title="No matters yet" action={<CreateMatterButton />}>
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
      <IndexMenu />
      <CreateMatterButton />
    </>
  );
}

/** The views and filters before the address is read: the same controls, not yet live. */
export function MattersIndexFallback() {
  return (
    <>
      <ViewTabs
        label="Views"
        current=""
        tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: v.key === "all" ? "/matters" : `/matters?view=${v.key}` }))}
      />
      <IndexToolbar>
        <div className="order-last flex min-w-0 grow basis-full flex-wrap items-center gap-2 @min-[960px]/index:order-none @min-[960px]/index:basis-0">
          <SearchBox label={SEARCH.label} placeholder={SEARCH.placeholder} value="" onSearch={() => {}} disabled />
          {["Lead attorney", "Practice area", "Status"].map((label) => (
            <FilterMenu key={label} label={label} options={[]} selected={[]} onChange={() => {}} disabled />
          ))}
        </div>
        {/* Where the layout switch will be: the address, still unread, says which layout. */}
        <Skeleton className="ml-auto h-8 w-40" />
      </IndexToolbar>
      <MatterResultsSkeleton />
    </>
  );
}

export function MatterResultsSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <IndexTableSkeleton lead={NUMBER} name={NAME} columns={[...SHAPES]} />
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
