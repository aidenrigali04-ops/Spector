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
 * and case text must never be altered. Straight and curly apostrophes both count.
 */
const IDENTITY_LEAK =
  /\b(?:I am|I['’]m|I was|as an?)\s+(?:an AI (?:model|assistant) (?:made|built|trained|developed) by\s+)?(?:Claude|Gemini|ChatGPT|GPT-?\d[\w.]*|Anthropic(?:['’]s)? model|Google(?:['’]s)? model)\b|\b(?:made|built|trained|developed|created) by (?:Anthropic|Google DeepMind|OpenAI)\b/gi;

export function findIdentityLeaks(text: string): string[] {
  return [...text.matchAll(IDENTITY_LEAK)].map((m) => m[0]);
}

export function scrubIdentityLeaks(text: string, model: SpectorModelId): string {
  const self = model === "auto" ? "Spector" : SPECTOR_MODELS[model].name;
  return text.replace(IDENTITY_LEAK, (match) =>
    /^(I am|I['’]m|I was|as an?)/i.test(match) ? `I'm ${self}, part of Spector` : "built by Spector",
  );
}

/**
 * Every phrase IDENTITY_LEAK matches, lower case, one space between words (the GPT version tail left open
 * as "gpt" and "gpt-"). A text that is the start of one of these may still become a leak.
 */
const LEAK_PHRASES: readonly string[] = (() => {
  const leads = ["i am", "i'm", "i was", "as a", "as an"];
  const middles = [
    "",
    ...["model", "assistant"].flatMap((k) => ["made", "built", "trained", "developed"].map((v) => `an ai ${k} ${v} by `)),
  ];
  const names = ["claude", "gemini", "chatgpt", "gpt", "gpt-", "anthropic model", "anthropic's model", "google model", "google's model"];
  const makers = ["made", "built", "trained", "developed", "created"].flatMap((v) =>
    ["anthropic", "google deepmind", "openai"].map((o) => `${v} by ${o}`),
  );
  return [...leads.flatMap((l) => middles.flatMap((m) => names.map((n) => `${l} ${m}${n}`))), ...makers];
})();
const LONGEST_PHRASE = Math.max(...LEAK_PHRASES.map((p) => p.length));
/** The first letters a leak can start with (I, as, made, built, trained, developed, created). */
const LEAK_FIRST = /[iambtdc]/i;
/** How much of the rest of the text is read to decide whether it may still become a leak. */
const LOOKAHEAD = 400;

/** IDENTITY_LEAK anchored where `lastIndex` is set. */
const LEAK_AT = new RegExp(IDENTITY_LEAK.source, "iy");

/**
 * Whether the text from `i` (the start of a word) could still turn into a leak as more text arrives: it is
 * the start of a leak phrase (white space and apostrophes loosened, so this holds more, never less, than the
 * pattern), or a leak that runs to the very end and could still grow ("I'm GPT-4" before "o").
 */
function couldBecomeLeak(text: string, i: number): boolean {
  if (!LEAK_FIRST.test(text[i]!)) return false;
  const head = text.slice(i, i + LOOKAHEAD).toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ");
  if (text.length - i > LOOKAHEAD && head.length <= LONGEST_PHRASE) return true; // a long run of white space: hold it
  if (head.length <= LONGEST_PHRASE && LEAK_PHRASES.some((p) => p.startsWith(head))) return true;
  LEAK_AT.lastIndex = i;
  const m = LEAK_AT.exec(text);
  return m !== null && i + m[0].length === text.length;
}

/** How much of `text` can be shown now: up to the first word that could still become a leak, never inside one. */
function safeLength(text: string): number {
  let cut = text.length;
  for (const w of text.matchAll(/\b\w/g)) {
    if (couldBecomeLeak(text, w.index)) {
      cut = w.index;
      break;
    }
  }
  for (const m of text.matchAll(IDENTITY_LEAK)) if (m.index < cut && m.index + m[0].length > cut) cut = m.index;
  return cut;
}

/**
 * Streams text with its identity leaks scrubbed, so a leak never reaches the reader: `push` takes a delta
 * and returns what can be shown now (scrubbed), holding back only a tail that could still become a leak
 * ("I'm" before "Claude"); `end` returns the rest, scrubbed. What it returns adds up to
 * `scrubIdentityLeaks` of the whole text. Start a new hold when the text starts again.
 */
export function holdIdentityLeaks(model: SpectorModelId): { push(delta: string): string; end(): string } {
  let pending = "";
  return {
    push(delta) {
      pending += delta;
      const cut = safeLength(pending);
      const shown = scrubIdentityLeaks(pending.slice(0, cut), model);
      pending = pending.slice(cut);
      return shown;
    },
    end() {
      const shown = scrubIdentityLeaks(pending, model);
      pending = "";
      return shown;
    },
  };
}
