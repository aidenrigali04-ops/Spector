"use client";

import { shownWords } from "@spector/core";
import type { FoundInRecord } from "@spector/db";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, Fragment, use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { cutAtFinds, findHash, pagesAround, type Span } from "@/lib/find-words";
import { scrollWithin } from "@/lib/scroll-within";
import { SearchBox } from "../crm/quick-filters";
import { Button, FOCUS_RING } from "../ui";
import { plural } from "./record-copy";
import { FOUND_MARK, recordHref } from "./record-results";
import { askRecord, NO_ANSWER, type NoAnswer } from "./search-api";
import { useFindWords } from "./use-find-words";

/*
 * Looking for words inside one record, in the page viewer: the box, the pages that have them, and the words marked on
 * the page that's open. They're at the end of the address (see lib/find-words.ts), so they go along from page to page
 * and a result opens with its words already marked.
 */

interface Find {
  words: string;
  setWords: (words: string) => void;
  /** Every page with the words; null until it's known. */
  pages: number[] | null;
  /** Where they are on the page that's open, and in what the file holds beside it. */
  spans: Span[];
  unshown: Span[];
  problem: NoAnswer | null;
  again: () => void;
}

const FindContext = createContext<Find | null>(null);
export const useFind = (): Find => {
  const find = use(FindContext);
  if (!find) throw new Error("A page viewer's part outside FindProvider");
  return find;
};

/** `revision`: the page's text as it stands, so a correction is looked through again. */
export function FindProvider({ record, page, revision, children }: { record: string; page: number; revision: number; children: React.ReactNode }) {
  const router = useRouter();
  const refresh = useEffectEvent(() => router.refresh());
  const [words, setWords] = useFindWords();
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ words: string; page: number; revision: number; answer: FoundInRecord | NoAnswer } | null>(null);

  useEffect(() => {
    if (!words) return;
    const controller = new AbortController();
    void askRecord({ record, q: words, page }, controller.signal).then((answer) => {
      if (answer === null || controller.signal.aborted) return;
      // The places are in the text as it is now. When somebody has corrected it since the page was opened, it's fetched.
      const reading = (typeof answer === "object" ? answer.revision : null) ?? revision;
      setGot({ words, page, revision: reading, answer });
      if (reading !== revision) refresh();
    });
    return () => controller.abort();
  }, [record, words, page, revision, tries]);

  const value = useMemo<Find>(() => {
    // The pages are the same whichever one is open, so the last answer holds while the next page's is on its way.
    const now = got?.words === words ? got : null;
    const answer = now && typeof now.answer === "object" ? now.answer : null;
    const here = answer && now!.page === page && now!.revision === revision ? answer : null;
    return {
      words,
      setWords,
      pages: answer?.pages ?? null,
      spans: here?.spans ?? NONE,
      unshown: here?.unshown ?? NONE,
      problem: now && typeof now.answer === "string" ? now.answer : null,
      again: () => {
        setGot(null);
        setTries((n) => n + 1);
      },
    };
  }, [got, words, setWords, page, revision]);
  return <FindContext value={value}>{children}</FindContext>;
}
const NONE: Span[] = [];

/** The box above the pages, what was found, and the way to the page before and after. */
export function FindBar({ matterId, record, page, unreadable }: { matterId: string; record: string; page: number; unreadable: number }) {
  const { words, setWords, pages, problem, again } = useFind();
  const router = useRouter();
  const around = pages ? pagesAround(pages, page) : null;
  const to = (n: number) => recordHref(matterId, record, n, words);
  const link = cn("text-cta-ink hover:underline", FOCUS_RING);
  return (
    // It stays in sight while the page under it scrolls, so the next match is always one press away.
    <form
      role="search"
      aria-label="This record"
      onSubmit={(e) => {
        e.preventDefault();
        // Enter goes on to the next page with the words, once these are the words that were looked for.
        if (around && e.currentTarget.querySelector("input")?.value.trim() === words) router.push(to(around.next));
      }}
      className={cn("-mx-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-6 text-sm", words && "sticky top-0 z-10 border-b border-line bg-paper py-2")}
    >
      <SearchBox label="Find in this record" placeholder="Find in this record" value={words} onSearch={setWords} />
      {words ? (
        <>
          <p role="status" className="text-ink-2">
            {problem ? NO_ANSWER[problem] : pages === null ? "Looking…" : foundOn(pages, page, unreadable)}
          </p>
          {problem ? (
            <Button size="xs" onClick={again}>
              Try again
            </Button>
          ) : null}
          {around ? (
            <span className="flex gap-3">
              <Link href={to(around.previous)} className={link}>
                Previous match
              </Link>
              <Link href={to(around.next)} className={link}>
                Next match
              </Link>
            </span>
          ) : null}
        </>
      ) : null}
    </form>
  );
}

/** "On 3 pages, this one included", or that there are none; and how many pages couldn't be looked through. */
export function foundOn(pages: number[], page: number, unreadable: number): string {
  const unread = unreadable ? `${plural(unreadable, "page")} couldn't be read.` : "";
  if (pages.length === 0) return unread ? `Not found, but ${unread}` : "Not in this record.";
  const here = pages.includes(page);
  const on = pages.length > 1 ? `On ${pages.length} pages, ${here ? "this one included" : "not this one"}` : here ? "Only on this page" : `Only on page ${pages[0]}`;
  return unread ? `${on}. ${unread}` : on;
}

/** A link inside the viewer: what's being looked for goes along. `end` is where it leads otherwise ("#passage"). */
export function ViewerLink({ href, end = "", ...props }: Omit<React.ComponentProps<typeof Link>, "href"> & { href: string; end?: string }) {
  const { words } = useFind();
  return <Link {...props} href={`${href}${findHash(words) || end}`} />;
}

/** The pages with the words, first in the list of pages. */
export function FoundPages({ matterId, record, page }: { matterId: string; record: string; page: number }) {
  const { words, pages } = useFind();
  if (!pages?.length) return null;
  return (
    <div>
      <h2 className="px-2 pb-1 text-xs font-medium text-muted">With these words</h2>
      <ul className="flex flex-col">
        {pages.map((n) => (
          <li key={n}>
            <Link
              href={recordHref(matterId, record, n, words)}
              className={cn("flex rounded-sm px-2 py-1 text-sm text-ink tabular-nums hover:bg-surface", n === page && "bg-surface-strong", FOCUS_RING)}
            >
              Page {n}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A passage marked in the page's text; numbered when its words stand there more than once. */
export interface PassageMark extends Span {
  n: number;
}

/** A stretch of a text, with the words being looked for marked. */
const marked = (text: string, spans: Span[], from = 0, to = text.length) =>
  cutAtFinds(text, spans, from, to).map((p, i) =>
    p.found ? (
      <mark key={i} data-found className={FOUND_MARK}>
        {p.text}
      </mark>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  );

/** Brings the first of the words found in a box into sight, without taking the keyboard from the box they were typed in. */
function useFirstInSight(box: React.RefObject<HTMLElement | null>, spans: Span[]) {
  useEffect(() => {
    const first = spans.length ? box.current?.querySelector<HTMLElement>("mark[data-found]") : null;
    if (!first) return;
    scrollWithin(first, { block: "center" });
    // Typing in the box, the page around stays put: only a page opened with its words goes down to them.
    if (document.activeElement?.closest("[role='search'] input")) return;
    const at = first.getBoundingClientRect();
    if (at.top < 0 || at.bottom > window.innerHeight) scrollWithin(box.current, { block: "nearest" });
  }, [box, spans]);
}

const TEXT_BOX = "overflow-y-auto rounded-sm border border-line bg-card p-3 font-sans text-sm whitespace-pre-wrap text-ink";

/** The page's text, with the cited passage marked, and the words being looked for wherever they are. */
export function PageText({ text: kept, passages, lead }: { text: string; passages: PassageMark[]; lead: number | null }) {
  // The same length as it's kept, so every place in it still holds.
  const text = shownWords(kept);
  const { spans } = useFind();
  const box = useRef<HTMLPreElement>(null);
  useFirstInSight(box, spans);
  return (
    <pre ref={box} data-testid="page-text" className={cn("max-h-[70vh]", TEXT_BOX)}>
      {passages.map((m, i) => (
        <Fragment key={m.start}>
          {marked(text, spans, i === 0 ? 0 : passages[i - 1]!.end, m.start)}
          <mark id={i === lead ? "passage" : undefined} className="scroll-mt-24 rounded-sm bg-warn-soft text-ink">
            {m.n > 0 ? <sup className="mr-0.5 font-semibold tabular-nums">{m.n}</sup> : null}
            {marked(text, spans, m.start, m.end)}
          </mark>
        </Fragment>
      ))}
      {marked(text, spans, passages.at(-1)?.end ?? 0, text.length)}
    </pre>
  );
}

/** What the file holds here and the page doesn't show, in a box of its own: nobody should take it for what the page says. */
export function UnshownText({ text }: { text: string }) {
  const { spans, unshown } = useFind();
  const box = useRef<HTMLPreElement>(null);
  useFirstInSight(box, spans.length ? NONE : unshown);
  return (
    <section aria-labelledby="unshown-heading" className="flex flex-col gap-1">
      <h3 id="unshown-heading" className="text-sm font-medium text-ink">
        Changes, comments and hidden text
      </h3>
      <pre ref={box} data-testid="unshown-text" className={cn("max-h-[40vh]", TEXT_BOX)}>
        {marked(text, unshown)}
      </pre>
      <p className="text-xs text-muted">What was deleted, added, moved or hidden, and comments. Spector doesn&apos;t answer from these.</p>
    </section>
  );
}
