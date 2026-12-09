import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Answer, FactProposal, OUT_OF_SCOPE_COPY } from "@spector/core";
import { z } from "zod";
import { FIXED_ROLES } from "../profiles";
import { AnthropicModel, ModelRouter } from "../providers";
import {
  BrainError,
  type ChatModel,
  type StructuredRequest,
  type StructuredResult,
  type TextRequest,
  type TextResult,
  userText,
} from "../providers/types";
import { questionFromTurn } from "./prompt";
import { RouteDecision } from "./route";
import { isSummaryTurn, SUMMARY_MAX } from "./summarize";

type Env = Record<string, string | undefined>;

/**
 * One recorded exchange: the router's decision, the composer's answer, the fact finder's proposals and the
 * suggested next prompts for one question.
 */
export const FixtureReply = z.object({
  /** The normalized question (`normalizeQuestion`). */
  key: z.string(),
  route: RouteDecision,
  /** Null for a question that never reaches the composer (a clarification, a cite check, a general answer). */
  answer: Answer.nullable(),
  /** The general answer's text (markdown), for a question routed `general`. */
  text: z.string().optional(),
  /** What the fact finder proposed from the turn's documents, in a matter chat. None when absent. */
  facts: z.array(FactProposal).optional(),
  /** The next prompts suggested under the answer (`suggestNext`, before its guards). None when absent. */
  suggestions: z.array(z.string()).optional(),
});
/** Its input form: a recorded reply may leave out what the schema defaults (a route's `recall`). */
export type FixtureReply = z.input<typeof FixtureReply>;

/** Lower case, runs of whitespace as one space, trimmed. */
export function normalizeQuestion(q: string): string {
  return q.replace(/\s+/g, " ").trim().toLowerCase();
}

const REPLIES_FILE = join("evals", "fixtures", "conversation", "replies.json");

/**
 * Where the committed replies are. Built with `path`, not `new URL(..., import.meta.url)`, which a bundler
 * treats as an asset import. A bundled app runs from `apps/web`, so the working directory is tried too.
 */
function repliesPath(): string {
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", REPLIES_FILE),
    resolve(process.cwd(), "packages", REPLIES_FILE),
    resolve(process.cwd(), "..", "..", "packages", REPLIES_FILE),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("The conversation fixture replies were not found.");
  return found;
}

/** The committed replies (`packages/evals/fixtures/conversation/replies.json`), validated. */
export function loadFixtureReplies(path: string = repliesPath()): FixtureReply[] {
  return z.array(FixtureReply).parse(JSON.parse(readFileSync(path, "utf8")));
}

const OUT_OF_SCOPE_ROUTE: RouteDecision = { intent: "out_of_scope", missing: null };
const OUT_OF_SCOPE_ANSWER: Answer = {
  bottomLine: OUT_OF_SCOPE_COPY,
  why: [],
  missing: [],
  nextStep: "",
  notInRecord: false,
};

/**
 * Stands in for every conversation model call in fixture mode and tests: never paid, never a judgment.
 * The router binding gets the recorded route, the extractor binding the recorded facts (the fact finder), the
 * recorded next prompts (a `suggest_next` call) or a summary listing the member's questions (the summarizer), and
 * any other request (the composer) the recorded answer.
 * A free-text request gets the recorded text, streamed a word at a time. A question with no recording is out of scope.
 */
export class FixtureChatModel implements ChatModel {
  calls = 0;
  #replies: Map<string, FixtureReply> | undefined;

  /** Pass replies in tests; otherwise the committed replies are read on first use. */
  constructor(private readonly given?: readonly FixtureReply[]) {}

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    const user = userText(req.user);
    if (req.binding === FIXED_ROLES.extractor && isSummaryTurn(user)) {
      return { data: req.schema.parse({ summary: fixtureSummary(user) }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    }
    const question = questionFromTurn(user);
    const reply = question === null ? undefined : this.#lookup(normalizeQuestion(question));
    const data =
      req.context?.purpose === "suggest_next"
        ? { suggestions: reply?.suggestions ?? [] }
        : req.binding === FIXED_ROLES.router
        ? (reply?.route ?? OUT_OF_SCOPE_ROUTE)
        : req.binding === FIXED_ROLES.extractor
          ? { facts: reply?.facts ?? [] }
          : (reply?.answer ?? OUT_OF_SCOPE_ANSWER);
    return {
      data: req.schema.parse(data),
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
      servedByFallback: false,
    };
  }

  /** The recorded general answer, a word (and its trailing space) per delta. Stops when `req.signal` is aborted. */
  async generateText(req: TextRequest): Promise<TextResult> {
    this.calls += 1;
    const question = questionFromTurn(userText(req.user));
    const text = question === null ? undefined : this.#lookup(normalizeQuestion(question))?.text;
    if (text === undefined) throw new BrainError("No recorded general answer for this question", "provider");
    for (const word of text.match(/\s*\S+\s*/g) ?? []) {
      await Promise.resolve();
      if (req.signal?.aborted) throw new BrainError("The answer was stopped.", "stopped");
      req.onText?.(word);
    }
    return { text, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  }

  #lookup(key: string): FixtureReply | undefined {
    this.#replies ??= new Map((this.given ?? loadFixtureReplies()).map((r) => [normalizeQuestion(r.key), r]));
    return this.#replies.get(key);
  }
}

/** The recorded stand-in for a summary: the member's questions, in order, cut to SUMMARY_MAX. */
function fixtureSummary(user: string): string {
  const asked = [...user.matchAll(/^<turn role="user">(.*)<\/turn>$/gm)].map((m) => m[1]!.replace(/\s+/g, " ").trim());
  return `Earlier, the member asked: ${asked.join("; ")}`.slice(0, SUMMARY_MAX);
}

/**
 * Fixture mode (SPECTOR_FIXTURE_MODE=true, any case): the same rule as the web app's checks. Refused in
 * production: a production server asked to use fixtures throws.
 */
export function fixtureModeEnabled(env: Env): boolean {
  const on = typeof env.SPECTOR_FIXTURE_MODE === "string" && env.SPECTOR_FIXTURE_MODE.trim().toLowerCase() === "true";
  if (!on) return false;
  if (env.NODE_ENV === "production") {
    throw new Error("SPECTOR_FIXTURE_MODE is for development only and is refused in production.");
  }
  return true;
}

/**
 * The model a conversation runs on. Fixture mode → the fixture model (never paid). SPECTOR_CHAT_LIVE set to
 * exactly "true" → the real model router (paid), with free text (general answers) on the Anthropic model, which
 * every composer binding names. Otherwise null: chat is off.
 */
export function chatModelFromEnv(env: Env = process.env): ChatModel | null {
  if (fixtureModeEnabled(env)) return new FixtureChatModel();
  if (env.SPECTOR_CHAT_LIVE !== "true") return null;
  const router = new ModelRouter();
  let text: AnthropicModel | undefined;
  return {
    generate: (req) => router.generate(req),
    generateText: (req) => (text ??= new AnthropicModel()).generateText(req),
  };
}
