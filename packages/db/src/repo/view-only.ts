import type { SpectorDb } from "../types";
import { pgCode, type Actor } from "./errors";

/**
 * For a write the server makes for somebody: the database's guard (`private.refuse_viewer`) asks who is signed in, and
 * the server is nobody. Throws what the guard throws when the matter was shared with them to look at, so a caller
 * answers both alike.
 */
export async function refuseIfViewOnly(db: SpectorDb, m: Actor, matterId: string): Promise<void> {
  let looks: boolean;
  try {
    looks = (await db.asMember(m.userId, (q) => q.query<{ v: boolean }>("select private.views_matter_only($1) as v", [matterId]))).rows[0]?.v === true;
  } catch (err) {
    // The database hasn't had the change that asks yet, so nobody has such a share.
    if (pgCode(err) === "42883") return;
    throw err;
  }
  if (looks) throw Object.assign(new Error("You can view this matter, not change it."), { code: "42501", hint: "view_only" });
}
