import "server-only";
import { VerifyRejectedError } from "@spector/brain";
import { DEFAULT_SPECTOR_MODEL, RunEvent, SpectorModelId } from "@spector/core";

/**
 * The cite-check routes' request handling, kept pure so it can be tested without a server: the feature
 * flag, parsing a start request, the daily run cap and the SSE framing of a run's event stream.
 */

type Env = Record<string, string | undefined>;

/** Uploads and pasted text, at most. Vercel limits function bodies to 4.5 MB, so this stays below it. */
export const UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
/** Room for the multipart envelope around a file at the limit. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export const TOO_LARGE_COPY = "Files up to 4 MB for now";
export const DAILY_CAP_COPY = "Today's check limit has been reached. Try again tomorrow.";
export const NOT_FOUND_COPY = "Not found";
export const PASTED_TEXT_NAME = "Pasted text";
const UPLOADED_NAME = "Uploaded document";
const EMPTY_TEXT_COPY = "There's no text to check. Paste a brief or choose a file.";
const EMPTY_FILE_COPY = "This file has no text to check.";
const NO_FILE_COPY = "Choose a file to check.";
const BAD_JSON_COPY = "The request couldn't be read.";
const BAD_MODEL_COPY = "That Spector model isn't available.";
const UNSUPPORTED_BODY_COPY = "Send pasted text as JSON or a file as a form upload.";
const VERIFY_DOWN_COPY = "Spector couldn't read the file right now. Please try again.";

/** Checks run only when SPECTOR_CHECKS_ENABLED is "true"; otherwise the routes answer 404. */
export function checksEnabled(env: Env): boolean {
  return env.SPECTOR_CHECKS_ENABLED?.trim() === "true";
}

/**
 * Fixture mode (SPECTOR_FIXTURE_MODE=true): runs use the eval fixtures and the fixture model, never a paid
 * model or a live source. Refused in production: a production server asked to use fixtures throws.
 */
export function fixtureModeEnabled(env: Env): boolean {
  if (env.SPECTOR_FIXTURE_MODE?.trim() !== "true") return false;
  if (env.NODE_ENV === "production") {
    throw new Error("SPECTOR_FIXTURE_MODE is for development only and is refused in production.");
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Start request

export type ParsedCheckRequest =
  | { ok: true; text: string; documentName: string; spectorModel: SpectorModelId }
  | { ok: false; status: number; message: string };

export interface ParseCheckRequestOptions {
  env: Env;
  /** The file's text (the verify service). A `VerifyRejectedError` is passed through to the caller. */
  extractText: (file: Blob, name: string) => Promise<{ text: string }>;
}

const fail = (status: number, message: string): ParsedCheckRequest => ({ ok: false, status, message });

function spectorModelFrom(value: unknown): SpectorModelId | null {
  if (value === undefined || value === null || value === "") return DEFAULT_SPECTOR_MODEL;
  const parsed = SpectorModelId.safeParse(value);
  return parsed.success ? parsed.data : null;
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
 * Reads a start request: JSON `{ text, spectorModel? }` or a multipart form `{ file, spectorModel? }`.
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
    const { text, spectorModel } = (body ?? {}) as { text?: unknown; spectorModel?: unknown };
    const model = spectorModelFrom(spectorModel);
    if (!model) return fail(400, BAD_MODEL_COPY);
    if (typeof text !== "string" || !text.trim()) return fail(400, EMPTY_TEXT_COPY);
    if (new TextEncoder().encode(text).byteLength > UPLOAD_LIMIT_BYTES) return fail(413, TOO_LARGE_COPY);
    return { ok: true, text: text.trim(), documentName: PASTED_TEXT_NAME, spectorModel: model };
  }

  if (type.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, BAD_JSON_COPY);
    }
    const model = spectorModelFrom(form.get("spectorModel"));
    if (!model) return fail(400, BAD_MODEL_COPY);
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
    return { ok: true, text: text.trim(), documentName: name, spectorModel: model };
  }

  return fail(415, UNSUPPORTED_BODY_COPY);
}

// ---------------------------------------------------------------------------------------------
// Daily run cap

/**
 * Counts runs started per UTC day. Task 15 backs this with Supabase (per user, shared by every instance);
 * until there are accounts, the default counts in memory per server instance.
 */
export interface DailyRunCounter {
  /** Counts a run and answers true, or answers false when today's cap is reached. */
  tryStart(now?: Date): Promise<boolean>;
}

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

/** One SSE message: the event's seq as its id and the event as JSON. */
export function sseFrame(event: RunEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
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

export const isTerminal = (e: RunEvent) => e.type === "run_completed" || e.type === "run_failed";

/**
 * SSE messages for a run's stream, from seq `from` on. Seqs only move forward: an event at or below one
 * already sent (a retried step re-writing its batch from the same seq) is dropped, so the first attempt
 * that reached the stream is the one read, whole. Ends after `run_completed` or `run_failed`, or when the
 * stream ends.
 */
export async function* sseFrames(chunks: AsyncIterable<unknown>, from: number): AsyncGenerator<string> {
  let next = from;
  for await (const chunk of chunks) {
    for (const event of eventsInChunk(chunk)) {
      if (event.seq < next) continue;
      next = event.seq + 1;
      yield sseFrame(event);
      if (isTerminal(event)) return;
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
