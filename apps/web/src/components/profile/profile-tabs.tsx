import Link from "next/link";
import { Suspense } from "react";
import { newRequestCount } from "@/server/directory";

/** Your profile, the requests it brings in, and ways to send people to it. */
export function ProfileTabs({ current }: { current: "profile" | "requests" | "share" }) {
  const tabs = [
    { id: "profile", href: "/settings/profile", label: "Profile" },
    { id: "requests", href: "/settings/profile/requests", label: "Requests" },
    { id: "share", href: "/settings/profile/share", label: "Share" },
  ];
  return (
    <nav aria-label="Your profile views" className="mb-5 border-b border-line">
      <ul className="-mb-px flex gap-5">
        {tabs.map((t) => (
          <li key={t.id}>
            <Link
              href={t.href}
              aria-current={t.id === current ? "page" : undefined}
              className={`inline-flex h-10 items-center gap-1.5 border-b-2 text-sm font-medium transition-colors duration-[var(--dur-fast)] ${t.id === current ? "border-cta text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {t.label}
              {t.id === "requests" ? (
                <Suspense fallback={null}>
                  <NewCount />
                </Suspense>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

async function NewCount() {
  const n = await newRequestCount();
  return n > 0 ? <span className="rounded-md bg-cta-soft px-1.5 py-0.5 text-xs text-cta-ink">{n} new</span> : null;
}
