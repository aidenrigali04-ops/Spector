import type { ModelBinding } from "../profiles";
import { AnthropicModel } from "./anthropic";
import { GeminiModel } from "./gemini";
import type { StructuredModel, StructuredRequest, StructuredResult } from "./types";

export * from "./types";
export { AnthropicModel, checkAnthropicAccess, createAnthropicClient } from "./anthropic";
export { checkGeminiAccess, createGeminiClient, GeminiModel, resolveModelId } from "./gemini";

/** Routes each request to the right provider based on its binding. Lazily creates clients. */
export class ModelRouter implements StructuredModel {
  #anthropic?: StructuredModel;
  #google?: StructuredModel;

  constructor(overrides: { anthropic?: StructuredModel; google?: StructuredModel } = {}) {
    this.#anthropic = overrides.anthropic;
    this.#google = overrides.google;
  }

  generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    return this.#for(req.binding).generate(req);
  }

  #for(binding: ModelBinding): StructuredModel {
    if (binding.provider === "anthropic") return (this.#anthropic ??= new AnthropicModel());
    return (this.#google ??= new GeminiModel());
  }
}
