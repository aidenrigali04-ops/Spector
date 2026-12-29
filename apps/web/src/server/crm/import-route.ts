import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { currentMember, type Member } from "@/lib/member";
import { PRIVATE } from "./route-guard";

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
 * A route that takes an import's rows as JSON and answers with what `run` did, or would do. The rows come here rather
 * than through a server action, whose body Next caps at 1 MB, as a document's save does.
 *
 * - 200 { result }; 400 { message }: it can't be imported as sent; 401 signed out; 403 not one who imports.
 * - 413, 415: refused as sent. 500: failed, worth trying again.
 */
export function importRoute<T>(
  words: { signIn: string; asSent: string; tooBig: string },
  run: (body: unknown, member: Member) => Promise<{ ok: true; result: T } | { ok: false; status: number; message: string }>,
) {
  return async function POST(request: NextRequest): Promise<Response> {
    if (!fromThisSite(request)) return answer({ message: "Import from Spector itself." }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return answer({ message: words.asSent }, 415);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return answer({ message: words.tooBig }, 413);
    try {
      const member = await currentMember();
      if (!member) return answer({ error: "sign_in", message: words.signIn }, 401);
      let body: unknown;
      try {
        const text = await request.text();
        if (Buffer.byteLength(text) > MAX_BODY_BYTES) return answer({ message: words.tooBig }, 413);
        body = JSON.parse(text);
      } catch {
        return answer({ message: words.asSent }, 400);
      }
      const done = await run(body, member);
      return done.ok ? answer({ result: done.result }) : answer({ message: done.message }, done.status);
    } catch (err) {
      unstable_rethrow(err);
      console.error("[spector] An import failed", err);
      return answer({ message: "The import didn't run. Try again." }, 500);
    }
  };
}
