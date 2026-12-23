import { MAX_WORD_SEND_BYTES, wordUploadProblem } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { importWordDocument } from "@/server/docs/import";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status: number) => Response.json(body, { status, headers: PRIVATE });

/** The form around the file: its fields and boundaries. */
const FORM_ROOM = 64 * 1024;

export const maxDuration = 60;

/** What the person is told, for each refusal of the file itself. */
const SAID = {
  unreadable: "That file couldn't be opened as a Word document. If it has a password, remove it in Word, then upload it again.",
  too_large: "That Word file holds more text than one document can.",
};

/**
 * Open > Upload (server/docs/import.ts): POST multipart { file, clientId, matterId? } makes a new document from a Word
 * file. The browser sends the file without its pictures (Docs doesn't bring them in).
 *
 * - 200 { id, left }: the new document, and what the file had that it left out (images, equations, comments, changes).
 * - 400 { error: "invalid_file", message }: not a .docx, or empty. 400 invalid_filing: the client or matter isn't one
 *   this person can file under. 413 too_large { message }. 422 unreadable { message }: not a Word file Docs can read.
 * - 404 not_found: nobody signed in. 403: another site asked. 415: not a form. 500: failed, worth trying again.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data"))
    return answer({ error: "unsupported" }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_WORD_SEND_BYTES + FORM_ROOM)
    return answer({ error: "too_large", message: SAID.too_large }, 413);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return answer({ error: "bad_request" }, 400);
    }
    const file = form.get("file");
    if (!(file instanceof File)) return answer({ error: "invalid_file", message: "Choose a Word file (.docx)." }, 400);
    const problem = wordUploadProblem({ name: file.name, size: file.size });
    if (problem && file.size <= MAX_WORD_SEND_BYTES) return answer({ error: "invalid_file", message: problem }, 400);
    if (file.size > MAX_WORD_SEND_BYTES) return answer({ error: "too_large", message: SAID.too_large }, 413);
    const matter = form.get("matterId");
    const result = await importWordDocument(
      member,
      { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) },
      { clientId: form.get("clientId"), matterId: typeof matter === "string" && matter ? matter : null },
    );
    if ("id" in result) return answer(result, 200);
    switch (result.error) {
      case "invalid":
        return answer({ error: "invalid_filing" }, 400);
      case "unreadable":
        return answer({ error: "unreadable", message: SAID.unreadable }, 422);
      case "too_large":
        return answer({ error: "too_large", message: SAID.too_large }, 413);
      default:
        return answer({ error: "failed" }, 500);
    }
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not open a Word file", err);
    return answer({ error: "failed" }, 500);
  }
}
