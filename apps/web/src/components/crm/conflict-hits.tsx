"use client";

import { clsx } from "clsx";
import { Briefcase, Building2, User, type LucideIcon } from "lucide-react";
import type { ConflictHit, PartyRole } from "@/server/crm/conflicts";
import { STATUS_WORD } from "./record-parts";

/*
 * A conflict search's hits, as Create client lists them and a rename shows them: who, and what
 * they are to the firm. Someone on the other side of a matter is marked.
 */

const ROLE_WORD: Record<PartyRole, string> = {
  billing_contact: "Billing contact",
  decision_maker: "Decision maker",
  adverse_party: "Adverse party",
  opposing_counsel: "Opposing counsel",
  co_counsel: "Co-counsel",
  related_party: "Related party",
  witness: "Witness",
  expert: "Expert",
  referral_source: "Referral source",
};

/** Roles on the other side of a matter: the hits most likely to be a conflict. */
const OPPOSED = new Set<PartyRole>(["adverse_party", "opposing_counsel"]);

const KIND_ICON: Record<ConflictHit["kind"], LucideIcon> = {
  client: Briefcase,
  person: User,
  organization: Building2,
};

function describe(hit: ConflictHit): string {
  if (hit.role && hit.matter)
    return `${ROLE_WORD[hit.role]} on ${hit.matter.name} (${hit.matter.number})`;
  if (hit.kind === "client" && hit.status) return STATUS_WORD[hit.status];
  return "Contact";
}

/** One name the conflict search found, and why it may matter. Opposing roles are marked. */
export function ConflictHitItem({ hit }: { hit: ConflictHit }) {
  const Icon = KIND_ICON[hit.kind];
  const opposed = hit.role ? OPPOSED.has(hit.role) : false;
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{hit.name}</p>
        <p className={clsx("text-xs", opposed ? "font-medium text-warn" : "text-muted")}>
          {describe(hit)}
        </p>
      </div>
    </li>
  );
}
