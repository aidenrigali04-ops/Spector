import "server-only";
import { searchPatterns } from "@spector/core";
import type { Queryable } from "@spector/db";
import { rows } from "../sql";

/** A WHERE clause built up condition by condition, with its parameters numbered as they're added. */
export class Where {
  readonly params: unknown[];
  private readonly parts: string[] = [];

  constructor(params: unknown[] = []) {
    this.params = [...params];
  }

  /** A parameter's placeholder ($n). */
  p(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  and(condition: string): this {
    this.parts.push(`(${condition})`);
    return this;
  }

  /** The firm's search on `search_text` (and `matter_numbers`), when there is one. */
  search(q: string, opts: { matterNumbers?: boolean } = {}): this {
    const patterns = searchPatterns(q, opts);
    if (patterns) this.and(patterns.map((s) => `${s.column} ilike ${this.p(s.pattern)}`).join(" or "));
    return this;
  }

  toString(): string {
    return this.parts.length ? `where ${this.parts.join(" and ")}` : "";
  }
}

/** `column asc|desc nulls last`: empty values sort last whichever way, as in HubSpot. */
export const orderBy = (column: string, dir: "asc" | "desc") => `${column} ${dir} nulls last`;

/**
 * The order an index reads in: the address's sorts (a built-in column's, or a live custom property's from
 * customOrderSql), then `tieBreak` unless its key is already sorted on, then by id, so pages never overlap.
 * A sort with no SQL (a custom property archived since) sorts nothing.
 */
export function indexOrder<K extends string>(
  sort: readonly { key: string; dir: "asc" | "desc" }[],
  columns: Readonly<Record<K, string>>,
  custom: ReadonlyMap<string, string>,
  tieBreak: { key: K; sql: string },
): string {
  const sorted = sort.flatMap((s) => {
    const column = Object.hasOwn(columns, s.key) ? columns[s.key as K] : custom.get(s.key);
    return column ? [orderBy(column, s.dir)] : [];
  });
  return [...sorted, ...(sort.some((s) => s.key === tieBreak.key) ? [] : [tieBreak.sql]), "id asc"].join(", ");
}

/**
 * One page of `from`'s rows that match `where`, in `order`, and how many match. A page past the end (a hand-edited
 * URL, or a filter that shrank the list) is the last page instead.
 */
export async function pageOf<T>(
  q: Queryable,
  args: { from: string; columns: string; where: Where; order: string; page: number; pageSize: number },
): Promise<{ rows: T[]; total: number; page: number }> {
  const { from, columns, where, order, pageSize } = args;
  const read = async (page: number) => {
    const w = new Where(where.params);
    const sql = `select ${columns}, count(*) over () as total_count from ${from} ${where} order by ${order}
      limit ${w.p(pageSize)} offset ${w.p((page - 1) * pageSize)}`;
    return rows<T & { total_count: number }>(q, sql, w.params);
  };
  let page = Math.max(1, args.page);
  let got = await read(page);
  if (got.length === 0 && page > 1) {
    const counted = await q.query<{ n: number }>(`select count(*)::int as n from ${from} ${where}`, where.params);
    page = Math.max(1, Math.ceil((counted.rows[0]?.n ?? 0) / pageSize));
    got = await read(page);
  }
  const total = Number(got[0]?.total_count ?? 0);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped from each row
  return { rows: got.map(({ total_count, ...r }) => r as T), total, page };
}

/** How many of `from`'s rows match `where`. */
export async function countOf(q: Queryable, from: string, where: Where): Promise<number> {
  const r = await q.query<{ n: number }>(`select count(*)::int as n from ${from} ${where}`, where.params);
  return r.rows[0]?.n ?? 0;
}
