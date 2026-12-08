import { after, connection } from "next/server";
import {
  profileForMode,
  publicErrorMessage,
  validateCiteCheckDeps,
  type CiteCheckDeps,
} from "@spector/brain";
import { isUuid } from "@spector/db";
import {
  CHAT_NOT_FOUND_COPY,
  chatFileStore,
  chatModel,
  ndjsonResponse,
  parseTurnRequest,
  rememberText,
  runTurn,
  scheduleSummary,
  SIGN_IN_TO_ASK_COPY,
  turnContext,
  turnDocuments,
  turnRefusal,
  withDocuments,
} from "@/lib/chat-server";
import { citeCheckDeps, verifyClientFromEnv } from "@/lib/checks-deps";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { ChecksEnv } from "@/lib/env";
import { currentMember } from "@/lib/member";

/**
 * Seconds a turn may run (brain phase 2): 300, the ceiling on every Vercel plan, set here so it is explicit. A
 * Thorough turn that waits long on a rate-limited source (SPECTOR_TREATMENT_WAIT_CAP_SECONDS) can still reach
 * it; raising it needs a plan that allows more (docs/OPEN-ITEMS.md).
 */
export const maxDuration = 300;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * One turn of a chat: `{ text, mode, slash?, document?: { name, text }, keepDocument? }` (or a form upload with a `file`),
 * answered with `application/x-ndjson`, one `ChatEvent` per line. 404 while chat is off; 401 signed out;
 * an unknown chat and another member's (or a walled matter's) answer the same 404. Runs on `chatModel`: the
 * recorded replies locally, live answers on the hosted database when configured. Each question is refused before
 * any model call when a live chat's ledger isn't ready (503) or the member's daily limit is reached (429)
 * (`turnRefusal`). A `/remember` is answered without the model.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/chats/[id]/messages">) {
  await connection();
  const model = chatModel(process.env);
  if (!model) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const { id } = await ctx.params;
  if (!isUuid(id)) return error(404, CHAT_NOT_FOUND_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);

  // The member and the chat first: a file is never read for a chat they can't use.
  const readable = await turnContext(db, member, id);
  if (!readable) return error(404, CHAT_NOT_FOUND_COPY);

  const parsed = await parseTurnRequest(request, (file, name) =>
    verifyClientFromEnv(process.env).documentText(file, name),
  );
  if (!parsed.ok) return error(parsed.status, parsed.message);
  const { turn } = parsed;

  // Before any model call: a live chat's ledger, then the member's daily question count. A `/remember` never
  // reaches the model, so it is neither refused nor counted, and needs no document.
  const remember = rememberText(turn) !== null;
  if (!remember) {
    const refused = await turnRefusal(process.env, member);
    if (refused) return error(refused.status, refused.message);
  }

  let check: CiteCheckDeps;
  try {
    const settings = ChecksEnv.parse(process.env);
    const limits = {
      maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
      treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
      treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
    };
    validateCiteCheckDeps(limits);
    check = await citeCheckDeps({
      runId: `chat-${id}`,
      mode: turn.mode,
      spectorModel: profileForMode(turn.mode),
      ...limits,
      today: new Date().toISOString().slice(0, 10),
    });
  } catch (err) {
    return error(503, publicErrorMessage(err));
  }

  // The turn's document, stored with the chat once and sent by its file; after a reload, the chat's kept one.
  const { documents, documentGone } = remember
    ? { documents: [], documentGone: false }
    : await turnDocuments(db, member, id, turn, chatFileStore(process.env), request.signal);
  const context = withDocuments(readable, documents);

  // A long chat's summarizing is scheduled now, inside the request, and runs once the turn has ended:
  // never delaying the answer.
  const onDone = scheduleSummary(after, db, member, id, model);
  const events = runTurn({
    db,
    member,
    conversationId: id,
    turn,
    ctx: context,
    documentGone,
    model,
    check,
    signal: request.signal,
    onDone,
  });
  return ndjsonResponse(events, request.signal, () => onDone(false));
}
