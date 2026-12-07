import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { PageFrame } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Settings" };

/** Theme and default mode. Open to a visitor: it only uses this browser's storage. */
export default function Page() {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {withMember(
        <PageFrame title="Settings" nav={navFeatures(process.env)}>
          <SettingsForm />
        </PageFrame>,
      )}
    </>
  );
}
