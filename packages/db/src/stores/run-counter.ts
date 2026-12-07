import type { Queryable } from "../types";

/**
 * The daily run cap in Postgres (`daily_run_counts`; migration 20261207300000), shared by every server instance.
 * The web app's `DailyRunCounter` contract: count a run and answer true, or answer false at the cap. The day is
 * the UTC date, the same boundary as the in-memory counter. Runs are counted per `scope`: today one, "global";
 * a later per-firm cap is a scope per firm, not a new table.
 *
 * One statement (`COUNT_RUN_SQL`): the day's row is created at 1, or raised by one only while it is under the
 * cap, so interleaved starts can never pass it. A store that cannot be reached throws: the run is refused,
 * never counted as free.
 */
export const COUNT_RUN_SQL = `insert into public.daily_run_counts (scope, day, runs)
select $1, $2::date, 1 where $3::int > 0
on conflict (scope, day) do update set runs = daily_run_counts.runs + 1
 where daily_run_counts.runs < $3::int
returning runs`;

export class PostgresDailyRunCounter {
  readonly scope: string;
  readonly cap: number;
  readonly #q: Queryable;

  constructor(q: Queryable, opts: { cap: number; scope?: string }) {
    if (!Number.isInteger(opts.cap) || opts.cap < 0) throw new Error("The daily run cap must be a whole number, zero or more.");
    this.#q = q;
    this.cap = opts.cap;
    this.scope = opts.scope ?? "global";
  }

  /** Counts a run and answers true, or answers false when today's cap is reached. */
  async tryStart(now: Date = new Date()): Promise<boolean> {
    const day = now.toISOString().slice(0, 10);
    const { rows } = await this.#q.query<{ runs: number }>(COUNT_RUN_SQL, [this.scope, day, this.cap]);
    return rows.length === 1;
  }
}
