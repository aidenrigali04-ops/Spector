import { after, connection } from "next/server";
import { profileForMode, publicErrorMessage, validateCiteCheckDeps, type CiteCheckDeps } from "@spector/brain";
import { isUuid } from "@spector/db";
import {
  CHAT_NOT_FOUND_COPY,
  chatModel,
  ndjsonResponse,
  parseTurnRequest,
  runTurn,
  scheduleSummary,
  SIGN_IN_TO_ASK_COPY,
  turnContext,
  withDocument,
} from "@/lib/chat-server";
import { citeCheckDeps, verifyClientFromEnv } from "@/lib/checks-deps";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { ChecksEnv } from "@/lib/env";
import { localDbFromEnv } from "@/lib/local-db";
import { currentMember } from "@/lib/member";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * One turn of a chat: `{ text, mode, slash?, document?: { name, text } }` (or a form upload with a `file`),
 * answered with `application/x-ndjson`, one `ChatEvent` per line. 404 while chat is off; 401 signed out;
 * an unknown chat and another member's (or a walled matter's) answer the same 404. Runs on the recorded
 * replies only (`chatModel`). A `/remember` is answered without the model.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/chats/[id]/messages">) {
  await connection();
  const model = chatModel(process.env);
  if (!model) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const { id } = await ctx.params;
  if (!isUuid(id)) return error(404, CHAT_NOT_FOUND_COPY);
  const db = await localDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);

  // The member and the chat first: a file is never read for a chat they can't use.
  const readable = await turnContext(db, member, id);
  if (!readable) return error(404, CHAT_NOT_FOUND_COPY);

  const parsed = await parseTurnRequest(request, (file, name) => verifyClientFromEnv(process.env).documentText(file, name));
  if (!parsed.ok) return error(parsed.status, parsed.message);
  const { turn } = parsed;
  const context = withDocument(readable, turn);

  let check: CiteCheckDeps;
  try {
    const settings = ChecksEnv.parse(process.env);
    const limits = { maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN, treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS };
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

  // A long chat's summarizing is scheduled now, inside the request, and runs once the turn has ended:
  // never delaying the answer.
  const onDone = scheduleSummary(after, db, member, id, model);
  const events = runTurn({ db, member, conversationId: id, turn, ctx: context, model, check, signal: request.signal, onDone });
  return ndjsonResponse(events, request.signal, () => onDone(false));
}
