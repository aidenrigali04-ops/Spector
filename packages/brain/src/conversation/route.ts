import { Intent } from "@spector/core";
import { z } from "zod";
import { buildSystemLayers, jurisdictionData } from "../prompt";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { ROUTE_PLAYBOOK, routeUserTurn } from "./prompt";

export const RouteDecision = z.object({
  intent: Intent,
  missing: z.enum(["jurisdiction", "document"]).nullable(),
});
export type RouteDecision = z.infer<typeof RouteDecision>;

const ROUTE_MAX_TOKENS = 4_000;

/**
 * Decides what a message is, with the fixed router binding. Slash commands never reach it: the caller
 * handles them first. A refusal falls back to a document question when a document is attached, else a
 * case-law question; any other failure is thrown.
 *
 * Code has the last word on what is missing: never ask for a document that is attached or a jurisdiction
 * that is set, and always ask for a document when a document question has nothing to read. Code also has the
 * last word on `general` (owner ruling, 2026-12-07): a message sent with a document is never general. It is
 * answered on the document path (grounded, fixed order), so a general answer never sees a document's text.
 */
export async function routeMessage(text: string, ctx: ConversationContext, model: StructuredModel): Promise<RouteDecision> {
  let decision: RouteDecision;
  try {
    const { data } = await model.generate({
      binding: FIXED_ROLES.router,
      system: buildSystemLayers({ rolePlaybook: ROUTE_PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: ctx.jurisdiction }),
      user: routeUserTurn(text, ctx),
      schema: RouteDecision,
      maxTokens: ROUTE_MAX_TOKENS,
      context: { purpose: "route" },
    });
    decision = data;
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") {
      return { intent: ctx.documents.length > 0 ? "document_question" : "case_law_question", missing: null };
    }
    throw err;
  }

  const intent = decision.intent === "general" && ctx.documents.length > 0 ? "document_question" : decision.intent;
  let missing = decision.missing;
  if (missing === "document" && ctx.documents.length > 0) missing = null;
  if (missing === "jurisdiction" && jurisdictionData(ctx.jurisdiction) !== null) missing = null;
  const nothingToRead = ctx.documents.length === 0 && ctx.facts.length === 0 && ctx.checks.length === 0;
  if (intent === "document_question" && nothingToRead) missing = "document";
  return { intent, missing };
}
