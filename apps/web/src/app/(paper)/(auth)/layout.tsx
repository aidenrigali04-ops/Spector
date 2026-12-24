import type { Viewport } from "next";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { SiteTheme } from "@/components/site/site-theme";

export const viewport: Viewport = { themeColor: "#ffffff" };

/**
 * Signing in sits away from the app frame, and each page draws its own split screen (AuthPage). Light only, like the
 * public site it's reached from (owner, 2026-12-23): `theme-light` holds the light palette whatever the device or the
 * choice saved in Settings says.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="theme-light bg-paper text-ink [color-scheme:light]">
      <SiteTheme />
      <KeepsEarly>{children}</KeepsEarly>
    </div>
  );
}
