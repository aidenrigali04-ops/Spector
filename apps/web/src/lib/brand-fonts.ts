import { EB_Garamond, IBM_Plex_Sans, Inter, Libre_Baskerville } from "next/font/google";

/*
 * The brand kit's fonts beyond the interface's own two (Instrument Sans and Source Serif 4, set on <html> by the
 * paper layout). Each defines the CSS variable @spector/core's BRAND_FONTS names, on whatever element carries
 * BRAND_FONT_VARIABLES: a preview, or the font choices. Not preloaded: only Settings → Brand (and, later, a firm's
 * portal) draws them.
 */
const inter = Inter({ variable: "--font-brand-inter", subsets: ["latin"], preload: false, display: "swap" });
const plex = IBM_Plex_Sans({ variable: "--font-brand-plex", subsets: ["latin"], preload: false, display: "swap" });
const baskerville = Libre_Baskerville({ variable: "--font-brand-baskerville", subsets: ["latin"], preload: false, display: "swap" });
const garamond = EB_Garamond({ variable: "--font-brand-garamond", subsets: ["latin"], preload: false, display: "swap" });

export const BRAND_FONT_VARIABLES = [inter.variable, plex.variable, baskerville.variable, garamond.variable].join(" ");
