"use client";

import { clsx } from "clsx";
import { Briefcase, Building2, User, type LucideIcon } from "lucide-react";
import type { ConflictHit } from "@/server/crm/conflicts";
import { OPPOSED, PARTY_ROLE, STATUS_WORD } from "./record-words";

/*
 * A conflict search's hits, as Create client lists them and a rename shows them: who, and what
 * they are to the firm. Someone on the other side of a matter is marked, and a deleted record says so. One that was
 * found by another name says which.
 */

const KIND_ICON: Record<ConflictHit["kind"], LucideIcon> = {
  client: Briefcase,
  person: User,
  organization: Building2,
};

function describe(hit: ConflictHit): string {
  const role = hit.role && hit.matter ? `${PARTY_ROLE[hit.role]} on ${hit.matter.name} (${hit.matter.number})` : null;
  // A party taken off a matter was once on it: said as past, and still found.
  const onMatter = role && hit.removed ? `Formerly ${role.charAt(0).toLowerCase()}${role.slice(1)}` : role;
  const what = hit.kind === "client" ? (hit.status ? STATUS_WORD[hit.status] : "Client") : "Contact";
  if (!hit.deleted) return onMatter ?? what;
  // A deleted record is still a possible conflict; it's named as deleted so no one takes it for a live one.
  const deleted = `Deleted ${what.toLowerCase()}`;
  return onMatter ? `${deleted}, ${onMatter.charAt(0).toLowerCase()}${onMatter.slice(1)}` : deleted;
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
        {hit.alias ? <p className="truncate text-xs text-ink-2">Also known as {hit.alias}</p> : null}
        <p className={clsx("text-xs", opposed ? "font-medium text-warn" : "text-muted")}>
          {describe(hit)}
        </p>
      </div>
    </li>
  );
}
