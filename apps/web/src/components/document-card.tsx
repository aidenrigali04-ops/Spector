import type { RunView } from "@spector/core";
import { ClipboardPaste, FileText } from "lucide-react";
import { VerificationStrip } from "./verification-strip";

/**
 * The document being checked, in the conversation column (spec §6.6): its name, size and how many
 * citations have been found, with the verification strip that opens the panel.
 */
export function DocumentCard({
  name,
  size,
  pasted,
  view,
  settled,
  onOpen,
}: {
  name: string;
  size: string;
  pasted: boolean;
  view: RunView;
  /** The run is over without finishing. */
  settled: boolean;
  onOpen: () => void;
}) {
  const found = view.citations.length;
  const running = view.status !== "done" && view.status !== "failed" && !settled;
  const Icon = pasted ? ClipboardPaste : FileText;
  return (
    <article aria-label={name} className="w-full rounded-[20px] border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2">
          <Icon aria-hidden className="size-5 text-muted" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-medium">{name}</h2>
          <p className="text-sm text-muted">
            {size}
            {" · "}
            {found > 0 ? (
              `${found} ${found === 1 ? "citation" : "citations"} found`
            ) : running ? (
              <span className="thinking-shimmer">Finding citations…</span>
            ) : view.status === "done" ? (
              "No citations found"
            ) : (
              "No citations found before the check stopped"
            )}
          </p>
        </div>
      </div>
      {found > 0 ? (
        <div className="mt-3 border-t border-border pt-2">
          <VerificationStrip run={view} onOpen={onOpen} settled={settled} />
        </div>
      ) : null}
    </article>
  );
}
