import {
  RECIPIENT_COLORS,
  RECIPIENT_STATUS_LABELS,
  signedCount,
  type RecipientRole,
  type RecipientStatus,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { Check, Eye, X } from "lucide-react";
import { initialsOf } from "../ui";

/* Recipients as initials in their colour, each with a mark for where they stand: signed, viewed or declined. */

export interface RecipientLike {
  id: string;
  name: string;
  email: string;
  role: RecipientRole;
  status: RecipientStatus;
  color: number;
}

export function RecipientDot({ r, size = "md" }: { r: RecipientLike; size?: "sm" | "md" }) {
  const c = RECIPIENT_COLORS[r.color % RECIPIENT_COLORS.length]!;
  const Mark = r.status === "signed" || r.status === "approved" ? Check : r.status === "viewed" ? Eye : r.status === "declined" ? X : null;
  return (
    <span className="relative inline-flex">
      <span
        aria-hidden
        className={clsx(
          "inline-flex items-center justify-center rounded-full border-2 border-paper font-semibold select-none",
          size === "sm" ? "size-6 text-[10px]" : "size-7 text-[11px]",
        )}
        style={{ background: c.fill, color: c.ink }}
      >
        {initialsOf(r.name)}
      </span>
      {Mark ? (
        <span
          aria-hidden
          className={clsx(
            "absolute -right-0.5 -bottom-0.5 inline-flex size-3.5 items-center justify-center rounded-full border border-paper text-white [&_svg]:size-2.5",
            r.status === "declined" ? "bg-danger-fill" : r.status === "viewed" ? "bg-cta" : "bg-ok",
          )}
        >
          <Mark strokeWidth={3} />
        </span>
      ) : null}
    </span>
  );
}

/** The list's Recipients cell: up to four dots, then "+N", and "1 of 2 signed". */
export function RecipientStack({ recipients }: { recipients: RecipientLike[] }) {
  if (recipients.length === 0) return <span className="text-sm text-muted">No recipients</span>;
  const { signed, of } = signedCount(recipients);
  const shown = recipients.slice(0, 4);
  const label = recipients.map((r) => `${r.name}: ${RECIPIENT_STATUS_LABELS[r.status]}`).join(", ");
  return (
    <span className="flex items-center gap-2" aria-label={label} title={label}>
      <span className="flex -space-x-1.5">
        {shown.map((r) => (
          <RecipientDot key={r.id} r={r} size="sm" />
        ))}
        {recipients.length > shown.length ? (
          <span className="inline-flex size-6 items-center justify-center rounded-full border-2 border-paper bg-surface text-[10px] font-semibold text-muted">
            +{recipients.length - shown.length}
          </span>
        ) : null}
      </span>
      {of > 0 ? (
        <span className="text-xs whitespace-nowrap text-muted tabular-nums">
          {signed} of {of} signed
        </span>
      ) : null}
    </span>
  );
}
