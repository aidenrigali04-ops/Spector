import type { Metadata } from "next";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { DemoShell } from "@/components/try/shell";

export const metadata: Metadata = {
  title: { absolute: "Try Spector in a sample law firm" },
  description: "Look around a sample law firm in Spector. No account needed.",
  robots: { index: false },
};

/**
 * The demo workspace (S8): open to anyone, with no account. Its sample firm is built in the browser and kept in the
 * tab, so these pages read nothing from the server and send nothing to it.
 */
export default function TryLayout({ children }: LayoutProps<"/try">) {
  return (
    <KeepsEarly>
      <DemoShell>{children}</DemoShell>
    </KeepsEarly>
  );
}
