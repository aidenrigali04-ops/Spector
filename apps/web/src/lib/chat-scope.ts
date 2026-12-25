import { HOME_PATH } from "./site-routing";

/**
 * What a new chat is about (D1, the right matter): nothing yet, a client with no matter chosen, or a matter with
 * the client it belongs to. One strict union from the record's Chat button to the database, so a client's launch
 * never loses its client and a matter is never paired with the wrong client.
 */
export type ChatScope =
  | { kind: "unfiled" }
  | { kind: "client"; client: { id: string; name: string } }
  /** `clientId`: the client the matter was picked under, checked by the server; null only where it isn't known (sent as the old matter-only request). */
  | { kind: "matter"; matter: { id: string; name: string }; clientId: string | null };

export const UNFILED: ChatScope = { kind: "unfiled" };

/** A chat started beside an agreement. The server files it where the agreement is, so only the agreement is named. */
export interface AgreementScope {
  kind: "agreement";
  agreementId: string;
}

type ScopeRequest =
  | { kind: "unfiled" }
  | { kind: "client"; clientId: string }
  | { kind: "matter"; matterId: string; clientId: string }
  | AgreementScope;

/** The body of `POST /api/chats` for a scope. */
export function scopeBody(scope: ChatScope | AgreementScope): { scope: ScopeRequest } | { matterId: string } {
  if (scope.kind === "agreement") return { scope: { kind: "agreement", agreementId: scope.agreementId } };
  if (scope.kind === "client") return { scope: { kind: "client", clientId: scope.client.id } };
  if (scope.kind === "matter") {
    return scope.clientId === null
      ? { matterId: scope.matter.id }
      : { scope: { kind: "matter", matterId: scope.matter.id, clientId: scope.clientId } };
  }
  return { scope: { kind: "unfiled" } };
}

export const scopeMatter = (scope: ChatScope) => (scope.kind === "matter" ? scope.matter : null);
export const scopeClient = (scope: ChatScope) => (scope.kind === "client" ? scope.client : null);

/** Home's address for a scope, so a reload or Back keeps it: `/dashboard?client=<id>`, `/dashboard?matter=<id>`, or `/dashboard`. */
export function scopeHref(scope: ChatScope): string {
  if (scope.kind === "client") return `${HOME_PATH}?client=${encodeURIComponent(scope.client.id)}`;
  if (scope.kind === "matter") return `${HOME_PATH}?matter=${encodeURIComponent(scope.matter.id)}`;
  return HOME_PATH;
}

/** Two scopes name the same client or matter (names aside). */
export function sameScope(a: ChatScope, b: ChatScope): boolean {
  if (a.kind === "client" && b.kind === "client") return a.client.id === b.client.id;
  if (a.kind === "matter" && b.kind === "matter") return a.matter.id === b.matter.id && a.clientId === b.clientId;
  return a.kind === b.kind;
}

/** What a record's Chat seeds (its refs) is about: the matter it names (with its client), else the client, else nothing. */
export function scopeFromRefs(refs: readonly { kind: string; id: string; label: string; clientId?: string }[]): ChatScope {
  const matter = refs.find((r) => r.kind === "matter");
  if (matter) return { kind: "matter", matter: { id: matter.id, name: matter.label }, clientId: matter.clientId ?? null };
  const client = refs.find((r) => r.kind === "client");
  if (client) return { kind: "client", client: { id: client.id, name: client.label } };
  return UNFILED;
}
