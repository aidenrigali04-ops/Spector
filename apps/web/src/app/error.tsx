"use client";

import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MessageScreen } from "@/components/shell/page-frame";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";

/**
 * A page that threw. Never the error's message (it can hold details); the digest, when there is one, so
 * the server log can be found. "Try again" re-renders the page: `retry` re-fetches it where Next gives it,
 * else `reset`. The server's features aren't known here, so the sidebar shows the placements only.
 */
export default function ErrorScreen({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : undefined;
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <MessageScreen
        title="Something went wrong"
        line="This page couldn't be shown."
        reference={digest}
        actions={
          <Button variant="primary" size="lg" className="px-4 text-small" onClick={() => (retry ?? reset)?.()}>
            <RotateCcw aria-hidden />
            Try again
          </Button>
        }
      />
    </>
  );
}
