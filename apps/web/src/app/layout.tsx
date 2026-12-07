import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Source_Serif_4 } from "next/font/google";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { NAV_FOLD_BOOT_SCRIPT } from "@/lib/nav-fold";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

// The interface typeface, for every screen. `--font-sans` (globals.css) points at it.
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

// The display serif: the first-run greeting only. It is also how source text (opinions, statutes) and
// exported briefs will read, so case text looks like a case.
const sourceSerif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Spector", template: "%s · Spector" },
  description: "The AI that checks the AI — and teaches you to think like a lawyer.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the boot scripts below may add `light` or `dark`, and `data-nav-folded`, to <html> before React hydrates.
    <html lang="en" className={`${jakarta.variable} ${sourceSerif.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Applies a chosen theme before the first paint, so it never draws in the other one and then switches. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {/* Marks which sidebar sections are folded, so they draw folded from the first frame (see globals.css). */}
        <script dangerouslySetInnerHTML={{ __html: NAV_FOLD_BOOT_SCRIPT }} />
        {/* Draws a saved collapsed sidebar rail at its narrow width from the first frame. Once, here: a script rendered inside a page is never run, and React warns, when the page is reached by a client navigation. */}
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-background font-sans text-foreground">{children}</body>
    </html>
  );
}
