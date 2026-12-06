import { CheckWorkspace } from "@/components/shell/check-workspace";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { UI_SCOPE } from "@/components/ui/scope";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "New check", robots: { index: false } };

/**
 * The chat-first experience (Phase A, Task U3), built here beside the current home page. Task U6 makes
 * it the home page and retires the old shell. Wrapped in UI_SCOPE: the new tokens apply only inside it.
 */
export default function NewCheckPage() {
  return (
    <div className={UI_SCOPE}>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <CheckWorkspace />
    </div>
  );
}
