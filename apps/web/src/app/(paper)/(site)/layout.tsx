/**
 * The public site: the landing page, and later the lawyer directory and its profiles (S1–S4). No app frame, light
 * only (`theme-light` holds the light palette whatever the device prefers), and a larger reading size than the app.
 */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return <div className="theme-light min-h-dvh bg-paper text-[15px] text-ink [color-scheme:light]">{children}</div>;
}
