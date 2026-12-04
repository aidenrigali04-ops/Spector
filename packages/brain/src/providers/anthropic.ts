import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { PROVIDER_MODELS } from "../profiles";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult } from "./types";

/** Models that accept server-side refusal fallbacks. Haiku 5.5 has none. */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([PROVIDER_MODELS.opus, PROVIDER_MODELS.sonnet]);

type ParseFn = Anthropic["beta"]["messages"]["parse"];

/**
 * Claude, called directly through the Anthropic SDK (PLAN.md §2): structured outputs, adaptive
 * thinking with explicit effort, prompt caching on the stable system prefix, and server-side
 * refusal fallbacks where the model supports them.
 */
export class AnthropicModel implements StructuredModel {
  readonly #parse: ParseFn;

  /** Pass a client in tests; production reads credentials from the environment. */
  constructor(client: Pick<Anthropic, "beta"> = new Anthropic()) {
    this.#parse = client.beta.messages.parse.bind(client.beta.messages) as ParseFn;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const { binding } = req;
    if (binding.provider !== "anthropic") throw new BrainError("Wrong provider for AnthropicModel", "config");

    const useFallbacks = FALLBACK_MODELS.has(binding.model);

    let response;
    try {
      response = await this.#parse(
        {
          model: binding.model,
          max_tokens: req.maxTokens ?? 16000,
          system: req.system.map((layer) => ({
            type: "text" as const,
            text: layer.text,
            ...(layer.cache ? { cache_control: { type: "ephemeral" as const } } : {}),
          })),
          messages: [{ role: "user", content: req.user }],
          thinking: { type: "adaptive" },
          output_config: { effort: binding.effort, format: betaZodOutputFormat(req.schema) },
          ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        },
        { signal: req.signal },
      );
    } catch (err) {
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    if (response.stop_reason === "refusal") throw new BrainError("Model declined the request", "refusal");
    if (response.stop_reason === "max_tokens") throw new BrainError("Model output was truncated", "truncated");
    if (response.parsed_output == null) throw new BrainError("Model output did not match the schema", "unparseable");

    const servedByFallback = (response.usage.iterations ?? []).some((i) => i.type === "fallback_message");

    return {
      data: response.parsed_output as T,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      },
      servedByFallback,
    };
  }
}
