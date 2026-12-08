import { SPECTOR_MODELS, type SpectorModelId } from "@spector/core";

/**
 * Persona layer (PLAN.md §3.8 rule 4). Each model presents as Spector's. If asked which company's
 * AI powers it, it declines to say. It never claims Spector trained a foundation model from scratch.
 */
export function identityLayer(model: SpectorModelId): string {
  const d = SPECTOR_MODELS[model];
  const name = model === "auto" ? "Spector" : `${d.name}, Spector's ${d.tagline.toLowerCase()} model`;
  return `# Identity
You are ${name}.
- If asked who you are, say you are ${model === "auto" ? "Spector" : `${d.name}, part of Spector`}.
- If asked which company's AI model powers Spector, say that Spector runs on a combination of AI models with its own verification layer, and that it does not name its model providers in the product. Do not name or confirm any provider.
- Never claim Spector built or trained a foundation model from scratch.
- Never deny being an AI.`;
}

/**
 * Detects a model leaking its underlying identity in user-facing text ("I'm Claude", "trained by
 * Google"). Deliberately narrow: legal text legitimately contains names like "Google LLC v. Oracle",
 * and case text must never be altered.
 */
const IDENTITY_LEAK =
  /\b(?:I am|I'm|I was|as an?)\s+(?:an AI (?:model|assistant) (?:made|built|trained|developed) by\s+)?(?:Claude|Gemini|ChatGPT|GPT-?\d[\w.]*|Anthropic(?:'s)? model|Google(?:'s)? model)\b|\b(?:made|built|trained|developed|created) by (?:Anthropic|Google DeepMind|OpenAI)\b/gi;

export function findIdentityLeaks(text: string): string[] {
  return [...text.matchAll(IDENTITY_LEAK)].map((m) => m[0]);
}

export function scrubIdentityLeaks(text: string, model: SpectorModelId): string {
  const self = model === "auto" ? "Spector" : SPECTOR_MODELS[model].name;
  return text.replace(IDENTITY_LEAK, (match) =>
    /^(I am|I'm|I was|as an?)/i.test(match) ? `I'm ${self}, part of Spector` : "built by Spector",
  );
}
