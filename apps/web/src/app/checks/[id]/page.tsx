import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckScreen } from "@/components/shell/check-screen";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";

export const metadata: Metadata = { title: "Check" };

/** One check at its own address: a refresh reconnects to the same run; a finished one replays. */
export default function CheckPage({ params }: PageProps<"/checks/[id]">) {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={null}>
        <CheckScreen params={params} />
      </Suspense>
    </>
  );
}
