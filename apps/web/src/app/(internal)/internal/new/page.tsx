import { CheckWorkspace } from "@/components/shell/check-workspace";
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
      <CheckWorkspace />
    </div>
  );
}
