"use client";

import type { FoundRecord, FoundWords, RecordSearch } from "@spector/db";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { findHash } from "@/lib/find-words";
import { Badge, Button, Callout, EmptyState, FOCUS_RING, Skeleton } from "../ui";
import { PAGE_QUALITY, plural, RECORD_STATUS } from "./record-copy";
import { askRecords, NO_ANSWER, type NoAnswer } from "./search-api";

/** A record in the page viewer, at a page, with the words along so they're marked there. */
export const recordHref = (matterId: string, recordId: string, page: number | null, words: string): string =>
  `/matters/${matterId}/records/${recordId}${page === null ? "" : `?p=${page}${findHash(words)}`}`;

/** The words found look the same in the results and in the page viewer, and unlike a cited passage. */
export const FOUND_MARK = "rounded-xs bg-cta-soft-hover font-medium text-ink";

export const HOW_TO_SEARCH =
  "Every word has to be on the same page. Put quotes around words that belong together, OR between two that will both do, a minus before one to leave out, and * after the start of a word. Common words, like “the”, count only by themselves or in quotes.";

/** Words the file still holds and the page doesn't show are found too, and never pass for what the page says. */
export const NOT_ON_PAGE = "Deleted, hidden or in a comment";

/** What a search couldn't cover. An empty answer isn't proof that something isn't there, so this is said with every one. */
export function notCovered({ pages, waiting, failed }: RecordSearch["unread"]): string | null {
  const parts = [
    pages ? `${plural(pages, "page")} couldn't be read` : null,
    waiting ? `${plural(waiting, "record")} ${waiting === 1 ? "hasn't" : "haven't"} been read yet` : null,
    failed ? `${plural(failed, "record")} couldn't be read` : null,
  ].filter((p) => p !== null);
  return parts.length ? `${new Intl.ListFormat("en").format(parts)}, so this doesn't cover ${pages + waiting + failed === 1 ? "it" : "them"}.` : null;
}

export function foundText({ total, pages }: Pick<RecordSearch, "total" | "pages">): string {
  return pages ? `${plural(total, "record")}, ${plural(pages, "page")}` : `${plural(total, "record")} with this name`;
}

export interface RecordSearchState {
  /** The answer on screen; while newer words are asked for, still the last one. */
  answer: RecordSearch | null;
  problem: NoAnswer | null;
  /** The words the answer is for. */
  words: string;
  loading: boolean;
  /** Reads the next records under these; it can fail by itself. */
  more: () => void;
  moreState: "ready" | "loading" | "failed";
  again: () => void;
}

/** Asks for records as the words change; nothing for none. */
export function useRecordSearch(asked: string, matterId?: string): RecordSearchState {
  const words = asked.trim();
  const [got, setGot] = useState<{ words: string; answer: RecordSearch | NoAnswer } | null>(null);
  const [tries, setTries] = useState(0);
  const [moreState, setMoreState] = useState<RecordSearchState["moreState"]>("ready");
  const asking = useRef<AbortController | null>(null);
  // With the box emptied, the last answer goes too: the next search starts from nothing.
  if (!words && got) setGot(null);

  useEffect(() => {
    if (!words) return;
    const controller = new AbortController();
    asking.current = controller;
    void askRecords({ q: words, matter: matterId }, controller.signal).then((answer) => {
      if (answer === null || controller.signal.aborted) return;
      setGot({ words, answer });
      setMoreState("ready");
    });
    return () => controller.abort();
  }, [words, matterId, tries]);

  const answer = got && typeof got.answer === "object" ? got.answer : null;
  const more = () => {
    const signal = asking.current?.signal;
    if (!answer || !got || got.words !== words || !signal || moreState === "loading") return;
    setMoreState("loading");
    void askRecords({ q: words, matter: matterId, skip: answer.records.length }, signal).then((next) => {
      if (next === null || signal.aborted) return;
      if (typeof next === "string") return setMoreState("failed");
      const have = new Set(answer.records.map((r) => r.id));
      setGot({ words, answer: { ...next, records: [...answer.records, ...next.records.filter((r) => !have.has(r.id))] } });
      setMoreState("ready");
    });
  };
  return {
    answer,
    problem: got && typeof got.answer === "string" ? got.answer : null,
    words: got?.words ?? words,
    loading: Boolean(words) && got?.words !== words,
    more,
    moreState,
    again: () => {
      setGot(null);
      setTries((n) => n + 1);
    },
  };
}

export function Words({ words }: { words: FoundWords }) {
  return words.map((w, i) => (w.found ? <mark key={i} className={FOUND_MARK}>{w.text}</mark> : <Fragment key={i}>{w.text}</Fragment>));
}

/**
 * What a search of records found: each record with the pages that fit best and the words around the match, opening the
 * page viewer there. `matters`: say which matter each is on, for a search across them.
 */
export function RecordResults({ search, matters = false, heading: Heading = "h3" }: { search: RecordSearchState; matters?: boolean; heading?: "h2" | "h3" }) {
  const { answer, problem, words, loading } = search;
  if (problem) {
    return (
      <Callout tone={problem === "not_yet" ? "info" : problem === "too_long" ? "warn" : "danger"} title={NO_ANSWER[problem]} action={<Button size="sm" onClick={search.again}>Try again</Button>} />
    );
  }
  if (!answer) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <p role="status" className="sr-only">
          Searching…
        </p>
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  const missing = notCovered(answer.unread);
  if (answer.total === 0) {
    return (
      <div aria-busy={loading} className={cn("transition-opacity duration-[var(--dur-fast)]", loading && "opacity-60")}>
        <p role="status" className="sr-only">
          Nothing found
        </p>
        <EmptyState title={<span className="break-words">Nothing found for “{words}”</span>} className="py-10">
          {HOW_TO_SEARCH}
        </EmptyState>
        {missing ? <Callout tone="warn">{missing}</Callout> : null}
      </div>
    );
  }
  return (
    <div aria-busy={loading} className={cn("flex flex-col gap-2 transition-opacity duration-[var(--dur-fast)]", loading && "opacity-60")}>
      <p role="status" className="text-sm text-muted">
        {foundText(answer)}
      </p>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {answer.records.map((r) => (
          <Found key={r.id} record={r} words={words} matters={matters} Heading={Heading} />
        ))}
      </ul>
      {answer.total > answer.records.length ? (
        <div className="flex flex-col items-center gap-2 pt-1">
          {search.moreState === "failed" ? (
            <p role="alert" className="text-sm text-ink">
              Couldn&apos;t load more records.
            </p>
          ) : null}
          <Button size="sm" loading={search.moreState === "loading"} onClick={search.more}>
            Show more records
          </Button>
        </div>
      ) : null}
      {missing ? <p className="text-sm text-muted">{missing}</p> : null}
    </div>
  );
}

function Found({ record: r, words, matters, Heading }: { record: FoundRecord; words: string; matters: boolean; Heading: "h2" | "h3" }) {
  return (
    <li className="flex flex-col gap-0.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Heading className="min-w-0 text-base">
          <Link href={recordHref(r.matter.id, r.id, r.best[0]?.page ?? null, words)} className={cn("inline-flex min-h-6 min-w-0 items-center font-medium text-cta-ink [overflow-wrap:anywhere] hover:underline", FOCUS_RING)}>
            {r.name}
          </Link>
        </Heading>
        {r.status === "ready" ? null : <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>}
        <span className="text-xs text-muted">{r.pages ? `On ${plural(r.pages, "page")}` : "Found by its name"}</span>
      </div>
      {matters ? (
        <p className="text-xs text-muted">
          <Link href={`/matters/${r.matter.id}`} className={cn("inline-flex min-h-6 min-w-0 items-center [overflow-wrap:anywhere] hover:text-ink hover:underline", FOCUS_RING)}>
            {r.matter.number} {r.matter.name}
          </Link>{" "}
          · {r.client.name}
        </p>
      ) : null}
      {r.best.length ? (
        <ul className="-mx-2 flex flex-col">
          {r.best.map((b) => (
            <li key={b.page}>
              <Link href={recordHref(r.matter.id, r.id, b.page, words)} className={cn("flex gap-3 rounded-sm px-2 py-1.5 text-sm hover:bg-surface", FOCUS_RING)}>
                <span className="w-16 shrink-0 font-medium text-ink-2 tabular-nums">Page {b.page}</span>
                <span className="min-w-0 break-words text-ink-2">
                  {b.unshown ? (
                    <>
                      <Badge tone="warn">{NOT_ON_PAGE}</Badge>{" "}
                    </>
                  ) : null}
                  <Words words={b.words} />
                  {b.quality === "low_confidence" || b.quality === "typed" ? (
                    <>
                      {" "}
                      <Badge tone={PAGE_QUALITY[b.quality].tone}>{PAGE_QUALITY[b.quality].label}</Badge>
                    </>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
