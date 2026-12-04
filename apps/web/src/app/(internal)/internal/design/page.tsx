import { CitationChip } from "@/components/citation-chip";
import { QuoteDiff } from "@/components/check-list";
import { RunPanel } from "@/components/run-panel";
import { BADGE_DESCRIPTIONS, TrustBadge } from "@/components/trust-badge";
import { VerificationStrip } from "@/components/verification-strip";
import { sampleRunEvents } from "@/lib/sample-run";
import { Badge, reduceRun } from "@spector/core";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const SWATCHES = ["bg", "surface", "surface-2", "text", "muted", "border", "accent"] as const;

/** Internal reference page for the team: tokens and trust badges in light and dark. */
export default function DesignPage() {
  const events = sampleRunEvents();
  const run = reduceRun(events);
  const cite = (id: string) => run.citations.find((c) => c.id === id)!;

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
        <h2 className="text-lg font-medium">Answer with verification (sample)</h2>
        <p className="text-sm text-muted">The strip comes first. Hover or focus a citation to see its checks.</p>
        <article className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <VerificationStrip run={run} />
          <p className="font-serif text-[17px] leading-7">
            A defendant owes a duty only to people within the zone of foreseeable risk{" "}
            <CitationChip citation={cite("palsgraf")} />. Your draft quotes Brown on segregated schools{" "}
            <CitationChip citation={cite("brown")} />, but one word differs from the opinion. Don&apos;t cite Roe as
            current law <CitationChip citation={cite("roe")} />.
          </p>
        </article>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Quote diff</h2>
        <QuoteDiff
          source="Separate educational facilities are inherently unequal."
          quoted="Separate educational facilities are always unequal."
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Live panel: sample run</h2>
        <p className="text-sm text-muted">Plays at real pace. Drag the timeline to look back; Replay restarts it.</p>
        <div className="h-[620px] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface pt-4">
          <RunPanel events={events} />
        </div>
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
