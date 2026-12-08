import { AUDITOR_STAND_IN, auditorStandInEnabled, FIXED_ROLES, type ModelBinding } from "../profiles";
import { AnthropicModel } from "./anthropic";
import { GeminiModel } from "./gemini";
import type { StructuredModel, StructuredRequest, StructuredResult } from "./types";

export * from "./types";
export { AnthropicFileStore, AnthropicModel, checkAnthropicAccess, createAnthropicClient } from "./anthropic";
export { MemoryFileStore, type DocumentFileStore } from "./files";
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
    // Test runs only (profiles.ts): the auditor's call goes to the stand-in. Callers still name the auditor role,
    // so stage names, cost lines and fixtures above this point are unchanged.
    const binding = req.binding === FIXED_ROLES.auditor && auditorStandInEnabled() ? AUDITOR_STAND_IN : req.binding;
    return this.#for(binding).generate(binding === req.binding ? req : { ...req, binding });
  }

  #for(binding: ModelBinding): StructuredModel {
    if (binding.provider === "anthropic") return (this.#anthropic ??= new AnthropicModel());
    return (this.#google ??= new GeminiModel());
  }
}
