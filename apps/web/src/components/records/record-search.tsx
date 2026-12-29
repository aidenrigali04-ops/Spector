"use client";

import { SearchBox } from "../crm/quick-filters";
import { RecordCrumbs } from "../crm/record-frame";
import { Skeleton } from "../ui";
import { HOW_TO_SEARCH, RecordResults, useRecordSearch } from "./record-results";
import { useFindWords } from "./use-find-words";

const FRAME = "mx-auto flex w-full max-w-[860px] flex-col gap-5 px-4 pt-6 pb-12 md:px-8";

export function RecordSearchSkeleton() {
  return (
    <div className={FRAME} aria-busy="true" aria-label="Loading the search">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-8 w-full" />
    </div>
  );
}

/** Every record the person can open, searched by what its pages say. */
export function RecordSearch() {
  const [words, setWords] = useFindWords();
  const search = useRecordSearch(words);
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className={FRAME}>
        <RecordCrumbs root="matters" current="Search records" />
        <h1 className="text-xl font-semibold text-ink">Search records</h1>
        <SearchBox wide label="Search records" placeholder="Words on a page, or a record's name" value={words} onSearch={setWords} />
        {words ? <RecordResults search={search} matters heading="h2" /> : <p className="max-w-prose text-sm text-muted">Finds the pages that say it, in the records of every matter you can open. {HOW_TO_SEARCH}</p>}
      </div>
    </div>
  );
}
