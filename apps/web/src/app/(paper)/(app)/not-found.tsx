import type { Metadata } from "next";
import { MessageScreen } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Page not found" };

/** An address in the app with nothing behind it for this person, inside the app's frame. */
export default function AppNotFound() {
  return withMember(<MessageScreen title="Page not found" line="This page doesn't exist." nav={navFeatures(process.env)} />);
}
