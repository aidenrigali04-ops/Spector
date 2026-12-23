import { connection } from "next/server";
import { ReadPagesQuery } from "@spector/core";
import { readRecordPageSpan } from "@spector/db";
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
 * A short run of one record's pages (F track, slice 1): `?matter=<id>&record=<id>&from=3&to=5`, at most five pages,
 * each cut at four thousand characters and marked when cut. Read-only. The record must be on the matter named.
 *
 * 404 while the readers are off; 401 signed out; 400 a query that can't be read; 404 a matter or record that is
 * missing, elsewhere or closed to this member, alike; 503 when the scope couldn't be looked up. Otherwise 200 with
 * `{ status: "ok", rows, retrievedAt }`, `{ status: "empty" }` (no such pages) or `{ status: "unavailable", reason }`.
 */
export async function GET(request: Request) {
  await connection();
  if (!workflowReadersOn(process.env)) return readError(404, READ_NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return readError(401, READ_SIGN_IN_COPY);
  const query = ReadPagesQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return readError(400, READ_BAD_REQUEST_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return readError(404, READ_NOT_FOUND_COPY);
  const { matter, record, from, to } = query.data;
  try {
    const read = await readRecordPageSpan(db, member, { matterId: matter, recordId: record, from, to }, { off: workflowReadersOff(process.env) });
    return read.status === "not_found" ? readError(404, READ_NOT_FOUND_COPY) : readJson(read);
  } catch {
    return readError(503, READ_UNAVAILABLE_COPY);
  }
}
