import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  BrainError,
  singleAttemptUsage,
  type RunUsage,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
} from "./types";

type GenerateContent = GoogleGenAI["models"]["generateContent"];
type UsageMetadata = Awaited<ReturnType<GenerateContent>>["usageMetadata"];

/**
 * Gemini counts cached tokens inside the prompt count and thinking outside the candidates count;
 * this maps both onto Specter's convention (input excludes cache reads, output includes thinking).
 */
export function usageFromGemini(model: string, u: UsageMetadata): RunUsage {
  const cached = u?.cachedContentTokenCount ?? 0;
  const thinking = u?.thoughtsTokenCount ?? 0;
  return singleAttemptUsage(
    model,
    {
      inputTokens: Math.max(0, (u?.promptTokenCount ?? 0) - cached) + (u?.toolUsePromptTokenCount ?? 0),
      outputTokens: (u?.candidatesTokenCount ?? 0) + thinking,
      cacheReadTokens: cached,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
    },
    thinking,
  );
}

/**
 * The second-family auditor (PLAN.md §3.3). Gemini model ids change often, so the id comes from
 * GEMINI_AUDITOR_MODEL rather than code. Bindings may reference it as "env:GEMINI_AUDITOR_MODEL".
 */
export class GeminiModel implements StructuredModel {
  readonly #generate: GenerateContent;

  constructor(client?: Pick<GoogleGenAI, "models">) {
    const c = client ?? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    this.#generate = c.models.generateContent.bind(c.models);
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.binding.provider !== "google") throw new BrainError("Wrong provider for GeminiModel", "config");
    const model = resolveModelId(req.binding.model);

    let response;
    try {
      response = await this.#generate({
        model,
        contents: req.user,
        config: {
          systemInstruction: req.system.map((l) => l.text).join("\n\n"),
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(req.schema),
          maxOutputTokens: req.maxTokens ?? 16000,
          abortSignal: req.signal,
        },
      });
    } catch (err) {
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    const usage = usageFromGemini(model, response.usageMetadata);
    const spent = { usage, servedModel: model };

    const text = response.text;
    if (!text) throw new BrainError("Model returned no content", "refusal", spent);

    let data: T;
    try {
      data = req.schema.parse(JSON.parse(text));
    } catch (err) {
      throw new BrainError("Model output did not match the schema", "unparseable", { cause: err, ...spent });
    }

    return { data, usage, servedModel: model, servedByFallback: false };
  }
}

export function resolveModelId(model: string): string {
  if (!model.startsWith("env:")) return model;
  const name = model.slice(4);
  const value = process.env[name];
  if (!value) throw new BrainError(`${name} is not set`, "config");
  return value;
}
