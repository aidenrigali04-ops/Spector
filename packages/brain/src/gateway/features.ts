import { z } from "zod";
import { PROVIDER_MODELS, type ModelBinding } from "../profiles";
import type { SystemLayer } from "../prompt";

/**
 * One thing Specter asks the AI to do. Every AI call in the product goes through a feature, so
 * each one is priced, logged in the AI work log and replayable in the same way.
 */
export interface AiFeature<I, O> {
  /** Stable name, as the work log stores it: lowercase words joined by underscores. */
  name: string;
  /** Bump it whenever the prompt, schema or model changes, so older recordings stop replaying. */
  version: number;
  binding: ModelBinding;
  maxTokens: number;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  system: (input: I) => SystemLayer[];
  user: (input: I) => string;
  /** What the person asked, in their words, for the work log. Never the system prompt. */
  request: (input: I) => string;
}

const TestCallInput = z.strictObject({});
const TestCallOutput = z.object({ reply: z.string() });

/**
 * The smallest real call: proves Specter can reach Claude, and that the run lands in the AI work
 * log with its cost. Opus at low effort, the model the firm's chat runs on, so a pass means more.
 */
export const testCall: AiFeature<z.infer<typeof TestCallInput>, z.infer<typeof TestCallOutput>> = {
  name: "test_call",
  version: 1,
  binding: { provider: "anthropic", model: PROVIDER_MODELS.opus, effort: "low" },
  maxTokens: 4000,
  input: TestCallInput,
  output: TestCallOutput,
  system: () => [
    {
      name: "test_call",
      text: [
        "# Test call",
        "An administrator at a law firm pressed “Run a test call” in Specter's settings. It confirms that Specter can reach you and record the run in the firm's AI work log.",
        "Reply with one short, plain sentence that confirms you received the test and are working. Don't name any AI model or company.",
      ].join("\n"),
      cache: false,
    },
  ],
  user: () => "Run a test call.",
  request: () => "Run a test call",
};
