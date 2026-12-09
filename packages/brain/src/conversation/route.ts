import { Intent } from "@spector/core";
import { z } from "zod";
import { buildSystemLayers, jurisdictionData } from "../prompt";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { ROUTE_PLAYBOOK, routeUserTurn } from "./prompt";
import { asksForWork, namesJurisdiction, pastedMaterial, refersToDocument } from "./route-guards";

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
 *
 * Text pasted in the message is the material (`pastedMaterial`, 2026-12-08): with no document attached, a
 * document or case-law question about it is answered on the general path, which reads the message, and no
 * document is asked for. A jurisdiction is never asked for when the message or its recent turns name one
 * (`namesJurisdiction`), or when the message asks for work (drafting, review, strategy, arguments:
 * `asksForWork`): that is answered under general US principles, the assumption said in one line.
 */
export async function routeMessage(text: string, ctx: ConversationContext, model: StructuredModel): Promise<RouteDecision> {
  const hasDocuments = ctx.documents.length > 0;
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
    if (!(err instanceof BrainError && err.code === "refusal")) throw err;
    decision = { intent: hasDocuments ? "document_question" : "case_law_question", missing: null };
  }
  return guardRoute(decision, text, ctx);
}

/** The recent turns the member wrote, read for a jurisdiction they named earlier ("and in Texas?"). */
const RECENT_USER_TURNS = 2;

/** Code's last word on a router decision (`routeMessage`). Exported for tests. */
export function guardRoute(decision: RouteDecision, text: string, ctx: ConversationContext): RouteDecision {
  const hasDocuments = ctx.documents.length > 0;
  const nothingToRead = !hasDocuments && ctx.facts.length === 0 && ctx.checks.length === 0;
  // An earlier answer in this chat (a draft, a clause, a summary) is material too: a follow-up such as "add a late
  // fee to the contract" means that text, so it is answered on the general path, which reads it (owner, 2026-12-08).
  // A case-law question stays on the sourced path; only text pasted in the message moves it.
  const pasted = pastedMaterial(text);
  const earlier = ctx.history.summary !== null || ctx.history.turns.some((t) => t.role === "assistant");
  let intent = decision.intent === "general" && hasDocuments ? "document_question" : decision.intent;
  if (!hasDocuments && intent === "document_question" && nothingToRead && (pasted || earlier)) intent = "general";
  if (!hasDocuments && intent === "document_question" && nothingToRead && !refersToDocument(text)) intent = "general";
  // A case-law question with nothing to read (no document, fact or check) has no sources for the composed answer,
  // which then could only say the record holds no authority: it gets the labelled general answer, whose cases are
  // still checked (owner, 2026-12-09).
  if (!hasDocuments && intent === "case_law_question" && (pasted || nothingToRead)) intent = "general";
  let missing = decision.missing;
  if (missing === "document" && (hasDocuments || pasted || earlier || intent === "general")) missing = null;
  if (missing === "jurisdiction") {
    const recent = ctx.history.turns.filter((t) => t.role === "user").slice(-RECENT_USER_TURNS).map((t) => t.text);
    const named = jurisdictionData(ctx.jurisdiction) !== null || [text, ...recent].some(namesJurisdiction);
    if (named || pasted || asksForWork(text) || intent === "general") missing = null;
  }
  if (intent === "document_question" && nothingToRead) missing = "document";
  return { intent, missing };
}
