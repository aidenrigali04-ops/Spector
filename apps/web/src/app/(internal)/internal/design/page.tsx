import { BADGE_DESCRIPTIONS, TrustBadge } from "@/components/trust-badge";
import { Badge } from "@spector/core";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const SWATCHES = ["bg", "surface", "surface-2", "text", "muted", "border", "accent"] as const;

/** Internal reference page for the team: tokens and trust badges in light and dark. */
export default function DesignPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-10 px-6 py-12">
      <header>
        <h1 className="text-2xl font-semibold">Spector design system</h1>
        <p className="text-muted">Internal reference. Switch your OS theme to check dark mode.</p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Trust badges</h2>
        <p className="text-sm text-muted">Reserved for citation status. Never decorative. Always icon + word.</p>
        <ul className="flex flex-col gap-3">
          {Badge.options.map((b) => (
            <li key={b} className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
              <TrustBadge badge={b} asOf="Dec 4, 2026" />
              <span className="text-sm text-muted">{BADGE_DESCRIPTIONS[b].description}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Color tokens</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SWATCHES.map((s) => (
            <div key={s} className="overflow-hidden rounded-xl border border-border">
              <div className="h-14" style={{ background: `var(--${s})` }} />
              <p className="bg-surface px-2 py-1 text-xs">{s}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Type</h2>
        <p className="text-base">Inter for the interface — calm, legible, neutral.</p>
        <blockquote className="border-l-2 border-border pl-4 font-serif text-lg leading-relaxed">
          “The risk reasonably to be perceived defines the duty to be obeyed.”
          <footer className="mt-1 font-sans text-sm text-muted">
            Palsgraf v. Long Island R.R. Co., 248 N.Y. 339, 344 (1928) <TrustBadge badge="verified" />
          </footer>
        </blockquote>
        <p className="thinking-shimmer text-sm font-medium">Verifying 7 citations…</p>
      </section>
    </main>
  );
}
