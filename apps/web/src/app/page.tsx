import { Suspense } from "react";
import { CheckWorkspace } from "@/components/shell/check-workspace";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { WithMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

/** The home page: the chat-first check workspace. Open to a visitor too (owner, 2026-12-06: the dashboard is free). */
export default function Home() {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={null}>
        <WithMember>
          <CheckWorkspace nav={navFeatures(process.env)} />
        </WithMember>
      </Suspense>
    </>
  );
}
