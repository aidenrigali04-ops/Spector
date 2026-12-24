import { clsx } from "clsx";

/*
 * The public site's buttons. All share the hero's corners. Below the hero: flat blue for action, white for the
 * second choice and on blue. `white` and `glass` belong to the sky.
 */
const BASE =
  "inline-flex items-center justify-center gap-2 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

const LOOK = {
  primary: "site-blue h-11 rounded-md px-6 text-white focus-visible:outline-cta",
  secondary: "site-lift h-11 rounded-md bg-paper px-6 text-cta-ink hover:bg-[#f8faff] focus-visible:outline-cta",
  onBlue: "h-11 rounded-md bg-white px-6 text-ink shadow-[0_1px_2px_rgb(8_20_80/0.25),0_10px_24px_-10px_rgb(8_20_80/0.55)] hover:bg-[#f3f6ff] focus-visible:outline-white",
  white: "h-12 rounded-md bg-white px-6 text-ink [text-shadow:none] shadow-[0_1px_2px_rgb(0_0_0/0.12),0_8px_24px_-8px_rgb(10_30_90/0.45)] hover:bg-white/90 focus-visible:outline-white",
  glass: "h-12 rounded-md border px-6 border-white/45 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 focus-visible:outline-white",
} as const;

export function siteButton(look: keyof typeof LOOK, className?: string) {
  return clsx(BASE, LOOK[look], className);
}
