"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { IconButton } from "@/components/ui";

type Rating = "up" | "down";

export const FEEDBACK_FAILED_COPY = "Your feedback couldn't be saved. Please try again.";

/**
 * Thumbs up or down on one stored answer (`POST /api/chats/<id>/feedback`). Kept per firm behind the walls;
 * not eval data until go-live and the firm's opt-in. The route's own words say whether it was saved.
 */
export function AnswerFeedback({ chatId, messageId }: { chatId: string; messageId: string }) {
  const [rated, setRated] = useState<Rating | null>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  async function rate(rating: Rating) {
    if (busy) return;
    setBusy(true);
    setLine(null);
    try {
      const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}/feedback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId, rating }),
      });
      const body = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      if (res.ok) {
        setRated(rating);
        setLine(body?.message ?? null);
      } else {
        setLine(body?.error ?? FEEDBACK_FAILED_COPY);
      }
    } catch {
      setLine(FEEDBACK_FAILED_COPY);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1" data-testid="answer-feedback">
      <IconButton
        label="Good answer"
        size="xs"
        aria-pressed={rated === "up"}
        disabled={busy}
        onClick={() => void rate("up")}
      >
        <ThumbsUp />
      </IconButton>
      <IconButton
        label="Bad answer"
        size="xs"
        aria-pressed={rated === "down"}
        disabled={busy}
        onClick={() => void rate("down")}
      >
        <ThumbsDown />
      </IconButton>
      <p aria-live="polite" className="ml-1 text-xs text-muted">
        {line}
      </p>
    </div>
  );
}
