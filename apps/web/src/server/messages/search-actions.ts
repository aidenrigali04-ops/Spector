"use server";

import { search, searchNames, type Search, type SearchNames, type SearchSort, type SearchTab } from "./search";
import { asLoaded, type Result } from "./write";

/* What the search box and its page ask for once they're on screen. */

export async function moreFound(text: string, tab: SearchTab, sort: SearchSort, skip: number): Promise<Result<Search>> {
  return asLoaded(async () => (typeof text === "string" && Number.isInteger(skip) && skip >= 0 ? search(text, tab, sort, skip) : null), "Couldn't load more. Try again.");
}

export async function loadSearchNames(): Promise<SearchNames> {
  return searchNames();
}
