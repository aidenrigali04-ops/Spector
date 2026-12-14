import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { currentMember } from "@/lib/member";
import { importFile } from "@/server/crm/imports";
import { PRIVATE } from "@/server/crm/route-guard";

/** 10,000 rows from a 5 MB file, with their cells: a long import runs on PGlite for a minute or more. */
export const maxDuration = 300;

/**
 * The request as sent: a 5 MB file's cells as JSON, where a quote or a line break takes two bytes and a control
 * code six, with each row's number and brackets around them. The import checks the cells' length once parsed.
 */
const MAX_BODY_BYTES = 32 * 1024 * 1024;

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** Sent by the app's own pages: the origin is the host the request was sent to, as Next checks a server action's. */
function fromThisSite(request: NextRequest): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Import's Review (a dry run) and Import (the run): { object, fileName, onMatch, mapping, headers, rows, dry } in.
 * The file comes here rather than through a server action, whose body Next caps at 1 MB, as a document's save does.
 *
 * - 200 { result }: what the run did, or would do.
 * - 400 { message }: the file or its mapping can't be imported as sent; 401 signed out; 403 not one who imports.
 * - 413, 415: refused as sent. 500: failed, worth trying again.
 */
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return answer({ message: "Import from Spector itself." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return answer({ message: "This file can't be imported as sent." }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return answer({ message: "This file is over 5 MB. Split it, then import each part." }, 413);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "sign_in", message: "Sign in again, then import the file." }, 401);
    let body: unknown;
    try {
      const text = await request.text();
      if (Buffer.byteLength(text) > MAX_BODY_BYTES) return answer({ message: "This file is over 5 MB. Split it, then import each part." }, 413);
      body = JSON.parse(text);
    } catch {
      return answer({ message: "This file can't be imported as sent. Choose it again." }, 400);
    }
    const done = await importFile(body, member);
    return done.ok ? answer({ result: done.result }) : answer({ message: done.message }, done.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] An import failed", err);
    return answer({ message: "The import didn't run. Try again." }, 500);
  }
}
