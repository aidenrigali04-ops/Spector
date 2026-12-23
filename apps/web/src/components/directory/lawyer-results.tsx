import { consultLine, DIRECTORY_PAGE, FEE_MODELS, MEETS, practiceLabel, type DirectoryQuery } from "@spector/core";
import { clsx } from "clsx";
import { BadgeCheck, Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "@/components/site/buttons";
import { aLawyer, findAreaFor, findPath } from "@/components/site/find/areas";
import { SITE_LINKS } from "@/components/site/links";
import type { DirectoryEntry, SearchChange } from "@/server/directory";
import { isSearching, lawyersHref } from "./lawyer-search";
import { feeList, meetList, placeOf, PublicPhoto, stateList, stateName, whoLine } from "./person";

/* The directory's results: the choices on the left, the lawyers on the right, and a way on when nobody matches. */

const LINK = "font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current";

/** One choice, as a link that turns it on or off. `one` marks a group where choosing another replaces it. */
function Choice({ href, on, one = true, children }: { href: string; on: boolean; one?: boolean; children: ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={on ? "true" : undefined}
        className={clsx("flex items-center gap-2.5 rounded-md py-1.5 text-[15px] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta", on ? "font-medium text-ink" : "text-ink-2")}
      >
        <span aria-hidden="true" className={clsx("grid size-[18px] shrink-0 place-items-center", one ? "rounded-full" : "rounded-[5px]", on ? "bg-cta text-white" : "bg-paper shadow-[inset_0_0_0_1.5px_#8e9bb0]")}>
          {!on ? null : one ? <span className="size-1.5 rounded-full bg-white" /> : <Check className="size-3" strokeWidth={3} />}
        </span>
        {children}
      </Link>
    </li>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[13px] font-medium text-muted">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Choices({ query, areas, languages }: { query: DirectoryQuery; areas: readonly string[]; languages: readonly string[] }) {
  const area = query.area ?? query.read?.area ?? null;
  const language = query.language ?? query.read?.language ?? null;
  return (
    <div className="flex flex-col gap-6">
      <Group title="First consultation">
        <Choice one={false} href={lawyersHref(query, { free: query.free ? null : "1" })} on={query.free}>
          Free
        </Choice>
      </Group>
      <Group title="How you'd meet">
        {MEETS.map((m) => (
          <Choice key={m.id} href={lawyersHref(query, { meets: query.meets === m.id ? null : m.id })} on={query.meets === m.id}>
            {m.label}
          </Choice>
        ))}
      </Group>
      <Group title="How they charge">
        {FEE_MODELS.slice(0, 3).map((f) => (
          <Choice key={f.id} href={lawyersHref(query, { fee: query.fee === f.id ? null : f.id })} on={query.fee === f.id}>
            {f.label}
          </Choice>
        ))}
      </Group>
      {languages.length > 0 ? (
        <Group title="Speaks">
          {languages.map((l) => (
            <Choice key={l} href={lawyersHref(query, { language: query.language === l ? null : l })} on={language === l}>
              {l}
            </Choice>
          ))}
        </Group>
      ) : null}
      {/* Before a search, the situations above are this choice. */}
      {isSearching(query) ? (
        <Group title="Practice area">
          {areas.map((a) => (
            <Choice key={a} href={lawyersHref(query, { area: area === a ? (query.q ? "all" : null) : a })} on={area === a}>
              {practiceLabel(a)}
            </Choice>
          ))}
        </Group>
      ) : null}
    </div>
  );
}

/** "2 family lawyers admitted in New Jersey". */
function headline(query: DirectoryQuery, total: number): string {
  const area = query.area ?? query.read?.area ?? null;
  const state = query.state ?? query.read?.state ?? null;
  const label = area ? practiceLabel(area).replace(/ law$/, "") : "";
  const what = label ? `${label.toLowerCase()} lawyer` : "lawyer";
  return `${total} ${what}${total === 1 ? "" : "s"}${state ? ` admitted in ${stateName(state)}` : ""}`;
}

/** One lawyer in a list, here and on the find pages. */
export function LawyerRow({ entry: e }: { entry: DirectoryEntry }) {
  const c = e.content;
  const facts: [string, string | null][] = [
    ["First consultation", consultLine(c.consultFee, c.consultMinutes)],
    ["Charges", feeList(c.feeModels)],
    ["Meets", meetList(c.meets)],
  ];
  const known = facts.filter((f): f is [string, string] => f[1] !== null);
  const languages = c.languages?.filter((l) => l !== "English") ?? [];
  return (
    <li className="relative border-t border-line first:border-t-0 hover:bg-[#fafbff]">
      <div className="grid gap-x-6 gap-y-4 px-5 py-6 sm:px-7 xl:grid-cols-[minmax(0,1fr)_224px]">
        <div className="flex min-w-0 items-start gap-4 sm:gap-5">
          <PublicPhoto content={c} className="size-14 text-[17px] sm:size-[72px] sm:text-[21px]" />
          <div className="min-w-0 flex-1">
            <h3 className="text-[20px] leading-tight font-semibold tracking-[-0.022em] text-ink">
              <Link href={`/lawyers/${e.slug}`} className="outline-none after:absolute after:inset-0 focus-visible:after:shadow-[inset_0_0_0_2px_var(--cta)]">
                {c.name}
              </Link>
            </h3>
            <p className="mt-1 text-[14.5px] text-muted">{[whoLine(c), placeOf(c)].filter(Boolean).join(", ")}</p>
            {c.headline ? <p className="mt-2.5 max-w-[46ch] text-[16px] leading-[1.45] text-pretty text-ink">{c.headline}</p> : null}
            <p className="mt-2.5 flex items-start gap-1.5 text-[14px] leading-5 text-ink-2">
              <BadgeCheck className="mt-px size-[18px] shrink-0 text-cta" aria-hidden="true" />
              <span>
                Bar admission verified in {stateList(e.admissions.map((a) => a.state))}
                {languages.length > 0 ? `. Also speaks ${languages.join(" and ")}` : ""}
              </span>
            </p>
            {e.open ? null : <p className="mt-2 text-[14px] font-medium text-ink-2">Not taking new clients right now</p>}
          </div>
        </div>
        {known.length > 0 ? (
          <dl className="grid content-start gap-x-4 gap-y-2.5 max-xl:pl-[72px] max-sm:pl-0 sm:max-xl:grid-cols-3 sm:max-xl:pl-[92px] xl:border-l xl:border-line xl:pl-6">
            {known.map(([k, v]) => (
              <div key={k} className="max-sm:flex max-sm:justify-between max-sm:gap-4">
                <dt className="text-[13px] text-muted">{k}</dt>
                <dd className="text-[14.5px] leading-5 font-medium text-ink max-sm:text-right">{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </li>
  );
}

/** Someone who may be in danger sees where to get help now, above everything. */
function Danger() {
  return (
    <aside aria-label="Get help now" className="mb-5 rounded-[16px] bg-danger-soft px-5 py-4 text-[15px] leading-6 text-ink">
      <p className="font-medium">If you&rsquo;re in danger, call 911.</p>
      <p className="mt-0.5 text-ink-2">
        The National Domestic Violence Hotline is free, confidential and open day and night:{" "}
        <a href="tel:+18007997233" className={clsx(LINK, "whitespace-nowrap")}>
          1-800-799-7233
        </a>
        , or{" "}
        <a href="https://www.thehotline.org/" className={LINK}>
          thehotline.org
        </a>
        .
      </p>
    </aside>
  );
}

function LegalAid({ children }: { children?: ReactNode }) {
  return (
    <p className="text-[14.5px] leading-6 text-ink-2">
      {children ?? "Can't afford a lawyer?"}{" "}
      <a href="https://www.lsc.gov/about-lsc/what-legal-aid/i-need-legal-help" className={LINK}>
        Find free legal aid near you
      </a>
      .
    </p>
  );
}

export function LawyerResults({
  query,
  entries,
  total,
  areas,
  languages,
  changes,
}: {
  query: DirectoryQuery;
  entries: DirectoryEntry[];
  total: number;
  areas: readonly string[];
  languages: readonly string[];
  /** When nobody matches: what to change, and how many that finds. */
  changes: SearchChange[];
}) {
  const last = Math.max(1, Math.ceil(total / DIRECTORY_PAGE));
  const active = [query.free, query.meets, query.fee, query.language, query.area].filter(Boolean).length;
  const read = query.read;
  const guide = findAreaFor(query.area ?? read?.area ?? "");
  const understood = read ? [read.area && !query.area ? practiceLabel(read.area) : null, read.state && !query.state ? stateName(read.state) : null, read.language && !query.language ? read.language : null].filter(Boolean) : [];
  return (
    <div className="mt-12 grid gap-8 lg:grid-cols-[208px_minmax(0,1fr)] lg:gap-10">
      <aside aria-label="Narrow it down">
        <details className="site-card group rounded-[16px] lg:hidden">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-5 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
            {active > 0 ? `Filters, ${active} on` : "Filters"}
            <ChevronDown aria-hidden="true" className="size-4 text-muted group-open:rotate-180" />
          </summary>
          <div className="border-t border-line px-5 py-5">
            <Choices query={query} areas={areas} languages={languages} />
          </div>
        </details>
        <div className="sticky top-24 max-lg:hidden">
          <Choices query={query} areas={areas} languages={languages} />
        </div>
      </aside>
      <section aria-labelledby="results-title" className="min-w-0">
        {read?.danger ? <Danger /> : null}
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="results-title" className="text-[24px] leading-8 font-medium tracking-[-0.03em] text-ink">
            {total === 0 ? "Nobody here fits all of that yet" : headline(query, total)}
          </h2>
          {isSearching(query) ? (
            <Link href="/lawyers" className={clsx(LINK, "text-[14.5px]")}>
              Start over
            </Link>
          ) : null}
        </div>
        {understood.length > 0 ? (
          <p className="-mt-2 mb-4 text-[14.5px] leading-6 text-ink-2">
            We read that as {understood.join(", ")}.{" "}
            <Link href={lawyersHref(query, { area: "all" })} scroll={false} className={LINK}>
              Search the exact words instead
            </Link>
          </p>
        ) : null}
        {total === 0 ? (
          <div className="site-card rounded-[20px] px-6 py-7 sm:px-8">
            {changes.length > 0 ? (
              <>
                <p className="text-[16px] text-ink">Change one thing:</p>
                <ul className="mt-2">
                  {changes.map((c) => (
                    <li key={c.label} className="border-t border-line first:border-t-0">
                      <Link href={lawyersHref(query, c.patch)} scroll={false} className="flex items-baseline justify-between gap-4 py-3 text-[15.5px] font-medium text-cta-ink hover:underline hover:underline-offset-4">
                        {c.label}
                        <span className="shrink-0 text-[14px] font-normal text-ink-2">
                          {c.count} {c.count === 1 ? "lawyer" : "lawyers"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="max-w-[52ch] text-[16px] leading-[1.6] text-ink">
                Spector&rsquo;s directory is new, and lawyers join as their bar admissions are checked. Your state bar can also refer you to a lawyer. Already have one in mind?{" "}
                <Link href={SITE_LINKS.checkLawyer} className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
                  Check that they&rsquo;re licensed
                </Link>
              </p>
            )}
            <div className="mt-4 border-t border-line pt-4">
              <LegalAid />
            </div>
          </div>
        ) : (
          <ul className="site-card overflow-hidden rounded-[20px]">
            {entries.map((e) => (
              <LawyerRow key={e.slug} entry={e} />
            ))}
          </ul>
        )}
        {last > 1 ? (
          <nav aria-label="Pages" className="mt-5 grid grid-cols-3 items-center text-[14px] text-ink-2">
            {query.page > 1 ? (
              <Link href={lawyersHref(query, { page: query.page > 2 ? String(query.page - 1) : null })} className={siteButton("secondary", "w-fit")}>
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-center">
              Page {query.page} of {last}
            </span>
            {query.page < last ? (
              <Link href={lawyersHref(query, { page: String(query.page + 1) })} className={siteButton("secondary", "w-fit justify-self-end")}>
                Next
              </Link>
            ) : null}
          </nav>
        ) : null}
        {guide ? (
          <p className="mt-6 text-[15.5px] leading-6 text-ink">
            Never hired one?{" "}
            <Link href={findPath(guide)} className={LINK}>
              What to bring to {aLawyer(guide)}, what it costs and what to ask
            </Link>
          </p>
        ) : null}
        {total > 0 ? (
          <div className={clsx("flex flex-col gap-1", guide ? "mt-3" : "mt-6")}>
            <p className="text-[14.5px] leading-6 text-ink-2">The order changes every day, so no one is always first. Nobody pays to be here or to be higher.</p>
            <LegalAid />
          </div>
        ) : null}
      </section>
    </div>
  );
}

/** The results' shape while they load. */
export function LawyersSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading</span>
      <div className="site-float h-[76px] rounded-[16px] bg-paper max-md:h-[200px]" />
      <div className="mt-12 grid gap-10 lg:grid-cols-[208px_minmax(0,1fr)]">
        <div className="max-lg:hidden" />
        <div className="site-card h-[560px] rounded-[20px]" />
      </div>
    </div>
  );
}
