import { Badge, StatusBadge } from "@/components/ui/badge";
import { CircleDashed, LoaderCircle } from "lucide-react";
import type { ResultStatus } from "./results";

/**
 * A citation's status as a badge: the five status words (word and icon), or "Checking" and "Not
 * finished" while a citation has no badge. A partly verified citation adds its note on a second line.
 */
export function ResultBadge({ status, withNote = false }: { status: ResultStatus; withNote?: boolean }) {
  const badge =
    status.kind === "pending" || status.kind === "unfinished" ? (
      <Badge variant="outline" className="pl-1.5 text-muted-foreground">
        {status.kind === "pending" ? (
          <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <CircleDashed aria-hidden className="size-3.5" />
        )}
        {status.word}
      </Badge>
    ) : (
      <StatusBadge status={status.kind} />
    );
  if (!withNote || !status.note) return badge;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {badge}
      <span className="text-caption text-muted-foreground">{status.note}</span>
    </span>
  );
}
