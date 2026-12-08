import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

export const NEW_SESSION_PROMPT = "Paste a brief or add a file to check its citations.";

export interface ChatColumnProps {
  /** The composer (U4). Centred under the prompt in a new session, docked at the bottom once a conversation exists. */
  composer: ReactNode;
  /** The conversation: the document, the run's progress and its results (U5). */
  children?: ReactNode;
  /** A new session: no conversation yet. Shows `prompt` with the composer centred. */
  empty: boolean;
  /** The one line over the centred composer. */
  prompt?: string;
  /** Replaces `prompt` with richer first-run content (greeting, mark and line). */
  intro?: ReactNode;
  /**
   * The stored session hasn't been read yet (server render and hydration). Renders a blank column for
   * that one frame, so a refresh during a run never flashes the first-run screen.
   */
  pending?: boolean;
  /** Under the composer: start errors, hints. Announced politely. */
  notice?: ReactNode;
  className?: string;
}

/**
 * The chat column: about 760px wide, centred in the space beside the sidebar and the preview. The
 * composer keeps its place in the tree in both layouts, so it never remounts (or loses focus) when the
 * first check starts.
 */
export function ChatColumn({
  composer,
  children,
  empty,
  prompt = NEW_SESSION_PROMPT,
  intro,
  pending = false,
  notice,
  className,
}: ChatColumnProps) {
  if (pending) return <div aria-busy="true" className={cn("min-h-0 flex-1", className)} />;
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div
        className={cn(
          "flex min-h-0 flex-col items-center px-4 md:px-6",
          empty ? "flex-1 justify-end pt-12 pb-8" : "flex-1 overflow-y-auto",
        )}
      >
        <div className={cn("flex w-full max-w-[760px] flex-col", empty ? "" : "gap-6 py-6")}>
          {empty && intro ? (
            intro
          ) : empty ? (
            <p className="text-center text-lg font-medium tracking-headline text-balance">
              {prompt}
            </p>
          ) : (
            children
          )}
        </div>
      </div>
      <div
        className={cn(
          "flex flex-col items-center px-4 md:px-6",
          empty ? "flex-1 justify-start pb-16" : "pt-2 pb-4",
        )}
      >
        <div className="flex w-full max-w-[760px] flex-col gap-2">
          {composer}
          <div aria-live="polite" className="min-h-6 max-w-prose text-sm">
            {notice}
          </div>
        </div>
      </div>
    </div>
  );
}
