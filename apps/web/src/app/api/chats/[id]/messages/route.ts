import { after, connection } from "next/server";
import { changeNote, proposedChanges } from "@/server/chat/change-proposals";
import { turnByClientChoice, type TurnByChoice } from "@/server/chat/client-choice";
import { takeOutFilesAfterADecline } from "@/server/chat/after-a-decline";
import { firmLinesForChat } from "@/server/chat/firm-context";
import {
  profileForMode,
  publicErrorMessage,
  validateCiteCheckDeps,
  type CiteCheckDeps,
} from "@spector/brain";
import { isUuid } from "@spector/db";
import {
  CHAT_NOT_FOUND_COPY,
  CHAT_UNAVAILABLE_COPY,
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
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { withoutClientsWhoDeclinedAi } from "@/server/ai/consent";
import { namedInTurn } from "@/server/composer/turn";

/**
 * Seconds a turn may run (brain phase 2): 300, the ceiling on every Vercel plan, set here so it is explicit. A
 * turn's checks never wait on a rate-limited treatment check and end at CHECK_BUDGET_MS (240 s) with what they
 * finished, so a turn ends before this limit (docs/OPEN-ITEMS.md).
 */
export const maxDuration = 300;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * One turn of a chat: `{ text, mode, slash?, document?: { name, text }, keepDocument?, recall? }` (or a form upload with a
 * `file`); `recall` is up to three chats picked with @, by id (anything else is a 400); `chips` are the names in the
 * text and `reads` the firm's documents to read with it, both checked as the member (`namedInTurn`: 404 for a document
 * they can't open); `writes` asks for a text to be written, from the documents sent with it where there are any.
 * Answered with `application/x-ndjson`, one `ChatEvent` per line. 404 while chat is off; 401 signed out;
 * an unknown chat and another member's (or a walled matter's) answer the same 404. Runs on `chatModel`: the
 * recorded replies locally, live answers on the hosted database when configured. Each question is refused before
 * any model call when a live chat's ledger isn't ready (503) or the member's daily limit is reached (429)
 * (`turnRefusal`), and when a client it is about declined AI use (403, `turnByClientChoice`). A `/remember` is answered
 * without the model.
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
  // A client's choice is followed for the files of all the firm's chats, however it was saved and whatever is answered here.
  takeOutFilesAfterADecline(member.firmId);

  const parsed = await parseTurnRequest(request, (file, name) =>
    verifyClientFromEnv(process.env).documentText(file, name),
  );
  if (!parsed.ok) return error(parsed.status, parsed.message);
  const remember = rememberText(parsed.turn) !== null;

  // The names in the question and the firm's documents it reads, as the member sees them now. Before anything is
  // counted: a document that can't be opened any more costs nothing.
  const names = await namedInTurn(db, member, remember ? { ...parsed.turn, reads: undefined } : parsed.turn);
  if (!names.ok) return error(names.status, names.message);
  const { turn } = names;

  // The client's own choice on AI use, on every question and before anything of it is sent, stored or counted.
  let choice: TurnByChoice = { ok: true, named: names.named, memories: readable.memories };
  if (!remember) {
    try {
      choice = await turnByClientChoice(db, member, { conversationId: id, turn, documents: names.documents, named: names.named, ctx: readable });
    } catch (err) {
      // Not knowing isn't a yes: nothing is sent.
      console.error("Reading a client's choice for a chat failed", errorSummary(err));
      return error(503, CHAT_UNAVAILABLE_COPY);
    }
    if (!choice.ok) return error(403, choice.message);
  }

  // The cite check's dependencies are built while the turn's gate is read: both read the live ledger, and
  // neither waits on the other. Nothing here calls a model.
  const checking = buildCheck(turn.mode, id).then(
    (check) => ({ ok: true as const, check }),
    (err: unknown) => ({ ok: false as const, message: publicErrorMessage(err) }),
  );

  // Before any model call: a live chat's ledger, then the member's daily question count. A `/remember` never
  // reaches the model, so it is neither refused nor counted, and needs no document.
  if (!remember) {
    const refused = await turnRefusal(process.env, member);
    if (refused) return error(refused.status, refused.message);
  }

  // The turn's document, stored with the chat once and sent by its file; after a reload, the chat's kept one.
  // Read (or cleared) while the check's dependencies finish.
  const [built, { documents, documentGone }] = await Promise.all([
    checking,
    remember
      ? { documents: [], documentGone: false }
      : turnDocuments(db, member, id, turn, chatFileStore(process.env), request.signal),
  ]);
  if (!built.ok) return error(503, built.message);
  const { check } = built;
  // What the firm's own records say about the clients and matters the question is about (chat actions, slice 1):
  // read as the member, never written to, and never reaching a `/remember`. What they are of is recorded with the
  // chat first, so a shared chat stays behind the walls of everything it read.
  const firm = remember
    ? []
    : await firmLinesForChat(db, member, id, { matterId: readable.matterId ?? null, chips: turn.chips ?? [], question: turn.text, timezone: readable.timezone });
  const context = withDocuments({ ...readable, memories: choice.memories }, [...documents, ...names.documents], { named: [...choice.named, ...firm], writes: turn.writes });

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
    // A change the member asks for (moving an event) is proposed on a card and made only when they confirm it.
    // None is looked for in the records of a client who declined AI use.
    changes: (logged) =>
      proposedChanges(
        turn.text,
        readable.timezone,
        logged,
        (found, of) => withoutClientsWhoDeclinedAi(db, member.firmId, found, of),
        new Date(),
        (turn.reads ?? []).map((r) => r.id),
      ),
    // The answer is told whether a card offers the change, or it says Spector can't make one, or hedges.
    changeNote: (offered) => changeNote(turn.text, offered),
    check,
    signal: request.signal,
    onDone,
  });
  return ndjsonResponse(events, request.signal, () => onDone(false));
}

/** The cite check's dependencies for a chat turn (`citeCheckDeps`), with the checks' limits from the environment. */
async function buildCheck(mode: Parameters<typeof profileForMode>[0], id: string): Promise<CiteCheckDeps> {
  const settings = ChecksEnv.parse(process.env);
  const limits = {
    maxCitations: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
    treatmentWaitCapSeconds: settings.SPECTOR_TREATMENT_WAIT_CAP_SECONDS,
    treatmentMaxCases: settings.SPECTOR_TREATMENT_MAX_CASES,
  };
  validateCiteCheckDeps(limits);
  return citeCheckDeps({
    runId: `chat-${id}`,
    mode,
    spectorModel: profileForMode(mode),
    ...limits,
    today: new Date().toISOString().slice(0, 10),
  });
}
