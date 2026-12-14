import type { GuestResponse } from "@spector/core";
import { Check, CircleQuestionMark, Clock, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** Each answer's mark beside a guest's name: a check, a cross, a question mark, a clock. */
const ANSWER: Record<GuestResponse, { icon: LucideIcon; className: string }> = {
  yes: { icon: Check, className: "bg-ok-soft text-ok-mark" },
  no: { icon: X, className: "bg-danger-soft text-danger-mark" },
  maybe: { icon: CircleQuestionMark, className: "bg-warn-soft text-warn-mark" },
  needs_action: { icon: Clock, className: "bg-surface-strong text-muted" },
};

/** A guest's answer as a small round mark. Hidden from screen readers: the name beside it says the answer in words. */
export function AnswerMark({ response, className }: { response: GuestResponse; className?: string }) {
  const mark = ANSWER[response];
  return (
    <span data-answer={response} aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full", mark.className, className)}>
      <mark.icon className="size-3" strokeWidth={2.5} />
    </span>
  );
}
