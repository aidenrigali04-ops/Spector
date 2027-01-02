import "server-only";
import { CHANGE_OFFERED_COPY } from "@/lib/change-copy";
import { createHash } from "node:crypto";
import {
  chatFileStoreFromEnv,
  RECALL_PICK_MAX,
  chatModelFromEnv,
  converse,
  publicErrorMessage,
  summarizeTurns,
  VerifyRejectedError,
  type ChatModel,
  type CiteCheckDeps,
  storeChatDocument,
  type ConversationContext as TurnContext,
  type ConversationModel,
  type DocumentFileStore,
  type StructuredModel,
  recordExcerpts,
} from "@spector/brain";
import { ChatFocus, RunMode, type ChangeProposal, type ChatEvent, type RecallSource, type RecordScope } from "@spector/core";
import {
  addMemory,
  addMessage,
  buildChatContext,
  chatDocument,
  chatFileTakenOut,
  clearChatDocument,
  deleteConversationWithFiles,
  findRecall,
  matterRecordScope,
  searchRecordPages,
  getConversation,
  MEMORY_TEXT_MAX,
  saveChatDocument,
  saveRecalledFrom,
  saveSummary,
  settleAnswer,
  TAKEN_OUT,
  markChangeOffered,
  saveSuggestions,
  summaryDue,
  type Actor,
  type ConversationContext,
  type ConversationScope,
  type SpectorDb,
} from "@spector/db";
import { z } from "zod";
import { REMEMBER_EMPTY_COPY, REMEMBER_FAILED_COPY, REMEMBER_TOO_LONG_COPY, REMEMBERED_COPY } from "./answer-settings-copy";
import { ChatEventSchema } from "./chat-stream-client";
import { chatLiveConfigured, TOO_LARGE_COPY, UPLOAD_LIMIT_BYTES, type DailyRunCounter } from "./checks-server";
import { ChatEnv } from "./env";
import { NamedReads, SentChips, sentWith, type SentWith } from "./smart/sent";
import { localDbOn } from "./local-db";
import { chatTurnCounter, liveChatRefusal } from "./shared-stores";
import { errorSummary } from "./error-summary";
import { flushWorkLog, workLogged } from "./work-log";
import { anyoneDeclinedAi, chatFilesFromBeforeADecline, chatsOfClientsWhoDeclinedAi, textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { recallByClientChoice } from "@/server/chat/client-choice";

/**
 * The chat routes' request handling, kept apart from the route files so it can be tested without a server:
 * whether chat is on, reading a turn, and running one turn (store the question, build the context behind
 * the wall, converse, store the answer and settle it once its checks are in).
 */

type Env = Record<string, string | undefined>;

export { TOO_LARGE_COPY };
export const SIGN_IN_TO_ASK_COPY = "Sign in to ask a question.";
/** An unknown chat, and one this member may not read: the same words and status for both. */
export const CHAT_NOT_FOUND_COPY = "This chat wasn't found.";
const BAD_REQUEST_COPY = "The request couldn't be read.";
const EMPTY_QUESTION_COPY = "Type a question to send.";
const EMPTY_FILE_COPY = "This file has no text to read.";
const VERIFY_DOWN_COPY = "Spector couldn't read the file right now. Please try again.";
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/**
 * The model chat runs on, or null (chat off):
 * - the local firm database (development): the recorded replies when fixture mode is on; never live, whatever
 *   SPECTOR_CHAT_LIVE says;
 * - the hosted firm database: live answers (paid) only when `chatLiveConfigured` holds (SPECTOR_CHAT_LIVE=true,
 *   fixture mode off, the hosted ledger asked for with a cap). Every call reserves in the spend ledger first.
 * Fixture mode never reaches a hosted or production chat: there it keeps chat off.
 */
export function chatModel(env: Env): ChatModel | null {
  if (localDbOn(env)) return chatModelFromEnv({ ...env, SPECTOR_CHAT_LIVE: undefined });
  if (!chatLiveConfigured(env)) return null;
  return chatModelFromEnv({ ...env, SPECTOR_FIXTURE_MODE: undefined });
}

/** Chat is on: the local firm database with the recorded replies, or the hosted one with live answers configured. */
export function chatOn(env: Env): boolean {
  return chatModel(env) !== null;
}

/**
 * Where this deployment stores chat documents, decided as `chatModel` decides: the in-memory store with the
 * recorded replies locally, the Files API when chat answers live; null when chat is off.
 */
export function chatFileStore(env: Env): DocumentFileStore | null {
  if (localDbOn(env)) return chatFileStoreFromEnv({ ...env, SPECTOR_CHAT_LIVE: undefined });
  if (!chatLiveConfigured(env)) return null;
  return chatFileStoreFromEnv({ ...env, SPECTOR_FIXTURE_MODE: undefined });
}

/** Chat answers live (paid) here: the hosted path of `chatModel`. */
export function chatLive(env: Env): boolean {
  return !localDbOn(env) && chatLiveConfigured(env);
}

export const CHAT_DAILY_LIMIT_COPY = "You've asked today's limit of questions. Try again tomorrow.";
export const CHAT_UNAVAILABLE_COPY = "Chat isn't available right now. Please try again later.";

export interface TurnGateDeps {
  /** Why a live turn may not start, or null (`liveChatRefusal`). */
  liveRefusal?: (env: Env) => Promise<string | null>;
  /** The member's daily question counter (`chatTurnCounter`). */
  counter?: (cap: number) => DailyRunCounter;
}

/**
 * Whether a member's question may go to the model, checked before any model call, so nothing is spent on a refused
 * turn: a live chat needs its hosted ledger with a cap (503 otherwise), and then the question is counted against the
 * member's daily limit (SPECTOR_CHAT_DAILY_TURNS, default 200) in the firm database: 429 at the limit, 503 when the
 * count can't be made. Null when it may go. A `/remember` never reaches the model and is not counted (the route
 * skips this for it).
 */
export async function turnRefusal(
  env: Env,
  member: Pick<Actor, "userId">,
  deps: TurnGateDeps = {},
): Promise<{ status: number; message: string } | null> {
  if (chatLive(env)) {
    const why = await (deps.liveRefusal ?? liveChatRefusal)(env).catch(() => "the live chat gate could not be read");
    if (why !== null) {
      // The reason names settings only, never a value.
      console.error("A live chat turn was refused:", why);
      return { status: 503, message: CHAT_UNAVAILABLE_COPY };
    }
  }
  const cap = ChatEnv.parse(env).SPECTOR_CHAT_DAILY_TURNS;
  const started = await Promise.resolve()
    .then(() => (deps.counter ? deps.counter(cap) : chatTurnCounter(member, cap, env)).tryStart())
    .catch(() => null);
  if (started === null) return { status: 503, message: CHAT_UNAVAILABLE_COPY };
  return started ? null : { status: 429, message: CHAT_DAILY_LIMIT_COPY };
}

// ---------------------------------------------------------------------------------------------
// Requests

const ScopeBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unfiled") }).strict(),
  z.object({ kind: z.literal("client"), clientId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("matter"), matterId: z.string().uuid(), clientId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("agreement"), agreementId: z.string().uuid() }).strict(),
]);

/**
 * `POST /api/chats`: `{ scope }` (unfiled, a client, a matter with its client, or an agreement), or the old `{}` and `{ matterId }`,
 * still taken. Read as the database's `ConversationScope`; an old matter-only request has no client to check.
 */
export const CreateChatBody = z
  .union([z.object({ scope: ScopeBody }).strict(), z.object({ matterId: z.string().uuid().optional() }).strict()])
  .transform((b): ConversationScope => {
    if ("scope" in b) return b.scope.kind === "matter" ? { ...b.scope } : b.scope;
    return b.matterId ? { kind: "matter", matterId: b.matterId, clientId: null } : { kind: "unfiled" };
  });

const DocumentBody = z.object({ name: z.string().trim().min(1).max(200), text: z.string().min(1) }).strict();

const TurnBody = z
  .object({
    text: z.string().trim().min(1, EMPTY_QUESTION_COPY),
    mode: RunMode,
    slash: z.enum(["cite-check", "remember"]).nullable().optional(),
    document: DocumentBody.optional(),
    /** No document sent, but the chat's stored one is still attached (its chip, after a reload). */
    keepDocument: z.boolean().optional(),
    /** The same question asked again after a failure: kept once (see `runTurn`). */
    retry: z.boolean().optional(),
    /** Chats picked with @ (chat recall): their ids, used as given. */
    recall: z.array(z.string().uuid()).max(RECALL_PICK_MAX).optional(),
    /** What the member chose the turn to be (the composer's Research or Strategy). */
    focus: ChatFocus.optional(),
    /** The names in the text, by place, so the sent message draws them again. Checked as the member (`namedInTurn`). */
    chips: SentChips.optional(),
    /** The firm's documents to read with it, by id: ones it names, or kept from the question before. */
    reads: NamedReads.optional(),
    /** It asks for a text to be written (a message, a letter, notes written up). */
    writes: z.literal(true).optional(),
  })
  .strict();

/** A turn as it was sent, with its names, the firm's documents it reads and whether it's a text to write (`SentWith`). */
export interface Turn extends SentWith {
  text: string;
  mode: RunMode;
  slash: "cite-check" | "remember" | null;
  document: { name: string; text: string } | null;
  /** The chat's stored document stays attached (no document sent: its chip after a reload). */
  keepDocument: boolean;
  retry: boolean;
  /** Chats picked with @ (chat recall), at most RECALL_PICK_MAX; absent when none. */
  recall?: string[];
  /** Research or Strategy, as the member chose it; absent for a plain question. */
  focus?: ChatFocus;
}

export type ParsedTurn = { ok: true; turn: Turn } | { ok: false; status: number; message: string };

const fail = (status: number, message: string): ParsedTurn => ({ ok: false, status, message });
const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

function turnFrom(body: unknown): ParsedTurn {
  const parsed = TurnBody.safeParse(body);
  if (!parsed.success) {
    return fail(400, parsed.error.issues.some((i) => i.message === EMPTY_QUESTION_COPY) ? EMPTY_QUESTION_COPY : BAD_REQUEST_COPY);
  }
  const { text, mode, slash, document, keepDocument, retry, recall, focus } = parsed.data;
  // Up to 4 MB, as checks: the question and the document together.
  if (bytes(text) + (document ? bytes(document.text) : 0) > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
  return {
    ok: true,
    turn: {
      text,
      mode,
      slash: slash ?? null,
      document: document ?? null,
      keepDocument: !document && keepDocument === true,
      retry: retry === true,
      ...(recall && recall.length > 0 ? { recall: [...new Set(recall)] } : {}),
      ...(focus ? { focus } : {}),
      ...sentWith(parsed.data),
    },
  };
}

/** A form field holding JSON; null when it doesn't (which the turn's schema then refuses). */
function jsonOrNull(value: FormDataEntryValue | null): unknown {
  try {
    return typeof value === "string" ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

/**
 * Reads a turn: JSON `{ text, mode, slash?, document?: { name, text }, … }`, or a form upload with the same
 * fields (the ones that aren't plain text as JSON) and a `file` (its text comes from `extractText`, the verify service). Up to 4 MB, as checks.
 */
export async function parseTurnRequest(
  req: Request,
  extractText: (file: Blob, name: string) => Promise<{ text: string }>,
): Promise<ParsedTurn> {
  const length = Number(req.headers.get("content-length"));
  if (Number.isFinite(length) && length > UPLOAD_LIMIT_BYTES + MULTIPART_OVERHEAD_BYTES) return fail(413, TOO_LARGE_COPY);
  const type = (req.headers.get("content-type") ?? "").toLowerCase();

  if (type.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, BAD_REQUEST_COPY);
    }
    const file = form.get("file");
    const fields = {
      text: form.get("text"),
      mode: form.get("mode"),
      ...(form.get("slash") ? { slash: form.get("slash") } : {}),
      ...(form.get("retry") === "true" ? { retry: true } : {}),
      ...(form.getAll("recall").length > 0 ? { recall: form.getAll("recall") } : {}),
      ...(form.get("focus") ? { focus: jsonOrNull(form.get("focus")) } : {}),
      ...(form.get("chips") ? { chips: jsonOrNull(form.get("chips")) } : {}),
      ...(form.get("reads") ? { reads: jsonOrNull(form.get("reads")) } : {}),
      ...(form.get("writes") === "true" ? { writes: true } : {}),
    };
    if (!(file instanceof Blob)) return turnFrom(fields);
    if (file.size > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
    const name = (file instanceof File ? file.name : "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200) || "Uploaded document";
    let text: string;
    try {
      ({ text } = await extractText(file, name));
    } catch (err) {
      if (err instanceof VerifyRejectedError) return fail(err.status, err.message);
      return fail(503, VERIFY_DOWN_COPY);
    }
    if (!text.trim()) return fail(400, EMPTY_FILE_COPY);
    return turnFrom({ ...fields, document: { name, text } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, BAD_REQUEST_COPY);
  }
  return turnFrom(body);
}

// ---------------------------------------------------------------------------------------------
// The stream

/** One NDJSON line: the event with its own fields only (anything else on the object is dropped). */
export function chatLine(event: ChatEvent): string {
  return `${JSON.stringify(publicChatEvent(event))}\n`;
}

/** The event with only the fields the browser may see (the same shape is stored with an answer). */
export function publicChatEvent<E extends ChatEvent>(event: E): E | Extract<ChatEvent, { type: "error" }> {
  const parsed = ChatEventSchema.safeParse(event);
  return parsed.success ? (parsed.data as E) : { type: "error", message: publicErrorMessage(null) };
}

export const NDJSON_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  "x-accel-buffering": "no",
};

/**
 * A turn's events as an NDJSON response body; when the reader goes away the turn is stopped. `onClose` is
 * called when the body ends, fails or is cancelled (a turn stopped before it started never runs its own
 * `finally`).
 */
export function ndjsonResponse(events: AsyncGenerator<ChatEvent>, signal?: AbortSignal, onClose?: () => void): Response {
  const encoder = new TextEncoder();
  const stop = () => {
    void events.return(undefined);
    onClose?.();
  };
  // A request aborted before the listener is added never fires `abort`: stop at once.
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) {
          controller.close();
          onClose?.();
        } else controller.enqueue(encoder.encode(chatLine(next.value)));
      } catch {
        controller.close();
        onClose?.();
      }
    },
    async cancel() {
      await events.return(undefined);
      onClose?.();
    },
  });
  return new Response(body, { headers: NDJSON_HEADERS });
}

/**
 * The context a chat's next turn may read, or null when the member can't read the chat (the route answers
 * 404). Called before the request body is read, so a file is never sent to be read for a chat the member
 * can't use; the turn's document is added with `withDocuments`.
 */
export function turnContext(db: SpectorDb, m: Actor, conversationId: string): Promise<ConversationContext | null> {
  return buildChatContext(db, m, conversationId, []);
}

/** The context with the turn's documents (`turnDocuments`, `namedInTurn`), what its names are, and that a text is wanted. */
export function withDocuments(ctx: ConversationContext, documents: TurnContext["documents"], { named = [], writes = false }: Pick<TurnContext, "named" | "writes"> = {}): TurnContext {
  return { ...ctx, documents, ...(named.length > 0 ? { named } : {}), ...(writes ? { writes } : {}) };
}

/** What a turn reads of the chat's document, and whether a kept one turned out to be gone (it is asked for again). */
export interface TurnDocuments {
  documents: TurnContext["documents"];
  documentGone: boolean;
}

/** Removes stored files; one that can't be removed is logged without detail (never its reference). */
async function removeFiles(store: DocumentFileStore, refs: string[]): Promise<void> {
  for (const ref of refs) await store.remove(ref).catch((err: unknown) => console.error("Removing a stored chat document failed", errorSummary(err)));
}

/** Whether a stored file is still there. A check that fails (not a missing file) counts as there: the turn tries it. */
async function fileThere(store: DocumentFileStore, ref: string, signal?: AbortSignal): Promise<boolean> {
  try {
    return await store.exists(ref, signal);
  } catch (err) {
    console.error("Checking a stored chat document failed", errorSummary(err));
    return true;
  }
}

/**
 * Clears the chat's stored document (its chip removed) and removes its file. Nothing for a chat the member
 * can't read.
 */
export async function removeChatDocument(db: SpectorDb, member: Actor, conversationId: string, store: DocumentFileStore | null): Promise<void> {
  const refs = await clearChatDocument(db, member, conversationId);
  if (store) await removeFiles(store, refs);
}

/** Takes a kept file out and then marks it so, or neither: the mark is all that's left to find the file by. */
async function takeOut(db: SpectorDb, firmId: string, store: DocumentFileStore, ref: string): Promise<boolean> {
  try {
    await store.remove(ref);
  } catch (err) {
    // One that is already gone needs no removing.
    if (await fileThere(store, ref)) {
      console.error("Removing a stored chat document failed", errorSummary(err));
      return false;
    }
  }
  await chatFileTakenOut(db, firmId, ref);
  return true;
}

/**
 * Takes out the files kept with the firm's chats from before a client said no to AI use, whoever's chats they are
 * (`chatFilesFromBeforeADecline`). Each chat still names its document, and asks for it again when it's next read. A file
 * is marked as taken out only once it is, so one that can't be removed now is tried again the next time this runs.
 */
export async function removeFilesFromBeforeADecline(db: SpectorDb, firmId: string, store: DocumentFileStore | null): Promise<void> {
  if (!store) return;
  try {
    for (const ref of await chatFilesFromBeforeADecline(db, firmId)) await takeOut(db, firmId, store, ref);
  } catch (err) {
    console.error("Taking out the files kept from before a client's choice failed", errorSummary(err));
  }
}

/**
 * The turn's documents (brain phase 2, Files API; the text itself is still never stored here, Choice 5). A chat
 * holds one stored document, attached only when the turn carries it or keeps it:
 * - sent with the turn: stored with the chat once (by its hash), then it goes by its file with its text here.
 *   A new document replaces the chat's old one (its file removed). A stored file found gone is dropped and the
 *   text stored again. A store or save that fails sends it inline (an upload left unsaved is removed);
 * - kept (its chip after a reload): the stored document goes by its file, its text not here, so the model reads
 *   it but no quote is kept against it (the answer says so). One found gone is dropped and `documentGone` set:
 *   it is asked for again. One bad file never breaks the chat's later turns;
 * - neither (the chip removed): nothing is attached, and the stored document is cleared with its file (a
 *   retry, which may come from before a reload, clears nothing).
 * The file reference stays on the server: it is never in an event, a stored message or a response.
 */
export async function turnDocuments(
  db: SpectorDb,
  member: Actor,
  conversationId: string,
  turn: Turn,
  store: DocumentFileStore | null,
  signal?: AbortSignal,
): Promise<TurnDocuments> {
  const none: TurnDocuments = { documents: [], documentGone: false };
  if (!turn.document) {
    if (!store) return none;
    if (!turn.keepDocument) {
      if (!turn.retry) {
        await removeChatDocument(db, member, conversationId, store).catch((err: unknown) =>
          console.error("Clearing a chat's document failed", errorSummary(err)),
        );
      }
      return none;
    }
    const stored = await chatDocument(db, member, conversationId);
    // Its text isn't kept, so it can't be read again for the name of a client who declined AI use after it was sent: it's
    // asked for again, and read then. Not knowing is the same.
    const declinedSince = stored && !stored.gone && (await anyoneDeclinedAi(db, member.firmId, stored.savedAt).catch(() => null));
    if (stored && declinedSince !== false) {
      // One that can't be taken out now keeps its row, to be tried again.
      if (declinedSince) {
        try {
          if (await takeOut(db, member.firmId, store, stored.fileRef)) await clearChatDocument(db, member, conversationId, TAKEN_OUT);
        } catch (err) {
          console.error("Clearing a chat's document failed", errorSummary(err));
        }
      }
      return { documents: [], documentGone: true };
    }
    if (stored && !stored.gone && (await fileThere(store, stored.fileRef, signal))) {
      return { documents: [{ name: stored.name, text: null, fileRef: stored.fileRef, chars: stored.chars }], documentGone: false };
    }
    if (stored) await clearChatDocument(db, member, conversationId, stored.fileRef);
    return { documents: [], documentGone: true };
  }

  const { name, text } = turn.document;
  const inline: TurnDocuments = { documents: [{ name, text }], documentGone: false };
  if (!store) return inline;
  const hash = sha256(text);
  try {
    const stored = await chatDocument(db, member, conversationId);
    if (stored?.sha256 === hash) {
      // Kept from before a client declined, it's on its way out. This turn's text was read for their name, so it's stored anew.
      const declinedSince = !stored.gone && (await anyoneDeclinedAi(db, member.firmId, stored.savedAt));
      if (declinedSince) await takeOut(db, member.firmId, store, stored.fileRef);
      else {
        if (!stored.gone && (await fileThere(store, stored.fileRef, signal))) return { documents: [{ name, text, fileRef: stored.fileRef }], documentGone: false };
        // Gone: its row is dropped and the text stored again below.
        await clearChatDocument(db, member, conversationId, stored.fileRef);
      }
    }
    const ref = await storeChatDocument(store, text, signal);
    let saved: Awaited<ReturnType<typeof saveChatDocument>>;
    try {
      saved = await saveChatDocument(db, member, { conversationId, name, sha256: hash, chars: text.length, fileRef: ref });
    } catch (err) {
      await removeFiles(store, [ref]);
      throw err;
    }
    // The chat can't be read now (deleted mid-turn): the upload is removed and the document goes inline.
    if (!saved) {
      await removeFiles(store, [ref]);
      return inline;
    }
    // Another turn stored the same document first: its file is kept, this one removed. A replaced document's
    // file is removed.
    await removeFiles(store, [...(saved.fileRef === ref ? [] : [ref]), ...saved.replaced]);
    return { documents: [{ name, text, fileRef: saved.fileRef }], documentGone: false };
  } catch (err) {
    console.error("Storing a chat document failed; it is sent inline", errorSummary(err));
    return inline;
  }
}

/**
 * Deletes one of the member's chats and then its stored document's file (the read and the delete are one locked
 * transaction, so a turn can't store one in between). A file that can't be removed is logged without detail and
 * the chat stays deleted. "not_found" for a chat the member can't delete.
 */
export async function deleteChat(db: SpectorDb, member: Actor, conversationId: string, store: DocumentFileStore | null): Promise<"ok" | "not_found"> {
  const { status, fileRefs } = await deleteConversationWithFiles(db, member, conversationId);
  if (store) await removeFiles(store, fileRefs);
  return status;
}

/** A retry whose question is already the chat's last question is not stored again. */
async function alreadyAsked(db: SpectorDb, m: Actor, conversationId: string, text: string): Promise<boolean> {
  const chat = await getConversation(db, m, conversationId);
  const lastQuestion = chat?.messages.filter((x) => x.role === "user").at(-1);
  return lastQuestion?.role === "user" && lastQuestion.content.text === text;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The answer's check results, stored with it so a reload shows the same statuses. */
type CheckResult = Extract<ChatEvent, { type: "source" | "mention" | "text_unchecked" }>;

/** The text after `/remember`, when the turn is one: sent with `slash: "remember"`, or typed as `/remember …`. */
export function rememberText(turn: Pick<Turn, "text" | "slash">): string | null {
  const typed = /^\/remember(?=\s|$)/i.exec(turn.text.trimStart());
  if (turn.slash !== "remember" && !typed) return null;
  return (typed ? turn.text.trimStart().slice(typed[0].length) : turn.text).trim();
}

/**
 * `/remember <text>`: stores the command, saves the item (to the chat's matter in a matter chat, else to all
 * the member's chats; Choice 9) and replies with the fixed copy. Never sent to the model; the command and
 * its reply are marked `slash: "remember"` so they never become history turns. A save that fails still
 * stores and streams a reply (REMEMBER_FAILED_COPY), so the command is never left unanswered.
 */
async function* rememberTurn(db: SpectorDb, member: Actor, conversationId: string, turn: Turn, text: string, matterId: string | null): AsyncGenerator<ChatEvent> {
  await addMessage(db, member, conversationId, "user", { text: turn.text, slash: "remember", mode: turn.mode, document: null, ...sentWith({ chips: turn.chips }) });
  let reply = REMEMBERED_COPY;
  if (text === "") reply = REMEMBER_EMPTY_COPY;
  else if (text.length > MEMORY_TEXT_MAX) reply = REMEMBER_TOO_LONG_COPY;
  else {
    const saved = await addMemory(db, member, { text, matterId }).catch((err: unknown) => errorSummary(err));
    if (saved !== "ok") {
      // The outcome, or the error's name and code: never the item's text.
      console.error("Remembering an item failed", saved);
      reply = REMEMBER_FAILED_COPY;
    }
  }
  const { id } = await addMessage(db, member, conversationId, "assistant", { kind: "clarify", question: reply, slash: "remember" });
  yield { type: "clarify", question: reply };
  yield { type: "final", messageId: id };
}

/**
 * Folds a long chat's older turns into its summary, once they pass SUMMARIZE_AFTER_CHARS (all but the last
 * six). Runs after the turn; any failure leaves the chat as it was and is logged without its detail.
 */
export async function summarizeIfDue(db: SpectorDb, member: Actor, conversationId: string, model: StructuredModel): Promise<void> {
  try {
    const due = await summaryDue(db, member, conversationId);
    if (!due) return;
    // It runs after the answer, on older messages: the client's choice on AI use is read again for them.
    if ((await chatsOfClientsWhoDeclinedAi(db, member.firmId, [conversationId])).size) return;
    if ((await textsNamingWhoDeclinedAi(db, member.firmId, due.turns.flatMap((t) => (t.role === "user" ? [t.text] : [])), "asClient")).size) return;
    const logged = workLogged(model, db, { firmId: member.firmId, memberId: member.userId, conversationId });
    let summary: Awaited<ReturnType<typeof summarizeTurns>>;
    try {
      summary = await summarizeTurns(due.turns, logged, { previous: due.previous });
    } finally {
      await flushWorkLog(logged);
    }
    await saveSummary(db, member, conversationId, due, summary);
  } catch (err) {
    console.error("Summarizing a chat failed", err instanceof Error ? err.name : "unknown");
  }
}

/**
 * Schedules a chat's summarizing with `schedule` (the route passes next/server's `after`), called right
 * away, inside the request. The task waits until the returned callback is called with whether the turn
 * finished (call it on success, error and abort alike; the first call wins), then runs `summarizeIfDue` for
 * a finished turn. A failure to schedule is logged and the turn goes on.
 */
export function scheduleSummary(
  schedule: (task: () => Promise<void>) => void,
  db: SpectorDb,
  member: Actor,
  conversationId: string,
  model: StructuredModel,
): (finished: boolean) => void {
  let settle: (finished: boolean) => void = () => undefined;
  const done = new Promise<boolean>((resolve) => (settle = resolve));
  try {
    schedule(async () => {
      if (await done) await summarizeIfDue(db, member, conversationId, model);
    });
  } catch (err) {
    console.error("Scheduling a chat summary failed", err instanceof Error ? err.message : "unknown");
  }
  return settle;
}

/**
 * A matter chat's turn with the matter's record pages that match the question (track D, slice 2), found as the
 * member so the matter wall decides. A failed search costs the answer its records, never the turn. `scope` says
 * which pages the answer could quote, of how many, and whether a full review covers them all (phase D, slice 5);
 * null outside a matter, or on a matter with no readable pages (or when it couldn't be counted).
 */
async function withRecords(
  db: SpectorDb,
  member: Actor,
  ctx: TurnContext,
  question: string,
): Promise<{ ctx: TurnContext; scope: RecordScope | null }> {
  if (!ctx.matterId) return { ctx, scope: null };
  const matterId = ctx.matterId;
  let out = ctx;
  try {
    const hits = await searchRecordPages(db, member, matterId, question);
    if (hits.length > 0) out = { ...ctx, records: recordExcerpts(hits.map((h) => ({ ...h, matterId })), question) };
  } catch (err) {
    console.error("A matter chat couldn't search the matter's records", errorSummary(err));
  }
  try {
    const counted = await matterRecordScope(db, member, matterId);
    if (!counted || counted.pages === 0) return { ctx: out, scope: null };
    return { ctx: out, scope: { quoted: out.records?.length ?? 0, pages: counted.pages, review: counted.review } };
  } catch (err) {
    console.error("A matter chat couldn't count the matter's record pages", errorSummary(err));
    return { ctx: out, scope: null };
  }
}

/** A question gets a reply within this, under the messages route's `maxDuration` of 300 seconds. */
export const ANSWER_WITHIN_MS = 270_000;
/** The reply when it doesn't. */
export const TOOK_TOO_LONG_COPY = "This took longer than Spector can spend on one answer, so it stopped. Ask a narrower question, or ask it again as a quick answer.";
const LATE = Symbol("late");

/** How long an answer waits for the card search before it is told nothing either way about a card. */
export const CHANGE_NOTE_WAIT_MS = 6_000;

/** The promise's value, or `null` once `ms` have passed. */
function settledWithin<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void p.then(
      (v) => (clearTimeout(timer), resolve(v)),
      () => (clearTimeout(timer), resolve(null)),
    );
  });
}

/**
 * One turn, as the events the browser receives. Stores the question, then runs `converse` on `ctx`
 * (built before the question was stored, so it isn't in its own history). The answer is stored when it
 * arrives and settled with its check results on `final`; a clarifying question and an error are stored as
 * replies. `suggestions` may follow `final`: passed on and stored with the answer. In a matter chat `facts` may follow `final`; its proposals are passed on and stored nowhere. Event message ids are the stored answer's. Nothing is yielded after the reader leaves.
 * A `/remember` is handled here and never reaches the model. When the turn ends (finished, failed or
 * stopped) `onDone` is called with whether it finished (see `scheduleSummary`; a finished turn calls it at `final`,
 * so the next prompts and facts never hold it); without `onDone`, a finished
 * turn's summarizing runs unawaited. Either way it never delays or breaks the answer.
 */
export async function* runTurn(opts: {
  db: SpectorDb;
  member: Actor;
  conversationId: string;
  turn: Turn;
  ctx: TurnContext;
  /** A kept stored document turned out to be gone (`turnDocuments`): the turn asks for it again. */
  documentGone?: boolean;
  model: ConversationModel;
  /**
   * The changes the member asked for, to confirm under the answer (`proposedChanges`); given the turn's work-logged
   * model. It runs alongside the answer, changes nothing, and never fails the turn.
   */
  changes?: (model: ConversationModel) => Promise<ChangeProposal[]>;
  /**
   * What the answer is told about those changes (`changeNote`), given whether a card was found, or `null` when
   * the search took too long to wait for. Null when the question asks for no change.
   */
  changeNote?: (offered: boolean | null, cards?: readonly ChangeProposal[]) => { name: string; is: string } | null;
  check: CiteCheckDeps;
  signal?: AbortSignal;
  /** Called once when the turn ends, with whether it finished (`scheduleSummary`'s callback). */
  onDone?: (finished: boolean) => void;
  /** How long a question may go without a stored reply (`ANSWER_WITHIN_MS`); tests shorten it. */
  answerWithinMs?: number;
}): AsyncGenerator<ChatEvent> {
  const { db, member, conversationId, turn, ctx } = opts;
  // Every model call of the turn (the answer and its checks) goes in the AI work log; the chat's matter is the database's to set.
  const ids = { firmId: member.firmId, memberId: member.userId, conversationId, matterId: ctx.matterId };
  const model = workLogged(opts.model, db, ids);
  const check = { ...opts.check, model: workLogged(opts.check.model, db, ids) };
  const remember = rememberText(turn);
  if (remember !== null) {
    try {
      yield* rememberTurn(db, member, conversationId, turn, remember, ctx.matterId ?? null);
    } catch (err) {
      if (!opts.signal?.aborted) yield { type: "error", message: publicErrorMessage(err) };
    } finally {
      opts.onDone?.(false);
    }
    return;
  }
  const changing = opts.changes ? opts.changes(model).catch((): ChangeProposal[] => []) : null;
  let finished = false;
  let answerId: string | null = null;
  let replyId: string | null = null;
  const checked: CheckResult[] = [];
  // Earlier work the answer uses (chat recall): stored with it, so a reload names it.
  let recalled: RecallSource | null = null;
  // The question is stored while the answer starts (the router, an early general answer): it is in before any
  // event is passed on or anything else is stored, so the thread keeps its order, and a question that can't be
  // stored ends the turn in an error (its model calls stopped) as before.
  const asked = (async () => {
    if (!(turn.retry && (await alreadyAsked(db, member, conversationId, turn.text)))) await addMessage(db, member, conversationId, "user", {
      text: turn.text,
      slash: turn.slash,
      mode: turn.mode,
      document: turn.document ? { name: turn.document.name, sha256: sha256(turn.document.text) } : null,
      // Research or Strategy: kept so trying again after a reload runs the question the same way (2026-12-31: a
      // retried Research question was answered with no case search).
      ...(turn.focus ? { focus: turn.focus } : {}),
      // The names and the documents it read, by id: never a document's text.
      ...sentWith(turn),
    });
  })();
  // Read below; never an unhandled rejection meanwhile.
  asked.catch(() => undefined);
  // The request is ended by the platform at the route's `maxDuration` with nothing stored and nothing said: before
  // that, a question still without a reply gets one, and its model calls stop.
  const startedAt = Date.now();
  const answerWithinMs = opts.answerWithinMs ?? ANSWER_WITHIN_MS;
  const tooLate = new AbortController();
  const turnSignal = opts.signal ? AbortSignal.any([opts.signal, tooLate.signal]) : tooLate.signal;
  let closeSteps: (() => void) | null = null;
  /**
   * The answer is stored and on the screen, and what failed came after it (its checks). It stays, with the results
   * that did arrive and the note that its citations weren't all checked: never replaced by an error.
   */
  async function* keepAnswer(id: string): AsyncGenerator<ChatEvent> {
    const unchecked: CheckResult = { type: "text_unchecked" };
    checked.push(unchecked);
    await settleAnswer(db, member, id, checked).catch((e: unknown) => console.error("Settling an answer after a failed turn failed", errorSummary(e)));
    finished = true;
    yield unchecked;
    yield { type: "final", messageId: id };
  }
  try {
    const scoped = await withRecords(db, member, ctx, turn.text);
    // A change asked for: the answer waits a short while for the card search, so it can say a card is there, or
    // that nothing was found, in place of hedging. Past the wait it is told neither, and the card still comes.
    const hedged = opts.changeNote?.(null) ?? null;
    const found = hedged && changing ? await settledWithin(changing, CHANGE_NOTE_WAIT_MS) : null;
    const note = hedged && changing ? (opts.changeNote?.(found ? found.length > 0 : null, found ?? []) ?? hedged) : hedged;
    const withScope = note ? { ...scoped, ctx: { ...scoped.ctx, named: [...(scoped.ctx.named ?? []), note] } } : scoped;
    const recordScope = withScope.scope;
    const events = converse(
      {
        text: turn.text,
        slash: turn.slash,
        mode: turn.mode,
        ctx: withScope.ctx,
        messageId: "pending",
        ...(opts.documentGone ? { documentGone: true } : {}),
        ...(turn.recall && turn.recall.length > 0 ? { recallPick: turn.recall } : {}),
        ...(turn.focus ? { focus: turn.focus } : {}),
      },
      {
        model,
        check,
        // Earlier work is found as the member, so their walls and shares decide (`findRecall`).
        // One about a client who declined AI use is passed over.
        recall: (req) => recallByClientChoice(db, member, (without) => findRecall(db, member, conversationId, req, turn.text, without)),
        signal: turnSignal,
      },
    );
    let stored = false;
    const steps = events[Symbol.asyncIterator]();
    // Leaving early (an error, a late answer, a reply that can't be stored) ends the turn's own work too, as a
    // `for await` would: its model calls stop and its timers clear.
    closeSteps = () => void steps.return?.(undefined)?.catch(() => undefined);
    for (;;) {
      const next = steps.next();
      let step: IteratorResult<ChatEvent> | typeof LATE;
      if (replyId === null) {
        // Nothing is stored for this question yet: it gets a reply before the platform's limit ends the request.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<typeof LATE>((resolve) => {
          timer = setTimeout(() => resolve(LATE), Math.max(0, answerWithinMs - (Date.now() - startedAt)));
        });
        step = await Promise.race([next, late]);
        clearTimeout(timer);
      } else step = await next;
      if (step === LATE) {
        next.catch(() => undefined);
        tooLate.abort();
        if (!stored) await asked;
        await addMessage(db, member, conversationId, "assistant", { kind: "error", message: TOOK_TOO_LONG_COPY }).catch(() => undefined);
        yield { type: "error", message: TOOK_TOO_LONG_COPY };
        return;
      }
      if (step.done) break;
      const e = step.value;
      if (!stored) {
        await asked;
        stored = true;
      }
      switch (e.type) {
        case "recalled":
          recalled = e.source;
          yield publicChatEvent(e);
          break;
        case "answer": {
          ({ id: answerId } = await addMessage(db, member, conversationId, "assistant", {
            kind: "answer",
            answer: e.answer,
            sources: [],
            final: false,
            ...(recalled ? { recalled } : {}),
            ...(recordScope ? { recordScope } : {}),
          }));
          replyId = answerId;
          if (recalled) await saveRecalledFrom(db, member, answerId, [recalled.conversationId]);
          yield { ...e, messageId: answerId };
          if (recordScope) yield { type: "record_scope", scope: recordScope };
          break;
        }
        case "source":
        case "mention":
        case "text_unchecked":
          checked.push(publicChatEvent(e) as CheckResult);
          yield e;
          break;
        case "clarify": {
          // A question back ("Which document?") over a card that already offers the change asked for reads as if
          // nothing was found (seen live, 2026-12-28): when there is a card, the reply points to it instead.
          const offered = changing ? (await changing).length > 0 : false;
          const question = offered ? CHANGE_OFFERED_COPY : e.question;
          ({ id: replyId } = await addMessage(db, member, conversationId, "assistant", { kind: "clarify", question, ...(offered ? { changeOffered: true as const } : {}) }));
          yield offered ? { ...e, question } : e;
          break;
        }
        case "error":
          if (answerId && !finished) {
            // Something after the answer failed (its checks): the answer stays, as below.
            console.error("A chat turn failed after its answer was stored", e.message);
            yield* keepAnswer(answerId);
            return;
          }
          await addMessage(db, member, conversationId, "assistant", { kind: "error", message: e.message }).catch(() => undefined);
          yield e;
          return;
        case "final":
          if (answerId) await settleAnswer(db, member, answerId, checked);
          finished = true;
          // The answer is complete: its summary is scheduled now, never held by the next prompts or the facts.
          opts.onDone?.(true);
          yield { type: "final", messageId: replyId ?? "none" };
          if (changing) {
            // What the member asked to change, as cards to confirm: shown, never stored, and nothing is changed here.
            const proposals = await changing;
            if (proposals.length > 0 && !opts.signal?.aborted) {
              // The reply is marked, so a reopened chat says a card was here in place of pointing at nothing.
              if (replyId) await markChangeOffered(db, member, replyId).catch((err: unknown) => console.error("Marking a reply's change card failed", err));
              yield publicChatEvent({ type: "changes", proposals });
            }
          }
          break;
        case "suggestions": {
          // Next prompts after the answer: passed on, and stored with it so a reload shows them.
          const shown = publicChatEvent(e);
          if (shown.type !== "suggestions") break;
          if (answerId) {
            await saveSuggestions(db, member, answerId, shown.suggestions).catch((err: unknown) =>
              console.error("Storing next prompts failed", errorSummary(err)),
            );
          }
          yield shown;
          break;
        }
        case "facts":
          // Proposals after the answer, in a matter chat: shown, never stored until a person adds one. The next
          // prompts may still follow (whichever is ready first comes first).
          yield publicChatEvent(e);
          break;
        default:
          yield e;
      }
    }
    if (!stored) await asked;
  } catch (err) {
    if (opts.signal?.aborted) return;
    // Never lost: this was the only place the cause could be read (production, 2026-12-27).
    console.error("A chat turn failed", answerId ? "after its answer was stored" : "before an answer", errorSummary(err));
    if (answerId && !finished) {
      yield* keepAnswer(answerId);
      return;
    }
    yield { type: "error", message: publicErrorMessage(err) };
  } finally {
    closeSteps?.();
    // The turn's work-log rows are written before it ends (bounded: the log never holds a turn up for long).
    await Promise.all([flushWorkLog(model), flushWorkLog(check.model)]);
    if (opts.onDone) opts.onDone(finished);
    else if (finished) void summarizeIfDue(db, member, conversationId, opts.model);
  }
}
