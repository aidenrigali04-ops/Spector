import type { Metadata } from "next";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MessageScreen } from "@/components/shell/page-frame";
import { membersOnly } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Check not found" };

/** `/checks/<id>` for a check this computer's store doesn't have. */
export default function CheckNotFound() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(
        <MessageScreen title="This check wasn't found" line="Checks are kept on the computer that ran them." nav={navFeatures(process.env)} history />,
      )}
    </>
  );
}
