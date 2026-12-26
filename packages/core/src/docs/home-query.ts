/* The Docs home's address: its search, filters, sort and layout, with only non-defaults written. */

export type DocsHomeQuery = {
  q: string;
  client: string | null;
  matter: string | null;
  owner: "anyone" | "me" | "not-me";
  /** Only the documents the reader starred. */
  starred: boolean;
  sort: "opened" | "modified" | "title";
  layout: "list" | "grid";
};

const OWNERS = ["anyone", "me", "not-me"] as const;
const SORTS = ["opened", "modified", "title"] as const;
const LAYOUTS = ["list", "grid"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneOf = <T extends string>(values: readonly T[], value: string | null, fallback: T): T =>
  values.find((v) => v === value) ?? fallback;

const id = (value: string | null) => (value && UUID.test(value) ? value : null);

export function parseDocsHomeQuery(params: URLSearchParams): DocsHomeQuery {
  return {
    q: (params.get("q") ?? "").trim(),
    client: id(params.get("client")),
    matter: id(params.get("matter")),
    owner: oneOf(OWNERS, params.get("owner"), "anyone"),
    starred: params.get("starred") === "1",
    sort: oneOf(SORTS, params.get("sort"), "opened"),
    layout: oneOf(LAYOUTS, params.get("layout"), "list"),
  };
}

export function docsHomeHref(q: DocsHomeQuery): string {
  const params = new URLSearchParams();
  if (q.q.trim()) params.set("q", q.q.trim());
  if (q.client) params.set("client", q.client);
  if (q.matter) params.set("matter", q.matter);
  if (q.owner !== "anyone") params.set("owner", q.owner);
  if (q.starred) params.set("starred", "1");
  if (q.sort !== "opened") params.set("sort", q.sort);
  if (q.layout !== "list") params.set("layout", q.layout);
  const query = params.toString();
  return query ? `/docs?${query}` : "/docs";
}
