import { connection } from "next/server";
import { ReadQuery } from "@spector/core";
import { ReadCursorError, readScoped } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import {
  READ_BAD_REQUEST_COPY,
  READ_NOT_FOUND_COPY,
  READ_SIGN_IN_COPY,
  READ_UNAVAILABLE_COPY,
  readError,
  readJson,
  workflowReadersOff,
  workflowReadersOn,
} from "@/server/workflows/readers";

/**
 * What a workflow may read about one client or one matter (F track, slice 1). Read-only: this route has no other
 * method. `?matter=<id>` or `?client=<id>`, with `readers=a,b` (all when left out), `limit`, a `cursor` for one
 * reader, and `from` (a day) and `days` for the calendar.
 *
 * 404 while the readers are off; 401 signed out; 400 a query or cursor that can't be read; 404 a client or matter
 * that is missing, in another firm or closed to this member, alike; 503 when the scope itself couldn't be looked up.
 * Otherwise 200 with `{ status: "ok" | "partial" | "unavailable", scope, sections, gaps, retrievedAt }`: a reader
 * that could not answer is named in `gaps` and its section says `unavailable`, never `empty`.
 */
export async function GET(request: Request) {
  await connection();
  if (!workflowReadersOn(process.env)) return readError(404, READ_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return readError(401, READ_SIGN_IN_COPY);
  const query = ReadQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return readError(400, READ_BAD_REQUEST_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return readError(404, READ_NOT_FOUND_COPY);
  const { client, matter, ...page } = query.data;
  try {
    const read = await readScoped(db, member, matter ? { matterId: matter } : { clientId: client! }, { ...page, off: workflowReadersOff(process.env) });
    return read.status === "not_found" ? readError(404, READ_NOT_FOUND_COPY) : readJson(read);
  } catch (err) {
    if (err instanceof ReadCursorError) return readError(400, READ_BAD_REQUEST_COPY);
    return readError(503, READ_UNAVAILABLE_COPY);
  }
}
