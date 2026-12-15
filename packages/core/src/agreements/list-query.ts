/* The Agreements home's address: search, whose, status, client, matter, sort and layout, with only non-defaults written. */
import { AGREEMENT_STATUSES, type AgreementStatus } from "./status";

export type AgreementsQuery = {
  status: AgreementStatus | "all";
  q: string;
  /**
   * Anyone's (the whole firm's), the reader's own (they made it, sent it or sign it), or those waiting on the reader
   * ("turn"): to sign, to approve, or sent back to change. The desk as it opens is the reader's own; a search or a
   * filter looks firm-wide unless it says otherwise.
   */
  owner: "anyone" | "me" | "turn";
  client: string | null;
  /** One matter's agreements: what a matter's record opens with See all. */
  matter: string | null;
  sort: "activity" | "title" | "created" | "value";
  /** Recent agreements as pages on the desk, or as a table. */
  layout: "grid" | "list";
};

export const DEFAULT_AGREEMENTS_QUERY: AgreementsQuery = {
  status: "all",
  q: "",
  owner: "anyone",
  client: null,
  matter: null,
  sort: "activity",
  layout: "grid",
};

/** The desk with nothing asked of it: no search, status, client or matter. Then it opens on the reader's own. */
const asked = (q: Pick<AgreementsQuery, "status" | "q" | "client" | "matter">) =>
  q.status !== "all" || q.q !== "" || q.client !== null || q.matter !== null;

/** Whose agreements an address shows when it doesn't say. */
const usualOwner = (q: Pick<AgreementsQuery, "status" | "q" | "client" | "matter">): AgreementsQuery["owner"] => (asked(q) ? "anyone" : "me");

/** The home shows its results and nothing else: something was searched or filtered for. */
export const isNarrowed = (q: AgreementsQuery): boolean => asked(q) || q.owner === "turn";

const SORTS = ["activity", "title", "created", "value"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAgreementsQuery(params: URLSearchParams): AgreementsQuery {
  const status = params.get("status");
  const sort = params.get("sort");
  const client = params.get("client");
  const matter = params.get("matter");
  const owner = params.get("owner");
  const narrowed = {
    status: (AGREEMENT_STATUSES as readonly string[]).includes(status ?? "") ? (status as AgreementStatus) : ("all" as const),
    q: (params.get("q") ?? "").trim().slice(0, 200),
    client: client && UUID.test(client) ? client.toLowerCase() : null,
    matter: matter && UUID.test(matter) ? matter.toLowerCase() : null,
  };
  return {
    ...narrowed,
    owner: owner === "me" || owner === "turn" || owner === "anyone" ? owner : usualOwner(narrowed),
    layout: params.get("layout") === "list" ? "list" : "grid",
    sort: (SORTS as readonly string[]).includes(sort ?? "") ? (sort as AgreementsQuery["sort"]) : "activity",
  };
}

export function agreementsHref(q: Partial<AgreementsQuery>): string {
  const full = { ...DEFAULT_AGREEMENTS_QUERY, ...q, q: (q.q ?? "").trim() };
  const owner = q.owner ?? usualOwner(full);
  const params = new URLSearchParams();
  if (full.status !== "all") params.set("status", full.status);
  if (full.q) params.set("q", full.q);
  if (owner !== usualOwner(full)) params.set("owner", owner);
  if (full.client) params.set("client", full.client);
  if (full.matter) params.set("matter", full.matter);
  if (full.sort !== "activity") params.set("sort", full.sort);
  if (full.layout !== "grid") params.set("layout", full.layout);
  const query = params.toString();
  return query ? `/agreements?${query}` : "/agreements";
}
