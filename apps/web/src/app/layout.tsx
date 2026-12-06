import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

// The 2026 design system's typeface. Exposed as --font-jakarta and applied inside `.spector-ui`
// (globals.css); the old Ink & Glass screens keep Inter until Task U6 moves everything over.
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

// Serif only for source text (opinions, statutes) and exported briefs, so case text reads like a case.
const sourceSerif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Spector", template: "%s · Spector" },
  description: "The AI that checks the AI — and teaches you to think like a lawyer.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable} ${sourceSerif.variable} h-full antialiased`}>
      <body className="min-h-full bg-bg font-sans text-text">{children}</body>
    </html>
  );
}
