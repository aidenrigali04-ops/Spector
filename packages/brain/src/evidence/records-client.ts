import { z } from "zod";
import { VerifyRejectedError, VerifyUnavailableError } from "../citecheck/verify-client";
import type { VerifyRecordPagesRequest, VerifyRecordPagesResponse } from "./ingest";

/**
 * The verify service's records endpoint (`POST /v1/records/pages`). A 422 is a refusal about the file itself
 * (it doesn't match what was filed, it isn't a readable PDF): `VerifyRejectedError`, so the record fails with
 * that reason. Anything else is the service being unavailable: `VerifyUnavailableError`, so the step retries.
 */
export interface RecordsClient {
  readPages(req: VerifyRecordPagesRequest): Promise<VerifyRecordPagesResponse>;
}

/** Longer than the service's own 120-second limit for a batch. */
const RECORDS_TIMEOUT_MS = 150_000;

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
    }),
  ),
});

export function createRecordsClient(options: { url: string; key: string; fetch?: typeof fetch; timeoutMs?: number }): RecordsClient {
  const base = options.url.replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  return {
    async readPages(req) {
      let res: Response;
      try {
        res = await doFetch(`${base}/v1/records/pages`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-spector-internal-key": options.key },
          body: JSON.stringify(req),
          signal: AbortSignal.timeout(options.timeoutMs ?? RECORDS_TIMEOUT_MS),
        });
      } catch (error) {
        throw new VerifyUnavailableError("verify service is unreachable", { cause: error });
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
      if (!res.ok) throw new VerifyUnavailableError(`verify service returned HTTP ${res.status}`);
      const parsed = response.safeParse(await res.json().catch(() => null));
      if (!parsed.success) throw new VerifyUnavailableError("verify service returned an unexpected response", { cause: parsed.error });
      return parsed.data;
    },
  };
}
