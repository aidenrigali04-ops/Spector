import type { Metadata, Viewport } from "next";
import { Dancing_Script, Instrument_Sans, Source_Serif_4 } from "next/font/google";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import { tabTitle } from "@/lib/title";
import "./globals.css";

/*
 * Instrument Sans for the interface: crisp and slightly narrow, so dense legal screens fit more on
 * a line, with clean tabular figures for money and dates. Chosen over Inter, Geist, Public Sans,
 * IBM Plex Sans, Plus Jakarta Sans, Schibsted Grotesk and Hanken Grotesk in a side-by-side test.
 */
const sans = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"], axes: ["wdth"] });

/*
 * Source Serif 4 for legal work product (documents, quotes, case names), so a contract reads like
 * one. Its optical sizes keep body text sturdy and headings refined. Chosen over Literata, Spectral
 * and Newsreader.
 */
const serif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

/** A typed signature, on an agreement and the page that signs it. Not preloaded: most pages never show one. */
const signature = Dancing_Script({ variable: "--font-dancing", subsets: ["latin"], weight: ["600"], preload: false });

export const metadata: Metadata = {
  title: { default: "Spector", template: tabTitle("%s") },
  description: "The AI workspace for law firms: ask, draft and review in one chat, with your clients' work beside it.",
};

export const viewport: Viewport = {
  // The desk, in each theme (globals.css --desk).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f4f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1115" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The boot script adds the stored theme's class before the first paint, so React's render differs from the DOM.
    <html lang="en" className={`${sans.variable} ${serif.variable} ${signature.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-paper font-sans text-sm text-ink">{children}</body>
    </html>
  );
}
