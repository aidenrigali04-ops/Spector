import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { SpendLedger } from "../spend/ledger";
import { estimateInputTokens, meteredCall } from "../spend/meter";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult } from "./types";

type GenerateContent = GoogleGenAI["models"]["generateContent"];

/**
 * The production client. `@google/genai` 3.7.0 retries only when `httpOptions.retryOptions` is given (its
 * apiCall makes one attempt otherwise), so none is given. Its automatic continuation is turned off per request
 * (`config.automaticContinuation: false`, honored for calls without tools). One metered call is one request.
 */
export function createGeminiClient(opts: { apiKey?: string } = {}): GoogleGenAI {
  return new GoogleGenAI({ apiKey: opts.apiKey ?? process.env.GEMINI_API_KEY });
}

/**
 * The SDK does not say whether thinking counts inside maxOutputTokens, so the reservation adds a thinking
 * allowance of the same size on top.
 */
const THINKING_ALLOWANCE_FACTOR = 1;

/**
 * The second-family auditor (PLAN.md §3.3). Gemini model ids change often, so the id comes from
 * GEMINI_AUDITOR_MODEL rather than code. Bindings may reference it as "env:GEMINI_AUDITOR_MODEL".
 */
export class GeminiModel implements StructuredModel {
  readonly #generate: GenerateContent;
  readonly #spend: SpendLedger | undefined;

  /** Every request goes through the spend ledger (`spend`, else the process ledger), as in AnthropicModel. */
  constructor(client?: Pick<GoogleGenAI, "models">, spend?: SpendLedger) {
    const c = client ?? createGeminiClient();
    this.#generate = c.models.generateContent.bind(c.models);
    this.#spend = spend;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.binding.provider !== "google") throw new BrainError("Wrong provider for GeminiModel", "config");
    const model = resolveModelId(req.binding.model);

    const maxTokens = req.maxTokens ?? 16000;
    let response;
    try {
      response = await meteredCall(
        this.#spend,
        {
          model: req.binding.model,
          resolvedModel: model,
          estimate: {
            inputTokens: estimateInputTokens(req),
            outputTokens: maxTokens * (1 + THINKING_ALLOWANCE_FACTOR),
            cacheWrite: false,
            fallbackAttempts: 0,
          },
          ...(req.signal ? { signal: req.signal } : {}),
        },
        () =>
          this.#generate({
            model,
            contents: req.user,
            config: {
              systemInstruction: req.system.map((l) => l.text).join("\n\n"),
              responseMimeType: "application/json",
              responseJsonSchema: z.toJSONSchema(req.schema),
              maxOutputTokens: maxTokens,
              // The SDK otherwise re-sends the request while the answer carries a continuation token (one billed
              // request per hop, unbounded). One metered call must be exactly one billed request.
              automaticContinuation: false,
              abortSignal: req.signal,
            },
          }),
        (r) => {
          const u = r.usageMetadata;
          const cached = u?.cachedContentTokenCount ?? 0;
          return [
            {
              // promptTokenCount includes the cached tokens; thinking is billed as output.
              inputTokens: Math.max(0, (u?.promptTokenCount ?? 0) - cached) + (u?.toolUsePromptTokenCount ?? 0),
              outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
              cacheReadTokens: cached,
              cacheWriteTokens: 0,
            },
          ];
        },
      );
    } catch (err) {
      if (err instanceof BrainError) throw err;
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    const text = response.text;
    if (!text) throw new BrainError("Model returned no content", "refusal");

    let data: T;
    try {
      data = req.schema.parse(JSON.parse(text));
    } catch (err) {
      throw new BrainError("Model output did not match the schema", "unparseable", { cause: err });
    }

    const usage = response.usageMetadata;
    return {
      data,
      usage: {
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        cacheReadTokens: usage?.cachedContentTokenCount ?? 0,
      },
      servedByFallback: false,
    };
  }
}

export function resolveModelId(model: string): string {
  if (!model.startsWith("env:")) return model;
  const name = model.slice(4);
  const value = process.env[name];
  if (!value) throw new BrainError(`${name} is not set`, "config");
  return value;
}
