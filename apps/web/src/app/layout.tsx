import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Source_Serif_4 } from "next/font/google";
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
    // suppressHydrationWarning: the boot script below may add `light` or `dark` to <html> before React hydrates.
    <html lang="en" className={`${jakarta.variable} ${sourceSerif.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Applies a chosen theme before the first paint, so it never draws in the other one and then switches. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-background font-sans text-foreground">{children}</body>
    </html>
  );
}
