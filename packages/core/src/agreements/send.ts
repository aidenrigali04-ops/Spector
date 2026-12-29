/*
 * Sending for signature, as both the Send dialog and the chat see it: what still stops a draft going out (the
 * database checks the same, in the same order, and refuses with the first), and what a signer fills in.
 */
import { neededIn } from "../docs/write";
import { FEE_TABLE, feeRowsOf, feeTableGaps } from "./fee-table";
import type { AgreementField } from "./fields";
import type { PMDoc, PMNode } from "./markup";
import type { RecipientRole } from "./status";

/** How long a sent agreement stays open, and how often its signers are reminded, unless the sender says. */
export const DEFAULT_EXPIRES_IN_DAYS = 30;
export const DEFAULT_REMIND_EVERY_DAYS = 3;

export interface SendReadinessInput {
  recipients: readonly { name: string; role: RecipientRole; role_key: string | null }[];
  fields: readonly Pick<AgreementField, "role">[];
  /** The variables the body uses that have no value. */
  missing: readonly string[];
  /** The body, to see that there's something in it to agree to. */
  content?: PMDoc;
}

/** Whether a body says anything of its own: a blank agreement is names and lines to sign on until someone writes it. */
export function hasWords(doc: PMDoc): boolean {
  const says = (n: PMNode): boolean => (n.type === "text" ? /[\p{L}\p{N}]/u.test(n.text ?? "") : n.type === FEE_TABLE ? feeRowsOf(n).length > 0 : (n.content ?? []).some(says));
  return doc.content.some(says);
}

/** What sending an agreement that says nothing is refused with, wherever it's sent from. */
export const NO_WORDS = "It has no text yet: write what they're agreeing to.";

/** What each blank Spector left in the text still asks for ("[NEEDED: the closing date]"), once each: nobody is sent one to sign. */
export function blanksLeft(doc: PMDoc): string[] {
  const lines = (n: PMNode): string[] =>
    (n.content ?? []).some((c) => c.type === "text") ? [n.content!.map((c) => c.text ?? " ").join("")] : (n.content ?? []).flatMap(lines);
  return neededIn(doc.content.flatMap(lines).join("\n"));
}

/** What a draft with a blank in its text is refused with, wherever it's sent from. */
export const blankProblem = (needs: string): string => `The text still has a blank for ${needs}.`;

/** Something that stops a draft going out, and where it's put right. */
export interface SendTodo {
  problem: string;
  fix: "text" | "recipients" | "fields" | "variables" | "fees";
  /** What the blank in the text asks for, when that's what is left. */
  blank?: string;
  /** The value to fill in, when that's what is missing. */
  variable?: string;
  /** Who the field to place is for. */
  party?: string;
}

/** Everything that stops a draft going out: nothing written, then what the database checks, in its order, then a blank left in the text and a fee table that isn't finished. Empty when it's ready. */
export function sendTodos({ recipients, fields, missing, content }: SendReadinessInput): SendTodo[] {
  const todos: SendTodo[] = [];
  if (content && !hasWords(content)) todos.push({ problem: NO_WORDS, fix: "text" });
  if (!recipients.some((r) => r.role === "signer" || r.role === "approver")) todos.push({ problem: "Add someone who signs.", fix: "recipients" });
  const signs = new Set(recipients.filter((r) => r.role === "signer" && r.role_key).map((r) => r.role_key));
  const parties = [...new Set(fields.map((f) => f.role))];
  for (const party of parties) {
    if (!signs.has(party)) todos.push({ problem: `No recipient signs as ${party.replace(/_/g, " ")}, who has fields to fill.`, fix: "recipients" });
  }
  for (const r of recipients) {
    if (r.role !== "signer") continue;
    // From before a signer always signed as someone: no field can be theirs.
    if (!r.role_key) todos.push({ problem: `${r.name} can't be given a field: remove them, then add them again.`, fix: "recipients" });
    else if (!parties.includes(r.role_key)) todos.push({ problem: `${r.name} has nothing to sign: place a field for them.`, fix: "fields", party: r.role_key });
  }
  for (const key of missing) todos.push({ problem: `${key} is empty.`, fix: "variables", variable: key });
  if (content) for (const blank of blanksLeft(content)) todos.push({ problem: blankProblem(blank), fix: "text", blank });
  if (content) for (const problem of feeTableGaps(content)) todos.push({ problem, fix: "fees" });
  return todos;
}

export const sendProblems = (input: SendReadinessInput): string[] => sendTodos(input).map((t) => t.problem);

/** The hands a typed signature can be written in, as PandaDoc offers three. The first is the default. */
export const SIGNATURE_STYLES = ["script", "formal", "casual"] as const;
export type SignatureStyle = (typeof SIGNATURE_STYLES)[number];
export const SIGNATURE_STYLE_LABELS: Record<SignatureStyle, string> = { script: "Script", formal: "Formal", casual: "Casual" };

/** How a signature was made: typed in a hand, drawn on the page, or a picture of their own uploaded. */
export type SignatureMethod = "typed" | "drawn" | "uploaded";

/** A signature or initials as the signer made it. A drawn or uploaded one is a PNG data URL. */
export type SignatureValue =
  | { method: "typed"; text: string; style?: SignatureStyle }
  | { method: "drawn"; text: string; image: string }
  | { method: "uploaded"; text: string; image: string };

/** What a signer sends back: by field id, a signature, a line of text, a choice, or "true"/"false" for a box. */
export type SigningValues = Record<string, SignatureValue | string>;

/** A drawn or uploaded signature's picture: a PNG data URL, as the database takes it. */
export const MAX_SIGNATURE_IMAGE = 400_000;

/** The fields a signer fills themselves; date, name and email are filled in for them when they finish. */
export function fieldsToFill<F extends Pick<AgreementField, "kind" | "role">>(fields: readonly F[], roleKey: string | null): F[] {
  return fields.filter((f) => f.role === roleKey && f.kind !== "date" && f.kind !== "name" && f.kind !== "email");
}

/** Whether a field has what finishing needs. */
export function fieldFilled(kind: AgreementField["kind"], value: SignatureValue | string | undefined): boolean {
  if (value === undefined) return false;
  if (kind === "signature" || kind === "initials") {
    if (typeof value === "string") return false;
    return value.method === "typed" ? value.text.trim().length > 0 : value.image.startsWith("data:image/png;base64,");
  }
  if (kind === "checkbox") return value === "true";
  return typeof value === "string" && value.trim().length > 0;
}
