import { ClipboardPaste, FileText } from "lucide-react";

/**
 * What the person sent, at the top of the conversation: "Pasted text · 412 words · Quick" or
 * "brief.pdf · Thorough". A quiet line on the right, like a sent message, so the answer has something to
 * answer.
 */
export function SentLine({ text, pasted = true }: { text: string; pasted?: boolean }) {
  const Icon = pasted ? ClipboardPaste : FileText;
  return (
    <p className="flex max-w-full items-center gap-2 self-end rounded-control bg-muted px-3 py-2 text-small">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">You sent: </span>
      <span className="min-w-0 truncate">{text}</span>
    </p>
  );
}
