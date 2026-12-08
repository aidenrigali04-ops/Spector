import type { OpinionPage } from "@spector/sources";
import { z } from "zod";
import type { FoundCitationRaw, QuoteMatchResult, VerifyClient } from "./types";

/** The verify service could not be reached or gave an unusable answer. Callers round down to uncertain. */
export class VerifyUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "VerifyUnavailableError";
  }
}

/**
 * The verify service understood the request and refused it (too large, unsupported type, unreadable
 * file). `message` is the service's own user-facing explanation and is safe to show.
 */
export class VerifyRejectedError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "VerifyRejectedError";
    this.status = status;
  }
}

export interface VerifyClientOptions {
  url: string;
  key: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const KEY_HEADER = "x-spector-internal-key";

const span = z.object({ start: z.number().int(), end: z.number().int() });
const optionalText = z
  .string()
  .nullish()
  .transform((v) => v ?? undefined);

const extractResponse = z.object({
  citations: z.array(
    z.object({
      id: z.string(),
      type: z.enum(["case", "law", "short_case", "id", "supra", "other"]),
      raw_text: z.string(),
      normalized: z.string(),
      span,
      full_span: span,
      full_text: z.string(),
      resolves_to: z.string().nullish().transform((v) => v ?? null),
      volume: optionalText,
      reporter: optionalText,
      page: optionalText,
      section: optionalText,
      pin_cite: optionalText,
      year: optionalText,
      court: optionalText,
      plaintiff: optionalText,
      defendant: optionalText,
      parenthetical: optionalText,
    }),
  ),
});

const documentResponse = z.object({
  text: z.string(),
  kind: z.string(),
  warnings: z.array(z.string()).default([]),
});

const nullableNumber = z
  .number()
  .nullish()
  .transform((v) => v ?? null);
const nullableText = z
  .string()
  .nullish()
  .transform((v) => v ?? null);

const quoteResponse = z.object({
  status: z.enum(["exact", "exact_with_alterations", "mismatch", "not_found"]),
  similarity: z.number(),
  matched_text: nullableText,
  diff: nullableText,
  page: nullableNumber,
  end_page: nullableNumber,
});

const REJECTED_FALLBACK: Record<number, string> = {
  413: "The file is too large.",
  415: "This file type is not supported.",
  422: "This file could not be read.",
};

/** Drops keys whose value is undefined so results compare cleanly and optional fields stay absent. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function createVerifyClient(options: VerifyClientOptions): VerifyClient {
  const base = options.url.replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function send(path: string, init: RequestInit, rejectable: readonly number[] = []): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), [KEY_HEADER]: options.key },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new VerifyUnavailableError(
        timedOut ? "verify service timed out" : "verify service is unreachable",
        { cause: error },
      );
    }

    if (!response.ok) {
      if (rejectable.includes(response.status)) {
        let detail: unknown;
        try {
          detail = ((await response.json()) as { detail?: unknown }).detail;
        } catch {
          detail = undefined;
        }
        const message =
          typeof detail === "string" && detail.trim()
            ? detail
            : (REJECTED_FALLBACK[response.status] ?? "The file was rejected.");
        throw new VerifyRejectedError(response.status, message);
      }
      throw new VerifyUnavailableError(`verify service returned HTTP ${response.status}`);
    }

    try {
      return await response.json();
    } catch (error) {
      throw new VerifyUnavailableError("verify service returned malformed JSON", { cause: error });
    }
  }

  function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new VerifyUnavailableError("verify service returned an unexpected response", {
        cause: result.error,
      });
    }
    return result.data;
  }

  const jsonPost = (body: unknown): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  return {
    async extract(text: string): Promise<FoundCitationRaw[]> {
      const data = parse(extractResponse, await send("/v1/extract", jsonPost({ text })));
      return data.citations.map((c) =>
        compact({
          id: c.id,
          type: c.type,
          rawText: c.raw_text,
          normalized: c.normalized,
          span: c.span,
          fullSpan: c.full_span,
          fullText: c.full_text,
          resolvesTo: c.resolves_to,
          volume: c.volume,
          reporter: c.reporter,
          page: c.page,
          section: c.section,
          pinCite: c.pin_cite,
          year: c.year,
          court: c.court,
          plaintiff: c.plaintiff,
          defendant: c.defendant,
          parenthetical: c.parenthetical,
        }),
      );
    },

    async documentText(file: Blob, name: string) {
      const form = new FormData();
      form.append("file", file, name);
      const data = parse(
        documentResponse,
        await send("/v1/documents/text", { method: "POST", body: form }, [413, 415, 422]),
      );
      return { text: data.text, kind: data.kind, warnings: data.warnings };
    },

    async matchQuote(
      quote: string,
      pages: OpinionPage[] | null,
      text: string,
    ): Promise<QuoteMatchResult> {
      const body = pages ? { quote, pages } : { quote, source_text: text };
      const data = parse(quoteResponse, await send("/v1/quotes/match", jsonPost(body)));
      return {
        status: data.status,
        similarity: data.similarity,
        page: data.page,
        endPage: data.end_page,
        matchedText: data.matched_text,
        diff: data.diff,
      };
    },
  };
}
