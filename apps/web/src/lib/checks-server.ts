import "server-only";
import { parseSpendCap, profileForMode, VerifyRejectedError, type BrainProfile } from "@spector/brain";
import { DEFAULT_RUN_MODE, isTerminalEvent, modeFromSpectorModel, RunEvent, RunMode, SpectorModelId } from "@spector/core";
import { flagOn, hostedDbAsked, hostedDbConfigured } from "./env";
import { TOO_LARGE_COPY, UPLOAD_LIMIT_BYTES } from "./run-ui";

/**
 * The cite-check routes' request handling, kept pure so it can be tested without a server: the feature
 * flag, parsing a start request, the daily run cap and the SSE framing of a run's event stream.
 */

type Env = Record<string, string | undefined>;

/**
 * Uploads and pasted text, at most (Vercel limits function bodies to 4.5 MB, so this stays below it), and
 * the 413 wording. Shared with the client, which refuses larger files before sending them.
 */
export { TOO_LARGE_COPY, UPLOAD_LIMIT_BYTES };

/** Room for the multipart envelope around a file at the limit. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export const DAILY_CAP_COPY = "Today's check limit has been reached. Try again tomorrow.";
/** A visitor's check where only members' checks can be kept (a deployment with the hosted database). */
export const SIGN_IN_TO_CHECK_COPY = "Sign in to run a check.";
export const NOT_FOUND_COPY = "Not found";
export const PASTED_TEXT_NAME = "Pasted text";
const UPLOADED_NAME = "Uploaded document";
const EMPTY_TEXT_COPY = "There's no text to check. Paste a brief or choose a file.";
const EMPTY_FILE_COPY = "This file has no text to check.";
const NO_FILE_COPY = "Choose a file to check.";
const BAD_JSON_COPY = "The request couldn't be read.";
const BAD_MODEL_COPY = "That Spector model isn't available.";
const BAD_MODE_COPY = "That mode isn't available.";
const UNSUPPORTED_BODY_COPY = "Send pasted text as JSON or a file as a form upload.";
const VERIFY_DOWN_COPY = "Spector couldn't read the file right now. Please try again.";

/** A production deployment: built for production and deployed as production (Vercel, or SPECTOR_ENV). */
export function isProductionDeployment(env: Env): boolean {
  return env.NODE_ENV === "production" && (env.VERCEL_ENV === "production" || env.SPECTOR_ENV === "production");
}

/** A local check store can exist: not in a production deployment, and not on Vercel (no durable local disk). */
export function checkStoreAllowed(env: Env): boolean {
  return !isProductionDeployment(env) && !env.VERCEL;
}

/**
 * What the sidebar may link to, for a page to pass to its client frame (icons can't cross from server to
 * client, so the frame picks the items with `navItems`). `history` is true when `checkStoreFromEnv` would
 * give a store, or members' checks are in the hosted database; it is worked out from env alone, so rendering a
 * page never opens the store's file.
 */
export function navFeatures(env: Env): { checksOn: boolean; history: boolean; foundation: boolean; chatOn: boolean } {
  // `local` is `localDbOn(env)` and `foundation` is lib/db's `firmDbOn(env)` (they import this file, so both are
  // spelled out here; tests pin them equal).
  const local = env.NODE_ENV !== "production" && checkStoreAllowed(env) && !hostedDbAsked(env);
  const foundation = local || hostedDbAsked(env);
  // `chatOn` is chat-server's `chatOn(env)`: the local firm database and the recorded replies, or live answers on
  // the hosted database (a test pins them equal). History: the local store, or members' checks in the hosted database.
  return {
    checksOn: checksEnabled(env),
    history: checkStoreAllowed(env) || hostedDbAsked(env),
    foundation,
    chatOn: (local && flagOn(env.SPECTOR_FIXTURE_MODE)) || chatLiveConfigured(env),
  };
}

/**
 * Live chat answers (paid) may run here, read from env alone: SPECTOR_CHAT_LIVE is exactly "true", fixture mode is
 * off, the hosted firm database is configured, and its spend ledger is the one asked for (SPECTOR_SPEND_STORE unset or
 * "database") with a cap (SPECTOR_SPEND_CAP_USD). Anything less keeps live chat off, in every environment. Each turn
 * also needs the ledger to exist with a stored cap (shared-stores' `liveChatRefusal`), and every model call still
 * reserves in it (the metered choke point).
 */
export function chatLiveConfigured(env: Env): boolean {
  if (env.SPECTOR_CHAT_LIVE !== "true" || flagOn(env.SPECTOR_FIXTURE_MODE)) return false;
  if (!hostedDbConfigured(env)) return false;
  const store = env.SPECTOR_SPEND_STORE?.trim() ?? "";
  if (store !== "" && store !== "database") return false;
  return parseSpendCap(env.SPECTOR_SPEND_CAP_USD) !== null;
}

/**
 * Checks run only when SPECTOR_CHECKS_ENABLED is "true" (any case, spaces ignored); otherwise the routes
 * answer 404 and the UI keeps the sample run.
 *
 * Production gate: a cap kept in one server instance's memory is no limit across instances, so in a production
 * deployment checks stay off until the durable run counter is configured (`durableRunCounterConfigured`: the
 * hosted database's). Each run start then also needs the hosted spend ledger with a cap (shared-stores'
 * `productionLiveRefusal`). Preview and development are unaffected.
 */
export function checksEnabled(env: Env, hasDurableCounter: boolean = durableRunCounterConfigured(env)): boolean {
  if (!flagOn(env.SPECTOR_CHECKS_ENABLED)) return false;
  if (isProductionDeployment(env) && !hasDurableCounter) return false;
  return true;
}

/**
 * Fixture mode (SPECTOR_FIXTURE_MODE=true): runs use the eval fixtures and the fixture model, never a paid
 * model or a live source. Refused in production: a production server asked to use fixtures throws.
 */
export function fixtureModeEnabled(env: Env): boolean {
  if (!flagOn(env.SPECTOR_FIXTURE_MODE)) return false;
  if (env.NODE_ENV === "production") {
    throw new Error("SPECTOR_FIXTURE_MODE is for development only and is refused in production.");
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Start request

export type ParsedCheckRequest =
  | { ok: true; text: string; documentName: string; mode: RunMode; spectorModel: BrainProfile["id"] }
  | { ok: false; status: number; message: string };

export interface ParseCheckRequestOptions {
  env: Env;
  /** The file's text (the verify service). A `VerifyRejectedError` is passed through to the caller. */
  extractText: (file: Blob, name: string) => Promise<{ text: string }>;
}

const fail = (status: number, message: string): ParsedCheckRequest => ({ ok: false, status, message });

const absent = (value: unknown) => value === undefined || value === null || value === "";

/**
 * The run mode a request asks for: `mode`, else (for one release, so an older client keeps working) the old
 * `spectorModel` mapped to a mode, else the default. `mode` wins when both are sent. Null when it is invalid.
 */
function modeFrom(mode: unknown, spectorModel: unknown): { mode: RunMode } | { error: string } {
  if (!absent(mode)) {
    const parsed = RunMode.safeParse(mode);
    return parsed.success ? { mode: parsed.data } : { error: BAD_MODE_COPY };
  }
  if (!absent(spectorModel)) {
    const parsed = SpectorModelId.safeParse(spectorModel);
    return parsed.success ? { mode: modeFromSpectorModel(parsed.data) } : { error: BAD_MODEL_COPY };
  }
  return { mode: DEFAULT_RUN_MODE };
}

function documentNameFrom(name: string): string {
  const clean = name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200);
  return clean || UPLOADED_NAME;
}

const declaredLength = (req: Request) => {
  const n = Number(req.headers.get("content-length"));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Reads a start request: JSON `{ text, mode? }` or a multipart form `{ file, mode? }`. `mode` is "quick" (the
 * default) or "thorough"; `spectorModel` is still read for one release (anton-3 is thorough, any other id is quick).
 * Only text comes out: a file's text is extracted here, before any run starts. 404 when checks are off,
 * 413 over 4 MB, 400 when there is no text, the verify service's own message for a file it refuses.
 */
export async function parseCheckRequest(req: Request, opts: ParseCheckRequestOptions): Promise<ParsedCheckRequest> {
  if (!checksEnabled(opts.env)) return fail(404, NOT_FOUND_COPY);

  const length = declaredLength(req);
  if (length !== null && length > UPLOAD_LIMIT_BYTES + MULTIPART_OVERHEAD_BYTES) return fail(413, TOO_LARGE_COPY);

  const type = (req.headers.get("content-type") ?? "").toLowerCase();

  if (type.startsWith("application/json")) {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail(400, BAD_JSON_COPY);
    }
    const { text, mode, spectorModel } = (body ?? {}) as { text?: unknown; mode?: unknown; spectorModel?: unknown };
    const chosen = modeFrom(mode, spectorModel);
    if ("error" in chosen) return fail(400, chosen.error);
    if (typeof text !== "string" || !text.trim()) return fail(400, EMPTY_TEXT_COPY);
    if (new TextEncoder().encode(text).byteLength > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
    return { ok: true, text: text.trim(), documentName: PASTED_TEXT_NAME, mode: chosen.mode, spectorModel: profileForMode(chosen.mode) };
  }

  if (type.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, BAD_JSON_COPY);
    }
    const chosen = modeFrom(form.get("mode"), form.get("spectorModel"));
    if ("error" in chosen) return fail(400, chosen.error);
    const file = form.get("file");
    if (!(file instanceof Blob)) return fail(400, NO_FILE_COPY);
    if (file.size > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
    const name = documentNameFrom(file instanceof File ? file.name : "");
    let text: string;
    try {
      ({ text } = await opts.extractText(file, name));
    } catch (err) {
      if (err instanceof VerifyRejectedError) return fail(err.status, err.message);
      return fail(503, VERIFY_DOWN_COPY);
    }
    if (!text.trim()) return fail(400, EMPTY_FILE_COPY);
    if (new TextEncoder().encode(text).byteLength > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
    return { ok: true, text: text.trim(), documentName: name, mode: chosen.mode, spectorModel: profileForMode(chosen.mode) };
  }

  return fail(415, UNSUPPORTED_BODY_COPY);
}

// ---------------------------------------------------------------------------------------------
// Daily run cap

/**
 * Counts runs started per UTC day: in the firm database (shared by every instance) when there is one, else in
 * memory per server instance (development and preview only).
 */
export interface DailyRunCounter {
  /** Counts a run and answers true, or answers false when today's cap is reached. */
  tryStart(now?: Date): Promise<boolean>;
}

/**
 * Whether the durable run counter, shared by every instance, is configured: the hosted database's
 * `daily_run_counts` (shared-stores' `appRunCounter` uses it). Without it checks stay off in production.
 */
export function durableRunCounterConfigured(env: Env): boolean {
  return hostedDbConfigured(env);
}

/** The in-memory counter: per server instance, so for development and preview only. */
export function memoryDailyRunCounter(cap: number): DailyRunCounter {
  let day = "";
  let count = 0;
  return {
    async tryStart(now = new Date()) {
      const today = now.toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        count = 0;
      }
      if (count >= cap) return false;
      count += 1;
      return true;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Event stream (SSE)

/**
 * Where a reader resumes: the first seq to send. `?from=N` asks for seq N on; `Last-Event-ID: N` (sent by
 * EventSource on reconnect) resumes after seq N. With both, the later wins. Null when either is not a whole
 * number zero or more.
 */
export function resumeFrom(url: URL, headers: Headers): number | null {
  const whole = (raw: string | null): number | null | undefined => {
    if (raw === null || raw.trim() === "") return undefined;
    return /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
  };
  const from = whole(url.searchParams.get("from"));
  const last = whole(headers.get("last-event-id"));
  if (from === null || last === null) return null;
  return Math.max(from ?? 0, last === undefined ? 0 : last + 1);
}

/** One SSE message: the event's seq as its id and the event as the browser may see it (`browserEvent`), as JSON. */
export function sseFrame(event: RunEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(browserEvent(event))}\n\n`;
}

/**
 * The event as the browser may see it. `run_started` carries the mode ("quick" or "thorough") and never
 * `spectorModel`: retired model names stay on the server. An older run with no mode gets the mode its
 * model stood for.
 */
export function browserEvent(event: RunEvent): RunEvent {
  if (event.type !== "run_started") return event;
  const { spectorModel, ...rest } = event;
  if (rest.mode !== undefined) return rest;
  const model = SpectorModelId.safeParse(spectorModel);
  return { ...rest, mode: model.success ? modeFromSpectorModel(model.data) : DEFAULT_RUN_MODE };
}

const decoder = new TextDecoder();

/**
 * The events in one stream chunk. A workflow step writes its whole batch as one chunk of JSON lines (R32);
 * anything that isn't a valid RunEvent is skipped.
 */
export function eventsInChunk(chunk: unknown): RunEvent[] {
  const text =
    typeof chunk === "string" ? chunk : chunk instanceof Uint8Array ? decoder.decode(chunk) : null;
  if (text === null) return [];
  const events: RunEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = RunEvent.safeParse(JSON.parse(line));
      if (parsed.success) events.push(parsed.data);
    } catch {
      // Not JSON: skipped.
    }
  }
  return events;
}

/**
 * What reading a run's events has seen so far: the highest seq read (sent, skipped before the resume point or
 * dropped as a repeat; -1 for none), the last event's runId and time, and whether a terminal event was sent.
 */
export interface FrameProgress {
  highest: number;
  runId?: string;
  at?: string;
  terminal: boolean;
}

/**
 * SSE messages for a run's stream, from seq `from` on. Seqs only move forward: an event at or below one
 * already sent (a retried step re-writing its batch from the same seq) is dropped, so the first attempt
 * that reached the stream is the one read, whole. Ends after `run_completed`, `run_failed` or `run_stopped`, or when the
 * stream ends. `progress`, when given, is filled in as events are read.
 */
export async function* sseFrames(
  chunks: AsyncIterable<unknown>,
  from: number,
  progress: FrameProgress = { highest: -1, terminal: false },
): AsyncGenerator<string> {
  let next = from;
  for await (const chunk of chunks) {
    for (const event of eventsInChunk(chunk)) {
      if (event.seq > progress.highest) {
        progress.highest = event.seq;
        progress.runId = event.runId;
        progress.at = event.at;
      }
      if (event.seq < next) continue;
      next = event.seq + 1;
      yield sseFrame(event);
      if (isTerminalEvent(event)) {
        progress.terminal = true;
        return;
      }
    }
  }
}

/** A stream's chunks as an async iterable; stopping early cancels the stream. */
export async function* chunksOf<T>(stream: ReadableStream<T>): AsyncGenerator<T> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  "x-accel-buffering": "no",
};

const FINISHED_STATUSES: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);

/** A run's durable stream: chunks, plus the index of the last chunk written so far (-1 for none). */
export type RunStream = ReadableStream<unknown> & { getTailIndex(): Promise<number> };

const TICK = Symbol("tick");

/**
 * A run's chunks, ending once every chunk the run wrote has been read. A finished run's stream is not
 * always closed (a run that failed before closing it), so the stream's end is not relied on: while the run
 * is going, its status is checked every `pollMs` when no chunk arrives, and once it has finished, reading
 * stops at the tail index.
 */
export async function* runChunks(
  stream: RunStream,
  status: () => Promise<string>,
  opts: { finished?: boolean; pollMs?: number } = {},
): AsyncGenerator<unknown> {
  const pollMs = opts.pollMs ?? 2000;
  const reader = stream.getReader();
  let last: number | null = opts.finished ? await stream.getTailIndex() : null;
  let index = 0;
  let pending: Promise<ReadableStreamReadResult<unknown>> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    for (;;) {
      if (last !== null && index > last) return;
      pending ??= reader.read();
      const tick = new Promise<typeof TICK>((resolve) => {
        timer = setTimeout(() => resolve(TICK), pollMs);
      });
      const next = await Promise.race([pending, tick]);
      clearTimeout(timer);
      if (next === TICK) {
        if (last === null && FINISHED_STATUSES.has(await status())) last = await stream.getTailIndex();
        continue;
      }
      pending = null;
      if (next.done) return;
      index += 1;
      yield next.value;
    }
  } finally {
    clearTimeout(timer);
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * Sent every `pingMs` (15 s) while a running run has nothing new. A named event, not an SSE comment:
 * EventSource never surfaces comments, but it does dispatch named events, so the client can tell a quiet
 * run from a stalled connection. It has no `id`, so it never moves the client's Last-Event-ID.
 */
export const PING_FRAME = "event: ping\ndata: {}\n\n";
export const PING_MS = 15_000;

/** The run's events as SSE frames, and for a cancelled run one `run_stopped` frame after them (see `streamResponse`). */
async function* withStopFrame(
  chunks: AsyncIterable<unknown>,
  opts: Pick<Parameters<typeof streamResponse>[0], "from" | "status" | "completedAt" | "runId">,
): AsyncGenerator<string> {
  const progress: FrameProgress = { highest: -1, terminal: false };
  yield* sseFrames(chunks, opts.from, progress);
  if (progress.terminal || (await opts.status()) !== "cancelled") return;
  const seq = progress.highest + 1;
  if (seq < opts.from) return;
  const completed = await opts.completedAt?.().catch(() => undefined);
  const at = completed ? new Date(completed).toISOString() : (progress.at ?? new Date().toISOString());
  yield sseFrame({ runId: opts.runId ?? progress.runId ?? "unknown", seq, at, type: "run_stopped" });
}

/**
 * The stream route's answer for a run that exists.
 * - A finished run: every event from `from` on, then the response ends. With nothing left to send (the
 *   reader has everything, or the run failed before it could write `run_failed`), 204 No Content, which
 *   tells EventSource to stop reconnecting.
 * - A running run: events as they arrive, ending after `run_completed` / `run_failed`, or once the run has
 *   finished and its last chunk is read; a reconnect after that gets the rule above.
 * - A cancelled run (stopped by the owner): after its last chunk, one `run_stopped` frame at the highest seq
 *   read (sent or skipped) plus one, dated by the run's `completedAt`, then the response ends. A chunk written
 *   after the cancel was seen is not read, so nothing follows it. A reader whose resume point is past that seq
 *   gets 204. A run that wrote its own terminal event gets no `run_stopped` after it.
 */
export async function streamResponse(opts: {
  from: number;
  status: () => Promise<string>;
  open: () => RunStream;
  /** When the run finished (the stop frame's time); falls back to the last event's time, then now. */
  completedAt?: () => Promise<Date | string | undefined>;
  runId?: string;
  signal?: AbortSignal;
  pollMs?: number;
  pingMs?: number;
}): Promise<Response> {
  const pollMs = opts.pollMs;
  if (FINISHED_STATUSES.has(await opts.status())) {
    let body = "";
    const chunks = runChunks(opts.open(), opts.status, { finished: true, ...(pollMs ? { pollMs } : {}) });
    for await (const frame of withStopFrame(chunks, opts)) body += frame;
    if (!body) return new Response(null, { status: 204 });
    return new Response(body, { headers: SSE_HEADERS });
  }

  const encoder = new TextEncoder();
  const frames = withStopFrame(runChunks(opts.open(), opts.status, pollMs ? { pollMs } : {}), opts);
  opts.signal?.addEventListener("abort", () => {
    void frames.return(undefined);
  });
  const pingMs = opts.pingMs ?? PING_MS;
  const PING = Symbol("ping");
  // The next frame, kept across pulls when a ping goes out first.
  let pending: Promise<IteratorResult<string>> | null = null;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        pending ??= frames.next();
        const ping = new Promise<typeof PING>((resolve) => {
          timer = setTimeout(() => resolve(PING), pingMs);
        });
        const next = await Promise.race([pending, ping]);
        if (next === PING) {
          controller.enqueue(encoder.encode(PING_FRAME));
          return;
        }
        pending = null;
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch {
        controller.close();
      } finally {
        clearTimeout(timer);
      }
    },
    async cancel() {
      await frames.return(undefined);
    },
  });
  return new Response(body, { headers: SSE_HEADERS });
}

// ---------------------------------------------------------------------------------------------
// Stop a check (N7): the copy; the cancel and settle logic is `stopCheck` in check-stop.ts

/** Recorded on the cancelled run, so the Workflow's own run view says why it ended. */
export const STOP_REASON = "Stopped in Spector";
export const ALREADY_FINISHED_COPY = "This check has already finished.";
export const STOP_FAILED_COPY = "Spector couldn't stop the check. Please try again.";
