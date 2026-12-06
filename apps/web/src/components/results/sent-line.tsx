import { ClipboardPaste, FileText, MessageSquare } from "lucide-react";

/**
 * What the person sent, at the top of the conversation: "Pasted text · 412 words · Quick" or
 * "brief.pdf · Thorough". A quiet line on the right, like a sent message, so the answer has something to
 * answer. A question (`question`) wraps instead of being cut.
 */
export function SentLine({ text, pasted = true, question = false }: { text: string; pasted?: boolean; question?: boolean }) {
  const Icon = question ? MessageSquare : pasted ? ClipboardPaste : FileText;
  return (
    <p className="flex max-w-full items-center gap-2 self-end rounded-control bg-muted px-3 py-2 text-small">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">You sent: </span>
      <span className={question ? "min-w-0 break-words whitespace-pre-wrap" : "min-w-0 truncate"}>{text}</span>
    </p>
  );
}
