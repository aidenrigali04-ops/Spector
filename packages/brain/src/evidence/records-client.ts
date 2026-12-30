import { z } from "zod";
import { VerifyRejectedError, VerifyUnavailableError } from "../citecheck/verify-client";
import type { VerifyRecordPagesRequest, VerifyRecordPagesResponse } from "./ingest";

/**
 * The verify service's records endpoints: `POST /v1/records/pages`, and `/places` for one page's words. A 422 is a refusal about the file itself
 * (it doesn't match what was filed, it isn't a readable PDF): `VerifyRejectedError`, so the record fails with
 * that reason. Anything else is the service being unavailable: `VerifyUnavailableError`, so the step retries.
 */

/** The service will take these pages later: its places are taken (it reads a few batches at a time), or it's starting. */
export class VerifyBusyError extends VerifyUnavailableError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "VerifyBusyError";
  }
}

/** A word on a page: where it starts and ends in the page's text, then its left, top, right and bottom on the image. */
export type PlacedWord = [start: number, end: number, left: number, top: number, right: number, bottom: number];

/** What the original says about one page with a text layer. Sides are in parts of ten thousand of the image's. */
export interface RecordPagePlaces {
  /** The text the places are in: the page's first reading. */
  text: string;
  words: PlacedWord[];
  /** The page's own number as printed on it ("12", "SMITH 000123"); null when none is certain. */
  printedPage: string | null;
}

export interface RecordsClient {
  readPages(req: VerifyRecordPagesRequest): Promise<VerifyRecordPagesResponse>;
  /** Somebody is looking at the page meanwhile, so it gives up sooner, and when `signal` says so. */
  readPlaces(req: { sourceUrl: string; sha256: string; pageNo: number }, signal?: AbortSignal): Promise<RecordPagePlaces>;
}

/** Longer than the service's own 120-second limit for a batch. */
const RECORDS_TIMEOUT_MS = 150_000;
/** Fetching a long record's original, and the service's own 20-second limit for a page. */
const PLACES_TIMEOUT_MS = 40_000;

const response = z.object({
  page_count: z.number().int().nonnegative(),
  pages: z.array(
    z.object({
      page_no: z.number().int().positive(),
      text: z.string(),
      chars: z.number().int().nonnegative(),
      rotation: z.number().int(),
      image_hash: z.string().regex(/^[0-9a-f]{16}$/),
      blank: z.boolean(),
      needs_ocr: z.boolean(),
      hard_to_read: z.boolean().default(false),
      image_uploaded: z.boolean(),
      printed_page: z.string().nullish(),
    }),
  ),
});

const place = z.number().int().min(0).max(10_000);
const offset = z.number().int().nonnegative();
const placesResponse = z.object({
  text: z.string(),
  words: z.array(z.tuple([offset, offset, place, place, place, place])),
  printed_page: z.string().min(1).max(40).nullable(),
});

export function createRecordsClient(options: { url: string; key: string; fetch?: typeof fetch; timeoutMs?: number }): RecordsClient {
  const base = options.url.replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;

  async function ask<T>(path: string, body: object, answer: z.ZodType<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? timeoutMs);
    let res: Response;
    try {
      res = await doFetch(`${base}/v1/records/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-spector-internal-key": options.key },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      const late = error instanceof Error && error.name === "TimeoutError";
      throw new (late ? VerifyUnavailableError : VerifyBusyError)("verify service is unreachable", { cause: error });
    }
    if (res.status === 422) {
      let detail: unknown;
      try {
        detail = ((await res.json()) as { detail?: unknown }).detail;
      } catch {
        detail = undefined;
      }
      throw new VerifyRejectedError(422, typeof detail === "string" && detail.trim() ? detail : "The record couldn't be read.");
    }
    if (!res.ok) {
      const later = res.headers.has("retry-after") || [429, 502, 504].includes(res.status);
      throw new (later ? VerifyBusyError : VerifyUnavailableError)(`verify service returned HTTP ${res.status}`);
    }
    const parsed = answer.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new VerifyUnavailableError("verify service returned an unexpected response", { cause: parsed.error });
    return parsed.data;
  }

  return {
    readPages: (req) => ask("pages", req, response, RECORDS_TIMEOUT_MS),
    async readPlaces({ sourceUrl, sha256, pageNo }, signal) {
      const p = await ask("places", { source_url: sourceUrl, sha256, page_no: pageNo }, placesResponse, PLACES_TIMEOUT_MS, signal);
      return { text: p.text, words: p.words, printedPage: p.printed_page };
    },
  };
}
