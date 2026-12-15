import { BLANK_ROLES } from "@spector/core/agreements";
import type { AgreementTemplate } from "@/server/agreements/queries";

/** A blank agreement, where a template goes: New agreement files it the same way, with no template to copy. */
export const BLANK: AgreementTemplate = {
  id: "blank",
  name: "Agreement",
  category: "other",
  description: "An empty page, with a line each for the client and the firm to sign.",
  roles: BLANK_ROLES,
  source: "spector",
  updated_at: "",
  updated_by_name: null,
  preview: [],
};
