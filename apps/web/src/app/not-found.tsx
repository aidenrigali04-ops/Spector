import type { Metadata } from "next";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MessageScreen } from "@/components/shell/page-frame";
import { membersOnly } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Page not found" };

/** Any address that isn't a page. */
export default function NotFound() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(<MessageScreen title="Page not found" line="This page doesn't exist." nav={navFeatures(process.env)} />)}
    </>
  );
}
