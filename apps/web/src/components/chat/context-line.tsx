/**
 * What the next answer may read, under the composer's chips: "Reads brief.pdf · Bellhaven contract dispute
 * fact sheet · 1 filed check", or "Reads only this chat." when nothing is attached.
 */
export interface ChatReads {
  /** The document sent with the next question. */
  document: string | null;
  /** The chat's matter: its fact sheet and filed checks are read. */
  matter: string | null;
  /** Filed checks on the matter that this member may read. */
  filedChecks: number;
}

export const READS_NOTHING_COPY = "Reads only this chat.";

export function contextLineText({ document, matter, filedChecks }: ChatReads): string {
  const parts = [
    document,
    matter ? `${matter} fact sheet` : null,
    filedChecks > 0 ? `${filedChecks} filed ${filedChecks === 1 ? "check" : "checks"}` : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length ? `Reads ${parts.join(" · ")}` : READS_NOTHING_COPY;
}

export function ContextLine(props: ChatReads) {
  return (
    <p data-testid="context-line" className="truncate px-1 text-caption text-muted-foreground">
      {contextLineText(props)}
    </p>
  );
}
