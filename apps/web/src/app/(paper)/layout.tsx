import type { Metadata, Viewport } from "next";
import { Caveat, Dancing_Script, Great_Vibes, Instrument_Sans, Source_Serif_4 } from "next/font/google";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import { tabTitle } from "@/lib/title";
import "./globals.css";

/*
 * Instrument Sans for the interface: crisp and slightly narrow, so dense legal screens fit more on
 * a line, with clean tabular figures for money and dates. Chosen over Inter, Geist, Public Sans,
 * IBM Plex Sans, Plus Jakarta Sans, Schibsted Grotesk and Hanken Grotesk in a side-by-side test.
 * Weight axis only: nothing sets font-stretch, and the width axis roughly doubled the preloaded file on every page.
 */
const sans = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"] });

/*
 * Source Serif 4 for legal work product (documents, quotes, case names), so a contract reads like
 * one. Chosen over Literata, Spectral and Newsreader. Weight axis only: the optical-size axis
 * roughly doubled the two serif files (owner, 2026-12-22). Not preloaded: 100 KB fetched ahead of the
 * styles held up the first paint of every page, most of which show no document. It comes with the
 * first words set in it.
 */
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], preload: false });

/*
 * Its italic, a rule for each weight in use and one file for them all. Apart from the roman so that
 * the public site can fetch a smaller file for its headlines, one weight only ((site)/layout.tsx):
 * two rules for the same weight and the later one wins, where a rule for a range of weights and a
 * rule for one of them would leave the choice to the browser.
 */
const serifItalic = Source_Serif_4({ variable: "--font-source-serif-italic", subsets: ["latin"], style: "italic", weight: ["400", "500", "600", "700", "900"], preload: false });

/**
 * A typed signature, on an agreement and the page that signs it, in the hand the signer chose: script (the default),
 * formal or casual. Not preloaded: most pages never show one.
 */
const signature = Dancing_Script({ variable: "--font-dancing", subsets: ["latin"], weight: ["600"], preload: false });
const signatureFormal = Great_Vibes({ variable: "--font-great-vibes", subsets: ["latin"], weight: ["400"], preload: false });
const signatureCasual = Caveat({ variable: "--font-caveat", subsets: ["latin"], weight: ["600"], preload: false });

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
    <html lang="en" className={`${sans.variable} ${serif.variable} ${serifItalic.variable} ${signature.variable} ${signatureFormal.variable} ${signatureCasual.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-paper font-sans text-sm text-ink">{children}</body>
    </html>
  );
}
