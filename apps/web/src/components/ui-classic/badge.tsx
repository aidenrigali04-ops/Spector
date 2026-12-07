import { cn } from "@/lib/cn";
import { CircleCheck, CircleDashed, EqualNot, SearchX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

export type BadgeVariant = "default" | "secondary" | "outline";

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: "bg-primary text-primary-foreground",
  secondary: "bg-secondary text-secondary-foreground",
  outline: "border border-border text-foreground",
};

/** 24px high: a 20px line and 2px above and below (geometry). Status pills, sample or real, all use it. */
const BADGE_BASE = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption leading-5 font-medium whitespace-nowrap";

/** A small non-interactive label, e.g. the mode a run used. Not for citation status: use StatusBadge. */
export function Badge({ variant = "secondary", className, ...props }: ComponentProps<"span"> & { variant?: BadgeVariant }) {
  return <span className={cn(BADGE_BASE, BADGE_VARIANTS[variant], className)} {...props} />;
}

/** The five citation statuses, in the order they are listed everywhere. */
export const STATUS_KINDS = ["verified", "review", "not_found", "mismatch", "unchecked"] as const;
export type StatusKind = (typeof STATUS_KINDS)[number];

/**
 * Word, icon and colour for each status: the same on every surface (constraints, "Status words and
 * colours"). Core badge `verified` → verified; `caution` → review; `unverified` → not_found when the
 * existence check failed, otherwise mismatch; `out_of_coverage` → unchecked. Not found and Mismatch
 * share red, so they differ by word and icon.
 */
/** `text`: the status colour for words and icons on the page (e.g. the run card's count per result). */
export const STATUS_UI: Record<StatusKind, { label: string; Icon: LucideIcon; tone: string; dot: string; text: string }> = {
  verified: {
    label: "Verified",
    Icon: CircleCheck,
    tone: "bg-status-verified-bg text-status-verified-fg",
    dot: "bg-status-verified",
    text: "text-status-verified-fg",
  },
  review: {
    label: "Needs review",
    Icon: TriangleAlert,
    tone: "bg-status-review-bg text-status-review-fg",
    dot: "bg-status-review",
    text: "text-status-review-fg",
  },
  not_found: {
    label: "Not found",
    Icon: SearchX,
    tone: "bg-status-problem-bg text-status-problem-fg",
    dot: "bg-status-problem",
    text: "text-status-problem-fg",
  },
  mismatch: {
    label: "Mismatch",
    Icon: EqualNot,
    tone: "bg-status-problem-bg text-status-problem-fg",
    dot: "bg-status-problem",
    text: "text-status-problem-fg",
  },
  unchecked: {
    label: "Unchecked",
    Icon: CircleDashed,
    tone: "bg-status-unchecked-bg text-status-unchecked-fg",
    dot: "bg-status-unchecked",
    text: "text-status-unchecked-fg",
  },
};

export type StatusBadgeProps = Omit<ComponentProps<"span">, "children"> & {
  status: StatusKind;
  /** Extra words for screen readers only, e.g. why, read after the status word. */
  detail?: string;
};

/** A citation's status: icon and word, never colour alone. */
export function StatusBadge({ status, detail, className, ...props }: StatusBadgeProps) {
  const { label, Icon, tone } = STATUS_UI[status];
  return (
    <span className={cn(BADGE_BASE, "pl-1.5", tone, className)} data-status={status} {...props}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
      <span>{label}</span>
      {detail ? <span className="sr-only">: {detail}</span> : null}
    </span>
  );
}
