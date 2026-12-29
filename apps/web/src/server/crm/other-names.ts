import "server-only";
import type { Queryable } from "@spector/db";
import { rows } from "@/server/sql";

/** What else a client or a person goes by: a trading name, a maiden name, the name of a record merged into theirs. */
export interface OtherName {
  id: string;
  alias: string;
}

/** The first given first. */
export const otherNames = (q: Queryable, object: "client" | "person", id: string): Promise<OtherName[]> =>
  rows<OtherName>(q, `select id, alias from public.name_aliases where ${object}_id = $1 order by created_at, id`, [id]);
