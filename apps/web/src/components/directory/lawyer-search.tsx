import { SITUATIONS, US_STATES, practiceLabel, type DirectoryQuery } from "@spector/core";
import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { siteButton } from "@/components/site/buttons";

/*
 * Where the search for a lawyer starts: the problem in the person's own words, and where the case is. A plain form and
 * plain links, so all of it works before any script does.
 */

type Patch = Partial<Record<"q" | "area" | "state" | "language" | "meets" | "fee" | "free" | "page", string | null>>;

/** The address of this search with something about it changed. Any change goes back to the first page. */
export function lawyersHref(q: DirectoryQuery, patch: Patch = {}): string {
  const now: Record<string, string | null> = {
    q: q.q || null,
    area: q.area ?? (q.everyArea ? "all" : null),
    state: q.state,
    language: q.language,
    meets: q.meets,
    fee: q.fee,
    free: q.free ? "1" : null,
    ...patch,
  };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(now)) if (v) p.set(k, v);
  return p.size > 0 ? `/lawyers?${p}` : "/lawyers";
}

export const isSearching = (q: DirectoryQuery) => q.q !== "" || q.area !== null || q.state !== null || q.language !== null || q.meets !== null || q.fee !== null || q.free;

const SEGMENT = "relative flex min-w-0 flex-col justify-center rounded-md px-4 py-2.5 focus-within:bg-surface focus-within:shadow-[inset_0_0_0_2px_var(--cta)]";
const BOX = "w-full min-w-0 appearance-none truncate bg-transparent text-[17px] leading-7 tracking-[-0.01em] text-ink outline-none placeholder:text-muted";

export function LawyerSearch({ query }: { query: DirectoryQuery }) {
  return (
    <form role="search" action="/lawyers" className="site-float grid gap-1 rounded-[16px] bg-paper p-2 md:grid-cols-[minmax(0,1fr)_236px_auto] md:items-stretch">
      <label className={SEGMENT}>
        <span className="text-[13px] font-medium text-ink-2">What do you need help with?</span>
        <input key={query.q} type="search" name="q" defaultValue={query.q} maxLength={100} placeholder="My landlord won't return my deposit" className={clsx(BOX, "[&::-webkit-search-cancel-button]:hidden")} />
      </label>
      <label className={clsx(SEGMENT, "border-line max-md:border-t md:before:absolute md:before:inset-y-3 md:before:-left-0.5 md:before:w-px md:before:bg-line-strong")}>
        <span className="text-[13px] font-medium text-ink-2">Where&rsquo;s your case?</span>
        <select key={query.state ?? ""} name="state" defaultValue={query.state ?? ""} className={clsx(BOX, "cursor-pointer pr-6")}>
          <option value="">Any state</option>
          {US_STATES.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 bottom-4 size-4 text-muted" />
      </label>
      {/* A new sentence reads its own area; the other choices stay. */}
      {query.language ? <input type="hidden" name="language" value={query.language} /> : null}
      {query.meets ? <input type="hidden" name="meets" value={query.meets} /> : null}
      {query.fee ? <input type="hidden" name="fee" value={query.fee} /> : null}
      {query.free ? <input type="hidden" name="free" value="1" /> : null}
      <button type="submit" className={siteButton("primary", "h-auto! min-h-13 px-7!")}>
        Search
      </button>
    </form>
  );
}

/** The areas someone is listed for, each as a client would put it. */
export function Situations({ areas }: { areas: readonly string[] }) {
  const listed = SITUATIONS.filter((s) => areas.includes(s.area));
  if (listed.length === 0) return null;
  return (
    <nav aria-labelledby="situations-title" className="mt-12">
      <h2 id="situations-title" className="text-[15px] font-medium text-ink">
        Or start with what happened
      </h2>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {listed.map((s) => (
          <li key={s.area} className="border-t border-line-strong">
            <Link href={`/lawyers?area=${s.area}`} className="group flex h-full flex-col gap-0.5 py-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
              <span className="text-[17px] leading-6 tracking-[-0.015em] text-ink group-hover:text-cta-ink">{s.says}</span>
              <span className="text-[13.5px] text-muted">{practiceLabel(s.area)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
