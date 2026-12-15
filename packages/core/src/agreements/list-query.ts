/* The Agreements home's address: the status list, search, owner, client, matter and sort, with only non-defaults written. */
import { AGREEMENT_STATUSES, type AgreementStatus } from "./status";

export type AgreementsQuery = {
  status: AgreementStatus | "all";
  q: string;
  /** Anyone's, the reader's own, or those waiting on the reader to sign or approve now ("turn"). */
  owner: "anyone" | "me" | "turn";
  client: string | null;
  /** One matter's agreements: what a matter's record opens with See all. */
  matter: string | null;
  sort: "activity" | "title" | "created" | "value";
};

export const DEFAULT_AGREEMENTS_QUERY: AgreementsQuery = {
  status: "all",
  q: "",
  owner: "anyone",
  client: null,
  matter: null,
  sort: "activity",
};

const SORTS = ["activity", "title", "created", "value"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAgreementsQuery(params: URLSearchParams): AgreementsQuery {
  const status = params.get("status");
  const sort = params.get("sort");
  const client = params.get("client");
  const matter = params.get("matter");
  return {
    status: (AGREEMENT_STATUSES as readonly string[]).includes(status ?? "") ? (status as AgreementStatus) : "all",
    q: (params.get("q") ?? "").trim().slice(0, 200),
    owner: params.get("owner") === "me" ? "me" : params.get("owner") === "turn" ? "turn" : "anyone",
    client: client && UUID.test(client) ? client.toLowerCase() : null,
    matter: matter && UUID.test(matter) ? matter.toLowerCase() : null,
    sort: (SORTS as readonly string[]).includes(sort ?? "") ? (sort as AgreementsQuery["sort"]) : "activity",
  };
}

export function agreementsHref(q: Partial<AgreementsQuery>): string {
  const full = { ...DEFAULT_AGREEMENTS_QUERY, ...q };
  const params = new URLSearchParams();
  if (full.status !== "all") params.set("status", full.status);
  if (full.q.trim()) params.set("q", full.q.trim());
  if (full.owner !== "anyone") params.set("owner", full.owner);
  if (full.client) params.set("client", full.client);
  if (full.matter) params.set("matter", full.matter);
  if (full.sort !== "activity") params.set("sort", full.sort);
  const query = params.toString();
  return query ? `/agreements?${query}` : "/agreements";
}
