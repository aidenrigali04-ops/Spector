import type { Metadata } from "next";
import { MatterNotFound } from "@/components/firm/matter-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { membersOnly } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "Matter not found" };

/** `/matters/<id>` for a matter that doesn't exist or that the member can't read: the same page for both. */
export default function MatterNotFoundPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(<MatterNotFound />, "Matters")}
    </>
  );
}
