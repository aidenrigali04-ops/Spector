import { CheckWorkspace } from "@/components/shell/check-workspace";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";

/** The home page: the chat-first check workspace. */
export default function Home() {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <CheckWorkspace />
    </>
  );
}
