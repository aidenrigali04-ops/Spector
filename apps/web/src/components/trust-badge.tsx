import type { Badge } from "@specter/core";
import { ShieldAlert, ShieldCheck, ShieldQuestionMark, ShieldX, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";

/**
 * The trust badge shown on every authority. Never color alone: icon + word, so it reads in
 * grayscale print and for color-blind users (PLAN.md §4, product doc "Trust colors").
 */
export const BADGE_UI: Record<
  Badge,
  { label: string; Icon: LucideIcon; className: string; text: string; dot: string; description: string }
> = {
  verified: {
    label: "Verified",
    Icon: ShieldCheck,
    className: "bg-trust-verified-bg text-trust-verified",
    text: "text-trust-verified",
    dot: "bg-trust-verified",
    description: "Every check passed. No negative treatment found in Specter's sources.",
  },
  caution: {
    label: "Check",
    Icon: ShieldAlert,
    className: "bg-trust-caution-bg text-trust-caution",
    text: "text-trust-caution",
    dot: "bg-trust-caution",
    description: "Found, but limited: negative treatment, partial support, or the reviewers were not certain.",
  },
  unverified: {
    label: "Problem",
    Icon: ShieldX,
    className: "bg-trust-unverified-bg text-trust-unverified",
    text: "text-trust-unverified",
    dot: "bg-trust-unverified",
    description: "Could not be verified, or a check failed (fake case, misquote, or unsupported claim).",
  },
  out_of_coverage: {
    label: "Not covered",
    Icon: ShieldQuestionMark,
    className: "bg-trust-grey-bg text-trust-grey",
    text: "text-trust-grey",
    dot: "bg-trust-grey",
    description: "Outside Specter's verified coverage. This is not a finding that the authority is wrong.",
  },
};

export function TrustBadge({ badge, asOf, className }: { badge: Badge; asOf?: string; className?: string }) {
  const { label, Icon, className: tone, description } = BADGE_UI[badge];
  const title = badge === "verified" && asOf ? `${description} (as of ${asOf})` : description;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium leading-5",
        tone,
        className,
      )}
      title={title}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
      <span>{label}</span>
      <span className="sr-only">: {title}</span>
    </span>
  );
}

export const BADGE_DESCRIPTIONS = Object.fromEntries(
  Object.entries(BADGE_UI).map(([k, v]) => [k, { label: v.label, description: v.description }]),
) as Record<Badge, { label: string; description: string }>;
