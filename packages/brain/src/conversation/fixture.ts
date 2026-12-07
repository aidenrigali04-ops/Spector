import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Answer, FactProposal, OUT_OF_SCOPE_COPY } from "@spector/core";
import { z } from "zod";
import { FIXED_ROLES } from "../profiles";
import { ModelRouter } from "../providers";
import type { StructuredModel, StructuredRequest, StructuredResult } from "../providers/types";
import { questionFromTurn } from "./prompt";
import { RouteDecision } from "./route";
import { isSummaryTurn, SUMMARY_MAX } from "./summarize";

type Env = Record<string, string | undefined>;

/** One recorded exchange: the router's decision, the composer's answer and the fact finder's proposals for one question. */
export const FixtureReply = z.object({
  /** The normalized question (`normalizeQuestion`). */
  key: z.string(),
  route: RouteDecision,
  /** Null for a question that never reaches the composer (a clarification, a cite check). */
  answer: Answer.nullable(),
  /** What the fact finder proposed from the turn's documents, in a matter chat. None when absent. */
  facts: z.array(FactProposal).optional(),
});
export type FixtureReply = z.infer<typeof FixtureReply>;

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
 * The router binding gets the recorded route, the extractor binding the recorded facts (the fact finder) or a
 * summary listing the member's questions (the summarizer), and any other request (the composer) the recorded answer.
 * A question with no recording is out of scope.
 */
export class FixtureChatModel implements StructuredModel {
  calls = 0;
  #replies: Map<string, FixtureReply> | undefined;

  /** Pass replies in tests; otherwise the committed replies are read on first use. */
  constructor(private readonly given?: readonly FixtureReply[]) {}

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls += 1;
    if (req.binding === FIXED_ROLES.extractor && isSummaryTurn(req.user)) {
      return { data: req.schema.parse({ summary: fixtureSummary(req.user) }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    }
    const question = questionFromTurn(req.user);
    const reply = question === null ? undefined : this.#lookup(normalizeQuestion(question));
    const data =
      req.binding === FIXED_ROLES.router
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
function fixtureModeEnabled(env: Env): boolean {
  const on = typeof env.SPECTOR_FIXTURE_MODE === "string" && env.SPECTOR_FIXTURE_MODE.trim().toLowerCase() === "true";
  if (!on) return false;
  if (env.NODE_ENV === "production") {
    throw new Error("SPECTOR_FIXTURE_MODE is for development only and is refused in production.");
  }
  return true;
}

/**
 * The model a conversation runs on. Fixture mode → the fixture model (never paid). SPECTOR_CHAT_LIVE set to
 * exactly "true" → the real model router (paid). Otherwise null: chat is off.
 */
export function chatModelFromEnv(env: Env = process.env): StructuredModel | null {
  if (fixtureModeEnabled(env)) return new FixtureChatModel();
  if (env.SPECTOR_CHAT_LIVE === "true") return new ModelRouter();
  return null;
}
