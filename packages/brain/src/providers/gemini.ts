import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult } from "./types";

type GenerateContent = GoogleGenAI["models"]["generateContent"];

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
