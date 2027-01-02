import { Intent } from "@spector/core";
import { z } from "zod";
import { buildSystemLayers, jurisdictionData } from "../prompt";
import { FIXED_ROLES } from "../profiles";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { ROUTE_PLAYBOOK, routeUserTurn } from "./prompt";
import { CHANGE_NOTE_NAME } from "./propose-changes";
import { asksLegalEffect, asksForWork, asksOfficeTask, namesJurisdiction, pastedMaterial, recallAbout, refersBack, refersToDocument } from "./route-guards";
import { writesText } from "./writing";

/** Earlier work the message refers to (chat recall): in this chat or another, `about` in a few words, `last` for "last chat". */
export const RouteRecall = z.object({
  scope: z.enum(["this_chat", "other_chats"]),
  about: z.string(),
  last: z.boolean(),
});
export type RouteRecall = z.infer<typeof RouteRecall>;

export const RouteDecision = z.object({
  intent: Intent,
  missing: z.enum(["jurisdiction", "document"]).nullable(),
  /** Required of the model (null when nothing is referred to); a recorded decision without it reads as null. */
  recall: RouteRecall.nullable().default(null),
});
/**
 * `recall` is left out when there is none (`guardRoute`). `law`: code's own mark on a question the router read as
 * one about the law that is answered on the general path, having nothing to read, and on a question about a document
 * that turns on the law (`asksLegalEffect`): the case search runs first for both.
 */
export type RouteDecision = z.input<typeof RouteDecision> & { law?: true };

const ROUTE_MAX_TOKENS = 4_000;

/**
 * Decides what a message is, with the fixed router binding. Slash commands never reach it: the caller
 * handles them first. A refusal falls back to a document question when a document is attached, else a
 * case-law question; any other failure is thrown.
 *
 * Code has the last word on what is missing: never ask for a document that is attached or a jurisdiction
 * that is set, and always ask for a document when a document question has nothing to read. Code also has the
 * last word on `general` (owner ruling, 2026-12-07): a question sent with a document is never general. It is
 * answered on the document path (grounded, fixed order), so an answer from general knowledge never sees a document's
 * text.
 *
 * Text pasted in the message is the material (`pastedMaterial`, 2026-12-08): with no document attached, a
 * document or case-law question about it is answered on the general path, which reads the message, and no
 * document is asked for. A jurisdiction is never asked for when the message or its recent turns name one
 * (`namesJurisdiction`), or when the message asks for work (drafting, review, strategy, arguments:
 * `asksForWork`): that is answered under general US principles, the assumption said in one line.
 *
 * A text the member asked for (`writesText`: the chat box's message, letter or notes, or a change to one) is written, on
 * the general path (2026-12-23), from the documents it names or has attached (owner, 2026-12-24).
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
    decision = { intent: hasDocuments ? "document_question" : "case_law_question", missing: null, recall: null };
  }
  return guardRoute(decision, text, ctx);
}

/** The recent turns the member wrote, read for a jurisdiction they named earlier ("and in Texas?"). */
const RECENT_USER_TURNS = 2;

/** Code's last word on a router decision (`routeMessage`). Exported for tests. */
export function guardRoute(decision: RouteDecision, text: string, ctx: ConversationContext): RouteDecision {
  const hasDocuments = ctx.documents.length > 0;
  // Pages of the matter's records found for this question are material: their answer is composed and cited.
  const hasRecords = (ctx.records?.length ?? 0) > 0;
  const nothingToRead = !hasDocuments && !hasRecords && ctx.facts.length === 0 && ctx.checks.length === 0;
  // An earlier answer in this chat (a draft, a clause, a summary) is material too: a follow-up such as "add a late
  // fee to the contract" means that text, so it is answered on the general path, which reads it (owner, 2026-12-08).
  // A case-law question stays on the sourced path; only text pasted in the message moves it.
  const pasted = pastedMaterial(text);
  const earlier = ctx.history.summary !== null || ctx.history.turns.some((t) => t.role === "assistant");
  // Earlier work the member refers to (chat recall): the router's reading, else code's (`refersBack`). A chat
  // with nothing earlier in it can only mean another chat. The recalled text is the material, read on the general
  // path, so no document is asked for.
  const detected = refersBack(text);
  let recall: RouteRecall | null = decision.recall ?? (detected ? { ...detected, about: recallAbout(text) } : null);
  if (recall?.scope === "this_chat" && !earlier) recall = { ...recall, scope: "other_chats" };
  // A message, a letter or notes written up: the text is what was asked for, so it is written, on the general path, from
  // whatever documents came with it, not answered in points and never with "Which document?".
  const writing = writesText(text, ctx);
  let intent = decision.intent === "general" && hasDocuments && !writing ? "document_question" : decision.intent;
  // A change Spector makes on a card is never out of scope: the web layer found that the message asks for one and
  // says so in <named> (`changeNoteFor`). Seen live, 2026-12-30: "Move Thursday's call with Marcus Hale to Friday
  // at 2 pm" was refused. It is answered on the general path, whose own model still declines what is harmful.
  if (intent === "out_of_scope" && ctx.named?.some((n) => n.name === CHANGE_NOTE_NAME)) intent = "general";
  // Nor is everyday office work Spector has no card for ("send an email for me"): out of scope is for harm alone
  // (`asksOfficeTask`; seen live, 2026-12-31). The general answer says what Spector can do about it.
  if (intent === "out_of_scope" && asksOfficeTask(text)) intent = "general";
  if (writing && (intent === "document_question" || intent === "case_law_question")) intent = "general";
  if (!hasDocuments && intent === "document_question" && nothingToRead && (pasted || earlier)) intent = "general";
  if (!hasDocuments && intent === "document_question" && nothingToRead && !refersToDocument(text)) intent = "general";
  // A case-law question with nothing to read (no document, fact or check) has no sources for the composed answer,
  // which then could only say the record holds no authority: it gets the labelled general answer, whose cases are
  // still checked (owner, 2026-12-09).
  if (!hasDocuments && intent === "case_law_question" && (pasted || nothingToRead)) intent = "general";
  if (!hasDocuments && intent === "document_question" && nothingToRead && recall) intent = "general";
  let missing = decision.missing;
  if (missing === "document" && (hasDocuments || hasRecords || pasted || earlier || recall || intent === "general")) missing = null;
  if (missing === "jurisdiction") {
    const recent = ctx.history.turns.filter((t) => t.role === "user").slice(-RECENT_USER_TURNS).map((t) => t.text);
    const named = jurisdictionData(ctx.jurisdiction) !== null || [text, ...recent].some(namesJurisdiction);
    if (named || pasted || asksForWork(text) || intent === "general") missing = null;
  }
  if (intent === "document_question" && nothingToRead) missing = "document";
  // A question about a document that turns on the law gets its authority looked up too, and is still answered from the document.
  const law = !writing && ((decision.intent === "case_law_question" && intent === "general") || (intent === "document_question" && asksLegalEffect(text))) ? { law: true as const } : {};
  return recall ? { intent, missing, recall, ...law } : { intent, missing, ...law };
}
