import type { Metadata } from "next";
import { AppShell } from "@/components/shell/app-shell";
import { MessageScreen } from "@/components/shell/page-frame";
import { withMember } from "@/components/shell/signed-in";
import { navFeatures } from "@/lib/checks-server";

export const metadata: Metadata = { title: "Page not found" };

/** Any address that isn't a page, in the shell's frame. */
export default function NotFound() {
  return (
    <AppShell>
      {withMember(
        <MessageScreen
          title="Page not found"
          line="This page doesn't exist."
          nav={navFeatures(process.env)}
        />,
      )}
    </AppShell>
  );
}
