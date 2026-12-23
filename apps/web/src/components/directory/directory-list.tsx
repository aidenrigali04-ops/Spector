import { DIRECTORY_PAGE, PRACTICE_AREAS, US_STATES, upcomingTerms, type DirectoryQuery } from "@spector/core";
import { clsx } from "clsx";
import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "@/components/site/buttons";
import type { DirectoryEntry } from "@/server/directory";
import { AreaTags, lookingFor, Marks, PublicPhoto, whoLine } from "./person";

/* The directory's search and its results, for lawyers and for students. A plain form: it works before any script. */

const CONTROL = "h-11 w-full min-w-0 rounded-md border border-line-strong bg-paper text-[15px] text-ink outline-none focus-visible:border-cta focus-visible:shadow-focus";

function Pick({ label, name, value, all, options }: { label: string; name: string; value: string | null; all: string; options: readonly { id: string; label: string }[] }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[13px] text-ink-2">{label}</span>
      {/* Keyed by its value, so a link that clears the search also clears the box. */}
      <select key={value ?? ""} name={name} defaultValue={value ?? ""} className={clsx(CONTROL, "px-2.5")}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DirectorySearch({ kind, query }: { kind: "lawyer" | "student"; query: DirectoryQuery }) {
  const student = kind === "student";
  return (
    <form
      role="search"
      action={student ? "/interns" : "/lawyers"}
      className={clsx("site-card grid gap-3 rounded-[20px] p-4 sm:grid-cols-2 sm:p-5 lg:items-end", student ? "lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]" : "lg:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))_auto]")}
    >
      <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
        <span className="text-[13px] text-ink-2">{student ? "Name, school, skill or language" : "Name, city or language"}</span>
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input key={query.q} type="search" name="q" defaultValue={query.q} maxLength={100} placeholder={student ? "Moot court, Spanish" : "Brooklyn, Korean"} className={clsx(CONTROL, "pr-3 pl-9 placeholder:text-muted")} />
        </span>
      </label>
      <Pick label={student ? "Interested in" : "Practice area"} name="area" value={query.area} all="Any area" options={PRACTICE_AREAS} />
      <Pick label="State" name="state" value={query.state} all="Any state" options={US_STATES.map((s) => ({ id: s.code, label: s.name }))} />
      {student ? <Pick label="Available" name="term" value={query.term} all="Any time" options={upcomingTerms(new Date())} /> : null}
      <button type="submit" className={siteButton("primary", "max-lg:sm:col-span-2")}>
        Search
      </button>
    </form>
  );
}

/** The address of another page of the same search. */
function pageHref(base: string, q: DirectoryQuery, page: number): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: q.q, area: q.area, state: q.state, term: q.term })) if (v) p.set(k, v);
  if (page > 1) p.set("page", String(page));
  return p.size > 0 ? `${base}?${p}` : base;
}

export function DirectoryResults({ kind, query, entries, total, empty }: { kind: "lawyer" | "student"; query: DirectoryQuery; entries: DirectoryEntry[]; total: number; empty: ReactNode }) {
  const student = kind === "student";
  const base = student ? "/interns" : "/lawyers";
  const searching = query.q !== "" || query.area !== null || query.state !== null || query.term !== null;
  const noun = student ? (total === 1 ? "law student" : "law students") : total === 1 ? "lawyer" : "lawyers";
  const last = Math.max(1, Math.ceil(total / DIRECTORY_PAGE));
  if (total === 0)
    return (
      <div className="site-card mt-4 rounded-[20px] px-6 py-12 text-center">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">{searching ? `No ${student ? "students" : "lawyers"} match that yet` : `No ${student ? "students" : "lawyers"} are listed yet`}</h2>
        <div className="mx-auto mt-2 max-w-[46ch] text-[15px] leading-6 text-ink-2">
          {searching ? (
            <>
              Try fewer words, or{" "}
              <Link href={base} className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4">
                see everyone
              </Link>
              .
            </>
          ) : (
            empty
          )}
        </div>
      </div>
    );
  return (
    <>
      <p className="mt-7 mb-3 text-[14px] text-ink-2">
        {total} {noun}, by name
      </p>
      <ul className="site-card overflow-hidden rounded-[20px]">
        {entries.map((e) => (
          <li key={e.slug} className="relative border-t border-line first:border-t-0 hover:bg-[#fafbff]">
            <div className="flex items-start gap-4 px-5 py-5 sm:gap-5 sm:px-7 sm:py-6">
              <PublicPhoto content={e.content} className="size-14 text-[17px] sm:size-16" />
              <div className="min-w-0 flex-1">
                <h2 className="text-[19px] leading-tight font-semibold tracking-[-0.02em] text-ink">
                  <Link href={`${base}/${e.slug}`} className="outline-none after:absolute after:inset-0 focus-visible:after:shadow-focus">
                    {e.content.name}
                  </Link>
                </h2>
                <p className="mt-1 text-[15px] text-ink-2">{whoLine(e.content)}</p>
                {student ? <p className="mt-1 text-[14px] font-medium text-ink">{lookingFor(e.content)}</p> : null}
                <Marks entry={e} className="mt-2" />
                {e.content.practiceAreas ? <AreaTags areas={e.content.practiceAreas} label={student ? "Interests" : "Practice areas"} className="mt-3" /> : null}
              </div>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 self-center text-muted max-sm:hidden" />
            </div>
          </li>
        ))}
      </ul>
      {last > 1 ? (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between gap-4 text-[14px] text-ink-2">
          {query.page > 1 ? (
            <Link href={pageHref(base, query, query.page - 1)} className={siteButton("secondary")}>
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span>
            Page {query.page} of {last}
          </span>
          {query.page < last ? (
            <Link href={pageHref(base, query, query.page + 1)} className={siteButton("secondary")}>
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}

/** The search's shape while the results load. */
export function DirectorySkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading</span>
      <div className="site-card h-[104px] rounded-[20px]" />
      <div className="site-card mt-16 h-[420px] rounded-[20px]" />
    </div>
  );
}
