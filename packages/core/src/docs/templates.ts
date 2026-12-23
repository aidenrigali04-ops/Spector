import type { DocJSON } from "./build";
import { IMAGE } from "./images";
import { SUGGESTION_MARKS } from "./suggestions";

/*
 * The template gallery (Slice 6): Spector's starters and the firm's own, by category. A firm template made by
 * someone who isn't an admin waits for an admin's approval before anyone else can use it.
 */

/** The gallery's categories, in its order. The database checks the same list. */
export const TEMPLATE_CATEGORIES = [
  "engagement",
  "correspondence",
  "litigation",
  "transactional",
  "real_estate",
  "other",
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  engagement: "Engagement",
  correspondence: "Letters",
  litigation: "Litigation",
  transactional: "Transactional",
  real_estate: "Real estate",
  other: "Other",
};

export const isTemplateCategory = (value: unknown): value is TemplateCategory =>
  typeof value === "string" && (TEMPLATE_CATEGORIES as readonly string[]).includes(value);

/** A template's name and description, as the database limits them. */
export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_DESCRIPTION_MAX = 300;

/**
 * What keeps a document from being saved as a template: its images belong to the document (a template has none of
 * its own yet), and open suggestions are someone's proposal, not the firm's text. Empty when it can be saved.
 */
export function templateBlockers(doc: DocJSON): ("images" | "suggestions")[] {
  let images = false;
  let suggestions = false;
  const marks = SUGGESTION_MARKS as readonly string[];
  const visit = (node: DocJSON) => {
    if (node.type === IMAGE) images = true;
    if (node.marks?.some((m) => marks.includes(m.type))) suggestions = true;
    node.content?.forEach(visit);
  };
  visit(doc);
  return [...(images ? (["images"] as const) : []), ...(suggestions ? (["suggestions"] as const) : [])];
}
