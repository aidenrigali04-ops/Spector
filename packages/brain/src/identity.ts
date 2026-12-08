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

/*
 * The parts of an identity leak. Only what the answer says about itself counts: the first person ("I'm
 * Claude", "I was trained by Anthropic", "I'm built on Claude") or a self-description ("as an AI model made
 * by Anthropic"). A true statement about an AI company or its product ("the models were trained by
 * Anthropic", "ChatGPT, created by OpenAI", "as a Claude user") is the law's subject in Bartz, NYT v. OpenAI
 * or Mata, and must never be rewritten. Straight and curly apostrophes both count.
 */
const NAME = String.raw`(?:Claude|Gemini|ChatGPT|GPT-?\d[\w.]*|Anthropic(?:['’]s)? model|Google(?:['’]s)? model)`;
const MAKER = String.raw`(?:Anthropic|Google DeepMind|OpenAI)`;
const VERB = String.raw`(?:made|built|trained|developed|created)`;
const AN_AI = String.raw`an AI (?:model|assistant) `;
const MADE_BY = String.raw`(?:${AN_AI})?${VERB} by\s+${MAKER}\b`;
const FIRST_PERSON = String.raw`\bI(?: am|['’]m| was)\s+(?:${MADE_BY}|built on\s+(?:${MAKER}(?:['’]s)?\s+(?:${NAME}|models?)|${NAME}|${MAKER})\b|(?:${AN_AI}${VERB} by\s+)?${NAME}\b(?:,?\s+${MADE_BY})?)`;
const SELF_DESCRIBED = String.raw`\bas an AI (?:model|assistant) ${VERB} by\s+(?:${NAME}|${MAKER})\b`;

/**
 * Detects a model leaking its underlying identity in user-facing text. Deliberately narrow: legal text
 * legitimately contains names like "Google LLC v. Oracle", and case text must never be altered.
 */
const IDENTITY_LEAK = new RegExp(`${FIRST_PERSON}|${SELF_DESCRIBED}`, "gi");

export function findIdentityLeaks(text: string): string[] {
  return [...text.matchAll(IDENTITY_LEAK)].map((m) => m[0]);
}

export function scrubIdentityLeaks(text: string, model: SpectorModelId): string {
  const self = model === "auto" ? "Spector" : SPECTOR_MODELS[model].name;
  return text.replace(IDENTITY_LEAK, (match) => {
    if (/^I\b/.test(match)) return `I'm ${self}, part of Spector`;
    return `${match.startsWith("A") ? "As" : "as"} ${self}, part of Spector`;
  });
}

/**
 * Every phrase IDENTITY_LEAK matches, lower case, one space between words, a GPT version as "gpt" (and
 * "gpt-" for one still being written), sorted. A text that is the start of one of these may still become a
 * leak. Built from the same parts as the pattern; the split tests check the two agree.
 */
const LEAK_PHRASES: readonly string[] = (() => {
  const leads = ["i am", "i'm", "i was"];
  const anAi = ["an ai model ", "an ai assistant "];
  const verbs = ["made", "built", "trained", "developed", "created"];
  const makers = ["anthropic", "google deepmind", "openai"];
  const names = ["claude", "gemini", "chatgpt", "gpt", "gpt-", "anthropic model", "anthropic's model", "google model", "google's model"];
  const madeBy = ["", ...anAi].flatMap((a) => verbs.flatMap((v) => makers.map((m) => `${a}${v} by ${m}`)));
  const builtOn = [
    ...["anthropic", "google", "openai"].flatMap((m) => ["", "'s"].flatMap((s) => [...names, "model", "models"].map((n) => `${m}${s} ${n}`))),
    ...names,
    ...makers,
  ].map((t) => `built on ${t}`);
  const named = ["", ...anAi.flatMap((a) => verbs.map((v) => `${a}${v} by `))].flatMap((pre) =>
    names.flatMap((n) => ["", ...madeBy.flatMap((x) => [`, ${x}`, ` ${x}`])].map((post) => `${pre}${n}${post}`)),
  );
  const firstPerson = leads.flatMap((l) => [...madeBy, ...builtOn, ...named].map((x) => `${l} ${x}`));
  const selfDescribed = anAi.flatMap((a) => verbs.flatMap((v) => [...names, ...makers].map((n) => `as ${a}${v} by ${n}`)));
  return [...new Set([...firstPerson, ...selfDescribed])].sort();
})();
const LONGEST_PHRASE = Math.max(...LEAK_PHRASES.map((p) => p.length));

/** Whether `head` is the start of a leak phrase (a binary search over the sorted phrases). */
function startsAPhrase(head: string): boolean {
  let lo = 0;
  let hi = LEAK_PHRASES.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (LEAK_PHRASES[mid]! < head) lo = mid + 1;
    else hi = mid;
  }
  return lo < LEAK_PHRASES.length && LEAK_PHRASES[lo]!.startsWith(head);
}

/** The first letters a leak can start with (I, as). */
const LEAK_FIRST = /[ia]/i;
/** How much of the rest of the text is read to decide whether it may still become a leak. */
const LOOKAHEAD = 400;

/** IDENTITY_LEAK anchored where `lastIndex` is set. */
const LEAK_AT = new RegExp(IDENTITY_LEAK.source, "iy");

/**
 * Whether the text from `i` (the start of a word) could still turn into a leak as more text arrives: it is
 * the start of a leak phrase (white space, apostrophes and GPT versions loosened, so this holds more, never
 * less, than the pattern), or a leak followed only by letters, digits or dots, which could still grow
 * ("I'm GPT-4." before "5").
 */
function couldBecomeLeak(text: string, i: number): boolean {
  if (!LEAK_FIRST.test(text[i]!)) return false;
  const head = text
    .slice(i, i + LOOKAHEAD)
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .replace(/gpt-?\d[\w.]*/g, "gpt");
  if (text.length - i > LOOKAHEAD && head.length <= LONGEST_PHRASE) return true; // a long run of white space: hold it
  if (head.length <= LONGEST_PHRASE && startsAPhrase(head)) return true;
  LEAK_AT.lastIndex = i;
  const m = LEAK_AT.exec(text);
  return m !== null && /^[\w.]*$/.test(text.slice(i + m[0].length));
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
