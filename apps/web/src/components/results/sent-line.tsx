import { cn } from "@/lib/cn";
import { ClipboardPaste, FileText } from "lucide-react";
import type { ReactNode } from "react";

/**
 * What the person sent, at the top of the conversation: "Pasted text · 412 words · Quick" or
 * "brief.pdf · Thorough". A quiet line on the right, like a sent message, so the answer has something to
 * answer. A question (`question`) wraps instead of being cut; `children`: its words, where some are drawn as names
 * (chat/sent-words.tsx).
 */
export function SentLine({
  text,
  pasted = true,
  question = false,
  children,
}: {
  text: string;
  pasted?: boolean;
  question?: boolean;
  children?: ReactNode;
}) {
  // A question is a plain bubble (no icon), at most 80% of the column, in the reading size; a sent document keeps
  // its file icon. Both sit right, on the quiet fill, with the composer's corners.
  const Icon = question ? null : pasted ? ClipboardPaste : FileText;
  return (
    <p
      className={cn(
        "flex items-center gap-2 self-end rounded-2xl bg-surface px-4 text-ink",
        question ? "max-w-[80%] py-3 text-md" : "max-w-full py-2 text-sm",
      )}
    >
      {Icon ? <Icon aria-hidden className="size-4 shrink-0 text-muted" /> : null}
      <span className="sr-only">You sent: </span>
      <span className={question ? "min-w-0 break-words whitespace-pre-wrap" : "min-w-0 truncate"}>
        {children ?? text}
      </span>
    </p>
  );
}
