"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = [
  { href: "/settings/firm", label: "Firm" },
  { href: "/settings/members", label: "Team" },
  { href: "/settings/properties", label: "Properties" },
  { href: "/settings/layouts", label: "Record layouts" },
  { href: "/settings/ai", label: "AI work log" },
  { href: "/settings/audit", label: "Audit log" },
  { href: "/settings/answers", label: "Answer preferences" },
  { href: "/settings/notifications", label: "Notifications" },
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
          aria-current={pathname === s.href ? "page" : undefined}
          className="rounded-md px-2 py-1.5 text-sm whitespace-nowrap text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink aria-[current=page]:bg-surface-strong aria-[current=page]:font-medium aria-[current=page]:text-ink"
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
