import { Home } from "lucide-react";
import Link from "next/link";

/**
 * Messages' own narrow rail, Slack's in Spector's colors. Slice 1 has Home; DMs, Activity and Later join it when
 * their views land (Slices 3 and 4), never shown before they work. The app's rail collapses to icons beside it.
 */
export function MessagesRail() {
  return (
    <nav aria-label="Messages" className="hidden w-14 shrink-0 flex-col items-center gap-1 border-r border-line bg-desk py-3 md:flex">
      <Link
        href="/messages"
        aria-label="Home"
        className="flex flex-col items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-ink outline-none hover:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-8 items-center justify-center rounded-md bg-cta-soft text-cta-ink">
          <Home aria-hidden className="size-4" />
        </span>
        Home
      </Link>
    </nav>
  );
}
