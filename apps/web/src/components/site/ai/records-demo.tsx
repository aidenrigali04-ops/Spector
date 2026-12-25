"use client";

import { ABSENCE_UNCHECKED_COPY, absenceWithheldCopy, recordScopeLine, type RecordScope } from "@spector/core";
import { clsx } from "clsx";
import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { WorkingMark } from "@/components/brand/logos";
import { ResultBadge } from "@/components/results/result-badge";
import { siteButton } from "../buttons";
import { MATTER, OUT, PAGE_TEXT, pageName, PAGES, READABLE, RECORD_ASKS, RECORDS, type PageId, type RecordAsk, type RecordPoint } from "./records-sample";

/** How long the review takes to cross all 214 pages. */
const REVIEW_MS = 2800;
type Phase = "searched" | "reviewing" | "reviewed";
const firstPage = (a: RecordAsk) => a.absence?.silent ?? a.why[0]?.page ?? null;

/**
 * A file drawn as its pages. A question lights the six that search picked and the ones the answer quotes. A claim that
 * something isn't there is held back, in the app's own words, until a full review has been through every page.
 */
export function RecordsDemo() {
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>("searched");
  const [open, setOpen] = useState<PageId | null>(firstPage(RECORD_ASKS[0]!));
  const sheet = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ask = RECORD_ASKS[at]!;
  useEffect(() => () => clearTimeout(timer.current), []);

  const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function pick(i: number) {
    clearTimeout(timer.current);
    setAt(i);
    setPhase("searched");
    setOpen(firstPage(RECORD_ASKS[i]!));
  }
  function review() {
    clearTimeout(timer.current);
    const finish = () => {
      setPhase("reviewed");
      setOpen(ask.missing[0]?.page ?? null);
    };
    if (still()) return finish();
    setPhase("reviewing");
    setOpen(null);
    timer.current = setTimeout(finish, REVIEW_MS + 250);
  }
  function show(page: PageId) {
    setOpen(page);
    if (window.innerWidth < 1024) requestAnimationFrame(() => sheet.current?.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }));
  }

  return (
    <div className="stage-panel">
      <div role="tablist" aria-label="Sample questions" className="flex gap-5 overflow-x-auto border-b border-line px-5 [scrollbar-width:none] sm:gap-8 sm:px-8">
        {RECORD_ASKS.map((a, i) => (
          <button
            key={a.tab}
            type="button"
            role="tab"
            id={`records-tab-${i}`}
            aria-selected={i === at}
            aria-controls="records-panel"
            tabIndex={i === at ? 0 : -1}
            onClick={() => pick(i)}
            onKeyDown={(e) => {
              const to = e.key === "ArrowRight" ? (i + 1) % RECORD_ASKS.length : e.key === "ArrowLeft" ? (i + RECORD_ASKS.length - 1) % RECORD_ASKS.length : -1;
              if (to < 0) return;
              e.preventDefault();
              pick(to);
              document.getElementById(`records-tab-${to}`)?.focus();
            }}
            className={clsx(
              "-mb-px h-[54px] shrink-0 border-b-2 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cta sm:text-[15px]",
              i === at ? "border-cta text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {a.tab}
          </button>
        ))}
      </div>
      <div id="records-panel" role="tabpanel" aria-labelledby={`records-tab-${at}`} className="grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col bg-[#eef2f9] px-5 pt-6 pb-6 sm:px-9 sm:pt-8">
          <h2 className="text-[17px] font-medium tracking-[-0.02em] text-ink">{MATTER}</h2>
          <p aria-live="polite" className="mt-0.5 text-[15px] text-ink-2">
            {phase === "searched" ? (
              ask.absence ? (
                `Six pages searched. ${READABLE - 6} more weren’t.`
              ) : (
                `Six pages searched, ${["none", "one", "two", "three"][quoted(ask).length]} quoted.`
              )
            ) : phase === "reviewing" ? (
              <Counting />
            ) : (
              `Every page accounted for: ${READABLE} pages read, ${OUT} pages excluded.`
            )}
          </p>
          <Wall ask={ask} phase={phase} open={open} />
          <ul aria-label="What the colors mean" className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-2">
            {phase === "searched" ? (
              <>
                {quoted(ask).length ? <Key mark={PAGE_TEXT[quoted(ask)[0]!]?.rough ? "pg-rough" : "pg-quoted"}>{PAGE_TEXT[quoted(ask)[0]!]?.rough ? "Quoted, hard to read" : "Quoted"}</Key> : null}
                <Key mark="pg-hit">Searched</Key>
              </>
            ) : (
              <Key mark="pg-read">Read</Key>
            )}
            <Key mark="pg-out">Blank, a copy or unreadable</Key>
          </ul>
          <div ref={sheet} className="mt-5 min-h-[176px] scroll-my-24">
            {open ? <Sheet key={open} page={open} quote={[...ask.why, ...ask.missing].find((p) => p.page === open)?.quote} silent={open === ask.absence?.silent} /> : null}
          </div>
        </div>
        <div className="flex min-w-0 flex-col px-5 pt-6 pb-6 sm:px-9 sm:pt-8">
          <p className="mb-6 ml-auto max-w-[88%] rounded-xl bg-surface px-4 py-2.5 text-[15px] text-ink">{ask.ask}</p>
          <RecordAnswer ask={ask} phase={phase} open={open} onOpen={show} onReview={review} />
          <p className="mt-auto pt-6 text-[13px] text-muted">The case and its records are fictional, and the answers were written ahead of time.</p>
        </div>
      </div>
    </div>
  );
}

const quoted = (a: RecordAsk) => [...a.why, ...a.missing].flatMap((p) => (p.page && p.quote ? [p.page] : []));

/** Every page of every file, one small sheet each. The files' names and counts are the readable version of it. */
const Wall = memo(function Wall({ ask, phase, open }: { ask: RecordAsk; phase: Phase; open: PageId | null }) {
  const hits = new Set(ask.searched);
  const quotes = new Set(quoted(ask));
  let i = 0;
  return (
    <div className="mt-5 flex flex-col gap-4" data-phase={phase}>
      {RECORDS.map((f) => (
        <div key={f.id}>
          <p className="flex justify-between gap-4 text-[14px] leading-5 text-ink">
            {f.name} <span className="text-muted">{f.pages} pages</span>
          </p>
          <div aria-hidden="true" className="wall mt-2">
            {Array.from({ length: f.pages }, (_, n) => {
              const id: PageId = `${f.id}:${n + 1}`;
              const out = f.out[n + 1];
              const searched = phase === "searched";
              return (
                <i
                  key={id}
                  title={`Page ${n + 1}${out ? `, ${out.toLowerCase()}` : ""}`}
                  style={{ "--d": `${Math.round((i++ / PAGES) * REVIEW_MS)}ms` } as CSSProperties}
                  className={clsx("pg", out ? "pg-out" : searched && quotes.has(id) ? (PAGE_TEXT[id]?.rough ? "pg-rough" : "pg-quoted") : searched && hits.has(id) ? "pg-hit" : !searched && "pg-read", open === id && "pg-open")}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
});

/** The review's count as it goes, kept apart so the wall isn't drawn again with it. */
function Counting() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const from = performance.now();
    const tick = setInterval(() => setN(Math.min(PAGES, Math.max(1, Math.round(((performance.now() - from) / REVIEW_MS) * PAGES)))), 90);
    return () => clearInterval(tick);
  }, []);
  return (
    <span aria-label="Going through every page" className="tabular-nums">
      Page {n} of {PAGES}
    </span>
  );
}

function Key({ mark, children }: { mark: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <i aria-hidden="true" className={clsx("pg pg-key", mark)} /> {children}
    </li>
  );
}

/** One page: its text with the quoted words marked, or what's left of a page nobody could read. */
function Sheet({ page, quote, silent }: { page: PageId; quote?: string; silent: boolean }) {
  const p = PAGE_TEXT[page];
  const [before = "", after = ""] = p && quote ? p.text.split(quote) : [];
  return (
    <figure className="took rounded-md bg-white px-5 py-4 shadow-[0_0_0_1px_rgb(16_34_54/0.06),0_14px_28px_-20px_rgb(16_34_54/0.5)] sm:px-6">
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-[13.5px] text-ink-2">
        <span className="font-medium text-ink">{pageName(page)}</span>
        {p?.rough ? <span className="text-warn">Hard to read</span> : silent ? <span>Searched, and doesn&rsquo;t say</span> : p ? <span>{p.date}</span> : <span className="text-danger">Unreadable</span>}
      </figcaption>
      {p ? (
        <div className={clsx("mt-3 font-mono text-[13px] leading-[1.65] text-ink-2", p.rough && "scan-soft")}>
          <p className="font-medium text-ink uppercase">{p.title}</p>
          <p>
            {quote ? (
              <>
                {before}
                <mark className="took-words">{quote}</mark>
                {after}
              </>
            ) : (
              p.text
            )}
          </p>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2.5 pb-1" aria-hidden="true">
          {[92, 78, 86, 40].map((w) => (
            <span key={w} className="h-2.5 rounded-xs bg-[#c4cddb] blur-[2.5px]" style={{ width: `${w}%` }} />
          ))}
        </div>
      )}
    </figure>
  );
}

function RecordAnswer({ ask, phase, open, onOpen, onReview }: { ask: RecordAsk; phase: Phase; open: PageId | null; onOpen: (p: PageId) => void; onReview: () => void }) {
  const covered = phase === "reviewed";
  const scope: RecordScope = { quoted: 6, pages: READABLE, review: ask.absence && covered ? { id: "sample", covers: true, finishedAt: null } : null };
  const held = ask.absence && !covered;
  const point = (p: RecordPoint) => (
    <li key={p.text} className="flex flex-col gap-2">
      <p className="text-md">{p.text}</p>
      {p.page ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {p.quote ? <ResultBadge status={PAGE_TEXT[p.page]?.rough ? { kind: "review", word: "Needs review" } : { kind: "verified", word: "Verified" }} /> : null}
          <button
            type="button"
            aria-pressed={open === p.page}
            onClick={() => onOpen(p.page!)}
            className="tap-target cursor-pointer rounded-sm text-left underline decoration-current/40 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
          >
            {p.quote ? "From " : "Open "}
            {pageName(p.page)}
          </button>
          {PAGE_TEXT[p.page]?.rough ? <span className="basis-full text-muted">This page was hard to read, so its text may not match the page.</span> : null}
        </p>
      ) : null}
    </li>
  );
  return (
    <div role="region" aria-label="Answer" aria-live="polite" className="flex flex-col">
      {held ? (
        <>
          <p className="text-md text-muted italic">{absenceWithheldCopy(scope)}</p>
          <div className="mt-6 flex min-h-12 items-center">
            {phase === "reviewing" ? (
              <p className="flex items-center gap-2 text-[15px] text-ink-2">
                <WorkingMark size={16} /> Going through every page
              </p>
            ) : (
              <button type="button" onClick={onReview} className={siteButton("primary")}>
                Review all records, then ask again
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-lg font-semibold tracking-headline">{ask.bottomLine}</p>
          {ask.absence ? <p className="pt-1 text-xs text-muted">{ABSENCE_UNCHECKED_COPY}</p> : null}
          {ask.why.length ? (
            <Part title="Why">
              <ul className="flex flex-col gap-4">{ask.why.map(point)}</ul>
            </Part>
          ) : null}
          <Part title="What you might be missing">
            <ul className="flex flex-col gap-4">{ask.missing.map(point)}</ul>
          </Part>
          <Part title="Next step">
            <p className="text-md">
              {ask.next}{" "}
              {ask.why.some((w) => w.page && PAGE_TEXT[w.page]?.rough) ? (
                <a href="#page-check" className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
                  Try it below
                </a>
              ) : null}
            </p>
          </Part>
        </>
      )}
      <p className="pt-6 text-xs text-muted">{recordScopeLine(scope)}</p>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 pt-7">
      <h3 className="text-xs font-medium text-muted">{title}</h3>
      {children}
    </div>
  );
}
