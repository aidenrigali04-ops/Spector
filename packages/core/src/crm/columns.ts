import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, type ColumnSpec } from "./index-query";

/*
 * The columns each index table can show, as HubSpot's Edit columns offers them: what they're called,
 * how wide they start, and which ones a table shows before anyone chooses. The address names the
 * chosen ones in order (see ColumnSpec); the defaults are never written, so the plain index stays plain.
 */

export interface TableColumn {
  /** Its key in the address. */
  key: string;
  /** Its header, and its name in Edit columns. */
  label: string;
  /** Its width in pixels until someone resizes it. */
  width: number;
  align?: "right";
  /** Always shown, in its place, first: a record's name, and a matter's number before it. */
  fixed?: true;
  /** The firm's money: only for people who see billing. */
  billing?: true;
}

export interface TableColumns {
  columns: readonly TableColumn[];
  /** What the table shows after its fixed columns when the address names none. */
  defaults: readonly string[];
  /** A built-in view with defaults of its own. */
  viewDefaults?: Readonly<Record<string, readonly string[]>>;
}

const CLIENT_DEFAULTS = ["status", "attorney", "practice", "matters", "last_activity", "email", "phone", "created"] as const;

export const CLIENT_TABLE: TableColumns = {
  columns: [
    { key: "name", label: "Name", width: 288, fixed: true },
    { key: "status", label: "Status", width: 116 },
    { key: "attention", label: "Needs attention", width: 232 },
    { key: "attorney", label: "Attorney", width: 184 },
    { key: "originating", label: "Originating attorney", width: 184 },
    { key: "practice", label: "Practice area", width: 168 },
    { key: "matters", label: "Open matters", width: 136, align: "right" },
    { key: "intake", label: "Matters in intake", width: 152, align: "right" },
    { key: "last_activity", label: "Last activity", width: 144 },
    { key: "email", label: "Email", width: 256 },
    { key: "phone", label: "Phone", width: 200 },
    { key: "website", label: "Website", width: 200 },
    { key: "industry", label: "Industry", width: 168 },
    { key: "source", label: "Source", width: 168 },
    { key: "address", label: "Address", width: 280 },
    { key: "ai_consent", label: "AI use", width: 128 },
    { key: "client_since", label: "Client since", width: 128 },
    { key: "overdue_tasks", label: "Overdue tasks", width: 136, align: "right" },
    { key: "unanswered_emails", label: "Unanswered emails", width: 168, align: "right" },
    { key: "stalled_matters", label: "Stalled matters", width: 144, align: "right" },
    { key: "due", label: "Amount due", width: 192, align: "right", billing: true },
    { key: "created", label: "Created", width: 128 },
  ],
  defaults: CLIENT_DEFAULTS,
  // Needs attention says why, beside the status.
  viewDefaults: { attention: ["status", "attention", ...CLIENT_DEFAULTS.slice(1)] },
};

const CLIENT_TABLE_WITHOUT_BILLING: TableColumns = { ...CLIENT_TABLE, columns: CLIENT_TABLE.columns.filter((c) => !c.billing) };

/** The clients table for this reader: someone who doesn't see billing isn't offered its columns, shown them or given them in an export. */
export const clientTable = (seesBilling: boolean): TableColumns => (seesBilling ? CLIENT_TABLE : CLIENT_TABLE_WITHOUT_BILLING);

export const PERSON_TABLE: TableColumns = {
  columns: [
    { key: "name", label: "Name", width: 248, fixed: true },
    { key: "email", label: "Email", width: 264 },
    { key: "phone", label: "Phone", width: 200 },
    { key: "title", label: "Job title", width: 200 },
    { key: "company", label: "Company", width: 200 },
    { key: "client", label: "Client", width: 232 },
    { key: "roles", label: "Roles", width: 248 },
    { key: "last_activity", label: "Last activity", width: 144 },
    { key: "created", label: "Created", width: 128 },
  ],
  defaults: ["email", "phone", "client", "roles", "last_activity", "created"],
};

export const MATTER_TABLE: TableColumns = {
  columns: [
    { key: "number", label: "Number", width: 104, fixed: true },
    { key: "name", label: "Matter", width: 280, fixed: true },
    { key: "client", label: "Client", width: 232 },
    { key: "stage", label: "Stage", width: 200 },
    { key: "status", label: "Status", width: 116 },
    { key: "lead", label: "Lead attorney", width: 176 },
    { key: "originating", label: "Originating attorney", width: 184 },
    { key: "practice", label: "Practice area", width: 168 },
    { key: "jurisdiction", label: "Jurisdiction", width: 168 },
    { key: "fee_terms", label: "Fee terms", width: 136 },
    { key: "conflicts", label: "Conflicts", width: 136 },
    { key: "engagement", label: "Engagement", width: 136 },
    { key: "next_task", label: "Next task", width: 264 },
    { key: "opened", label: "Opened", width: 128 },
    { key: "closed", label: "Closed", width: 128 },
    { key: "last_activity", label: "Last activity", width: 144 },
    { key: "created", label: "Created", width: 128 },
  ],
  defaults: ["client", "stage", "lead", "practice", "opened", "last_activity"],
};

/** What a table shows after its fixed columns when the address names none, on this view. */
export function defaultColumns(table: TableColumns, view?: string): readonly string[] {
  return (view && table.viewDefaults?.[view]) || table.defaults;
}

const clamp = (width: number) => Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));

/**
 * The columns a table shows, in order, each at its width: the fixed ones first, then those the address
 * names (or the view's defaults). A key the table doesn't know is left out: a column that's gone.
 */
export function shownColumns(table: TableColumns, cols: readonly ColumnSpec[] | null, view?: string): TableColumn[] {
  const known = new Map(table.columns.map((c) => [c.key, c]));
  const widthOf = (key: string) => cols?.find((c) => c.key === key)?.width ?? null;
  const fixed = table.columns.filter((c) => c.fixed).map((c) => ({ ...c, width: widthOf(c.key) ?? c.width }));
  const chosen = cols ? cols.map((c) => c.key) : defaultColumns(table, view);
  const rest = chosen.flatMap((key) => {
    const column = known.get(key);
    return column && !column.fixed ? [{ ...column, width: widthOf(key) ?? column.width }] : [];
  });
  return [...fixed, ...rest];
}

/**
 * The address's columns for what a table shows: each chosen column in order, with a width where it
 * isn't the column's own, and a fixed column only for its width. Null when it's the view's defaults
 * at their own widths, so the plain index stays plain and a view isn't changed by choosing what it shows.
 */
export function colsFor(table: TableColumns, shown: readonly { key: string; width: number }[], view?: string): ColumnSpec[] | null {
  const known = new Map(table.columns.map((c) => [c.key, c]));
  const out: ColumnSpec[] = [];
  for (const { key, width } of shown) {
    const column = known.get(key);
    if (!column || out.some((c) => c.key === key)) continue;
    const own = clamp(width) === column.width ? null : clamp(width);
    if (column.fixed) {
      if (own !== null) out.push({ key, width: own });
    } else out.push({ key, width: own });
  }
  const chosen = out.filter((c) => !known.get(c.key)!.fixed);
  const defaults = defaultColumns(table, view);
  const plain = out.every((c) => c.width === null) && chosen.length === defaults.length && chosen.every((c, i) => c.key === defaults[i]);
  return plain ? null : out;
}
