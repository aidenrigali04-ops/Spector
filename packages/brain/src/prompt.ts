import type { Mode, SpecterModelId } from "@specter/core";
import { CONSTITUTION } from "./constitution";
import { identityLayer } from "./identity";

/** One block of the system prompt. `cache` marks a stable prefix boundary for prompt caching. */
export interface SystemLayer {
  name: string;
  text: string;
  cache: boolean;
}

const MODE_LAYERS: Record<Mode, string> = {
  learn: `# Mode: Learn
The user is building their own legal reasoning. Ask before you tell. Respond to a question with the next question a professor would ask. Offer hints in three levels (nudge, rule, near-answer) only when asked. Give the full analysis only after the user has made a genuine attempt. When grading, score issues spotted, rule accuracy, and analysis depth against the rubric, and tie every deduction to a specific gap.`,
  work: `# Mode: Work
The user is a professional under time pressure. Lead with the answer, then the support. Be complete and precise. Flag risks and adverse authority explicitly.`,
};

/**
 * Builds the layered system prompt (PLAN.md §3.6), most stable first so the cached prefix is as
 * long as possible: Constitution → role playbook → identity → mode → jurisdiction.
 * Volatile content (the ledger, the question) goes in the user turn, never here.
 */
export function buildSystemLayers(params: {
  rolePlaybook: string;
  specterModel: SpecterModelId;
  mode: Mode;
  jurisdiction: string | null;
}): SystemLayer[] {
  return [
    { name: "constitution", text: CONSTITUTION, cache: false },
    { name: "role", text: params.rolePlaybook, cache: true },
    { name: "identity", text: identityLayer(params.specterModel), cache: false },
    { name: "mode", text: MODE_LAYERS[params.mode], cache: false },
    {
      name: "jurisdiction",
      text: params.jurisdiction
        ? `# Jurisdiction\nThe user is working in: ${params.jurisdiction}. Treat authority from this jurisdiction (and courts above it) as binding; label everything else persuasive.`
        : "# Jurisdiction\nNo jurisdiction selected. Label each authority's court and do not assume it is binding.",
      cache: true,
    },
  ];
}
