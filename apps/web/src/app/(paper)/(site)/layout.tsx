import { Source_Serif_4 } from "next/font/google";

/**
 * The one phrase of a headline that's in the serif, fetched ahead so it never changes face in front of the reader. A
 * single weight: 20 KB, where the whole italic is 52 (it's named again here, after the root layout's, so it's the one used).
 */
const headline = Source_Serif_4({ variable: "--font-headline", subsets: ["latin"], style: "italic", weight: "400" });

/**
 * The public site: the landing page, and later the lawyer directory and its profiles (S1–S4). No app frame, light
 * only (`theme-light` holds the light palette whatever the device prefers), and a larger reading size than the app.
 *
 * A page that's the same for everyone says `ensureStatic = "navigation"`: it's built once and served as a file, to
 * people and to search engines alike, and the build stops if it ever starts to need the visitor's request. The
 * directory's pages read who's listed, so they don't say it.
 *
 * What a visitor types or presses before a page's scripts are here is kept, and done once they are: each page's frame
 * sees to it (KeepsEarly), as a page wakes after the layout around it.
 */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={`${headline.variable} theme-light min-h-dvh bg-paper text-[15px] text-ink [color-scheme:light]`}>
      {children}
    </div>
  );
}
