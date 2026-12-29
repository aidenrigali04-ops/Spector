import { Eye } from "lucide-react";
import type { ViewOnly } from "@/server/crm/view-only";

/** Across the top of a client or a matter somebody was given to look at: why nothing on it can be changed, and who to ask. */
export function ViewOnlyBanner({ object, ask }: { object: "client" | "matter" } & ViewOnly) {
  return (
    <section aria-label="View only" className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2.5 md:px-6">
      <Eye aria-hidden className="size-4 shrink-0 text-muted" />
      <p className="min-w-0 flex-1 text-sm text-ink">
        {`You can view this ${object}. Ask ${ask ?? "the firm's owner or an admin"} if you need to work on it.`}
      </p>
    </section>
  );
}
