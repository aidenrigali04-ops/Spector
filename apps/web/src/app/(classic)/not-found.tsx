import type { Metadata } from "next";
import { MessageScreen } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Page not found" };

/** Any address that isn't a page. */
export default function NotFound() {
  return (
    <>
      {withMember(<MessageScreen title="Page not found" line="This page doesn't exist." nav={navFeatures(process.env)} />)}
    </>
  );
}
