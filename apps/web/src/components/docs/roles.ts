/*
 * What someone may do with a document (Slice 5b, sharing): the database's roles (document_role_of in
 * supabase/migrations/20261224005640_document_shares.sql), as the editor and the Share dialog name them.
 */

export const DOC_ROLES = ["viewer", "commenter", "editor"] as const;
export type DocRole = (typeof DOC_ROLES)[number];

export const ROLE_LABELS: Record<DocRole, string> = {
  viewer: "Viewer",
  commenter: "Commenter",
  editor: "Editor",
};

export const isDocRole = (value: unknown): value is DocRole =>
  typeof value === "string" && (DOC_ROLES as readonly string[]).includes(value);
