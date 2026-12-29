"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect } from "react";

export const SECTIONS = [
  { href: "/settings/firm", label: "Firm" },
  { href: "/settings/brand", label: "Brand" },
  { href: "/settings/members", label: "Team" },
  { href: "/settings/access", label: "Access" },
  { href: "/settings/profile", label: "Your profile" },
  { href: "/settings/cover", label: "Cover" },
  { href: "/settings/properties", label: "Properties" },
  { href: "/settings/layouts", label: "Record layouts" },
  { href: "/settings/messages", label: "Messages" },
  { href: "/settings/invoicing", label: "Invoicing" },
  { href: "/settings/ai", label: "AI work log" },
  { href: "/settings/audit", label: "Audit log" },
  { href: "/settings/answers", label: "Answer preferences" },
  { href: "/settings/notifications", label: "Notifications" },
  { href: "/settings/assistants", label: "Assistants" },
] as const;

/** The sections with the current one marked. The address is read here, inside its own boundary. */
export function SettingsNav() {
  return <SettingsNavList pathname={usePathname()} />;
}

/** The sections; `pathname` null draws them unmarked, the same size, until the address is known. */
export function SettingsNavList({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Settings"
      className="mt-2 flex flex-col gap-px max-md:flex-row max-md:gap-1 max-md:overflow-x-auto"
    >
      {SECTIONS.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          aria-current={sectionAt(pathname) === s.href ? "page" : undefined}
          className="rounded-md px-2 py-1.5 text-sm whitespace-nowrap text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink aria-[current=page]:bg-surface-strong aria-[current=page]:font-medium aria-[current=page]:text-ink"
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** The section an address is in (its own page or one under it), or null outside Settings. */
export function sectionAt(pathname: string | null): string | null {
  if (pathname === null) return null;
  return SECTIONS.find((s) => pathname === s.href || pathname.startsWith(`${s.href}/`))?.href ?? null;
}

/** The id of Settings' own scroller (layout.tsx writes the same literal: a server file reads no constant from here). */
export const SETTINGS_SCROLLER = "settings-scroll";

/**
 * Each section opens at its top. The layout and its scroller stay mounted from section to section, so without this
 * a section opened where the last one was scrolled to (a long audit log's offset, say), then jumped when the
 * router scrolled the new section into view. Reads the address, so it sits in its own boundary (layout.tsx).
 */
export function SettingsScrollReset() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const scroller = document.getElementById(SETTINGS_SCROLLER);
    if (scroller) scroller.scrollTop = 0;
  }, [pathname]);
  return null;
}
