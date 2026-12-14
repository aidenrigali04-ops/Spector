import { STATUS_INFO, type AgreementStatus } from "@spector/core/agreements";
import { clsx } from "clsx";
import { Ban, CircleCheck, CircleX, Clock, Eye, FilePen, Send, type LucideIcon } from "lucide-react";

/* An agreement's status as PandaDoc shows it: a word, an icon and a colour, never colour alone. */

export const STATUS_ICON: Record<AgreementStatus, LucideIcon> = {
  draft: FilePen,
  sent: Send,
  viewed: Eye,
  completed: CircleCheck,
  declined: CircleX,
  expired: Clock,
  voided: Ban,
};

const TONE = {
  neutral: "bg-surface text-ink-2",
  blue: "bg-cta-soft text-cta-ink",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  muted: "bg-surface text-muted",
} as const;

export function StatusPill({ status, className }: { status: AgreementStatus; className?: string }) {
  const info = STATUS_INFO[status];
  const Icon = STATUS_ICON[status];
  return (
    <span
      title={info.hint}
      className={clsx(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap [&_svg]:size-3.5",
        TONE[info.tone],
        className,
      )}
    >
      <Icon aria-hidden />
      {info.label}
    </span>
  );
}
