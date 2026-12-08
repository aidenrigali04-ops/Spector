import { QuoteDiff } from "@/components/check-list";
import { CitationChip } from "@/components/citation-chip";
import { PRODUCT_NAMES, ProductLogo, SpectorMark, SpectorWordmark, type Product } from "@/components/brand/logos";
import { RunPanel } from "@/components/run-panel";
import { BADGE_DESCRIPTIONS, TrustBadge } from "@/components/trust-badge";
import { VerificationStrip } from "@/components/verification-strip";
import { sampleRunEvents } from "@/lib/sample-run";
import { Badge, reduceRun } from "@spector/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { isProductionDeployment } from "@/lib/checks-server";
import { designGalleryOpen } from "@/lib/internal-pages";
import { currentMember } from "@/lib/member";
import { ComponentGallery } from "./demo";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const PRODUCTS: Product[] = [
  "clients",
  "matters",
  "docs",
  "agreements",
  "invoices",
  "calendar",
  "meetings",
  "messages",
  "mail",
  "verify",
  "agents",
  "tables",
  "templates",
];

/** Color tokens, grouped by job. Contrast is against white unless the note says otherwise. */
const COLORS: Array<{ group: string; note: string; tokens: Array<{ name: string; hex: string; use: string; ratio?: string }> }> = [
  {
    group: "Paper and desk",
    note: "The work sits on white paper. The desk around it is a cool grey.",
    tokens: [
      { name: "paper", hex: "#ffffff", use: "Panels, documents" },
      { name: "desk", hex: "#f3f4f7", use: "Rail, gutters" },
      { name: "surface", hex: "#f4f6f8", use: "Hover, your messages" },
      { name: "surface-strong", hex: "#eaedf1", use: "Pressed, selected" },
    ],
  },
  {
    group: "Ink",
    note: "A deep blue-black, only ever for words and icons.",
    tokens: [
      { name: "ink", hex: "#0e1422", use: "Text", ratio: "18.4" },
      { name: "ink-2", hex: "#3d4656", use: "Secondary text", ratio: "9.5" },
      { name: "muted", hex: "#646d7c", use: "Metadata, hints", ratio: "5.2" },
      { name: "icon", hex: "#737c8a", use: "Idle icons", ratio: "4.2" },
    ],
  },
  {
    group: "Signature blue",
    note: "Blue means do this: the primary action, the selection, links and focus.",
    tokens: [
      { name: "cta", hex: "#2457f5", use: "Primary actions", ratio: "5.6" },
      { name: "cta-hover", hex: "#1e4ae0", use: "Hover" },
      { name: "cta-ink", hex: "#1d47d1", use: "Blue text", ratio: "7.3" },
      { name: "cta-soft", hex: "#eef3ff", use: "Selected rows" },
    ],
  },
  {
    group: "Status",
    note: "Reserved for meaning. Always paired with a word.",
    tokens: [
      { name: "ok", hex: "#12763a", use: "Verified, paid", ratio: "5.7" },
      { name: "warn", hex: "#8a5300", use: "Needs review", ratio: "6.3" },
      { name: "danger", hex: "#c41d3a", use: "Not found, overdue", ratio: "5.9" },
      { name: "faint", hex: "#8a92a0", use: "Placeholders" },
    ],
  },
];

const LOGO_TONES = [
  { name: "logo-deep", hex: "#1a3fd1" },
  { name: "logo-base", hex: "#2457f5" },
  { name: "logo-mid", hex: "#5b83ff" },
  { name: "logo-light", hex: "#a8c0ff" },
  { name: "logo-pale", hex: "#dbe5ff" },
];

const TYPE = [
  { token: "3xl", size: "34/40", sample: "Where should we start, Rachel?", className: "text-3xl font-semibold" },
  { token: "2xl", size: "26/32", sample: "Good morning, Rachel", className: "text-2xl font-semibold" },
  { token: "xl", size: "21/28", sample: "Two-step verification", className: "text-xl font-semibold" },
  { token: "lg", size: "17/24", sample: "Acme Corp v. Brightline Logistics", className: "text-lg font-semibold" },
  { token: "md", size: "15/26", sample: "Probably, if two years and 15 miles match where Dr. Jones drew patients from.", className: "text-md" },
  { token: "base", size: "14/22", sample: "Search clients, matters and documents", className: "text-base" },
  { token: "sm", size: "13/20", sample: "INV-1029 Acme Corp, $3,900.00, 45 days overdue", className: "text-sm tabular-nums" },
  { token: "xs", size: "12/16", sample: "Edited 4 minutes ago by Marcus Ortiz", className: "text-xs text-muted" },
];

const RADII = [
  { name: "xs", px: 2, use: "Marks, kbd" },
  { name: "sm", px: 3, use: "Chips, rail items" },
  { name: "md", px: 4, use: "Buttons, fields" },
  { name: "lg", px: 6, use: "Panels, menus, dialogs" },
];

const SHADOWS = [
  { name: "xs", use: "Paper on the desk", className: "shadow-xs border border-line" },
  { name: "raise", use: "The composer", className: "shadow-raise border border-line" },
  { name: "float", use: "Menus, popovers, tooltips", className: "shadow-float" },
  { name: "modal", use: "Dialogs, sheets, the palette", className: "shadow-modal" },
];

/** The team's gallery: open outside production; in production, for a firm's owner or admin only (`designGalleryOpen`). */
export default function DesignPage() {
  if (!isProductionDeployment(process.env)) return <DesignGallery />;
  return (
    <Suspense fallback={null}>
      <AdminsOnly />
    </Suspense>
  );
}

/** Who is signed in is known at request time only. */
async function AdminsOnly() {
  await connection();
  if (!designGalleryOpen(process.env, await currentMember())) notFound();
  return <DesignGallery />;
}

/** The team's reference: every token, logo and component, in every state. Spector is light mode only. */
function DesignGallery() {
  const events = sampleRunEvents();
  const run = reduceRun(events);
  const cite = (id: string) => run.citations.find((c) => c.id === id)!;

  return (
    <div className="min-h-dvh bg-desk">
      <main className="mx-auto flex max-w-5xl flex-col gap-16 px-6 py-14">
        <header className="flex flex-col gap-4">
          <SpectorWordmark size={28} />
          <div>
            <h1 className="text-3xl font-semibold">Design system</h1>
            <p className="mt-2 max-w-2xl text-md text-ink-2">
              Ink and paper. The work sits on white paper on a quiet desk, ink is only ever for words, and one signature blue
              marks what to do next. Corners stay sharp, between 2 and 6 pixels. Shadows mean something floats.
            </p>
          </div>
        </header>

        <Section title="Product logos" note="Every product has a logo, drawn as a family: one 24px grid, five blues, a silhouette you can tell apart at 16px without the label.">
          <div className="paper grid grid-cols-2 gap-px overflow-hidden bg-line sm:grid-cols-7">
            <figure className="flex flex-col items-center gap-3 bg-paper px-3 py-6">
              <SpectorMark size={48} />
              <figcaption className="text-sm font-medium">Spector</figcaption>
            </figure>
            {PRODUCTS.map((p) => (
              <figure key={p} className="flex flex-col items-center gap-3 bg-paper px-3 py-6">
                <ProductLogo product={p} size={48} />
                <figcaption className="text-sm font-medium">{PRODUCT_NAMES[p]}</figcaption>
              </figure>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="paper flex flex-col gap-3 p-4">
              <p className="text-xs text-muted">At 24, 20 and 16 pixels</p>
              {[24, 20, 16].map((s) => (
                <div key={s} className="flex flex-wrap items-center gap-3">
                  <SpectorMark size={s} />
                  {PRODUCTS.map((p) => (
                    <ProductLogo key={p} product={p} size={s} />
                  ))}
                </div>
              ))}
            </div>
            <div className="flex w-56 flex-col gap-0.5 rounded-lg border border-line bg-desk p-2">
              <p className="px-2 pb-1.5 text-xs text-muted">In the rail</p>
              {(["clients", "matters", "docs", "calendar"] as const).map((p, i) => (
                <span
                  key={p}
                  className={
                    i === 1
                      ? "flex h-8 items-center gap-2.5 rounded-md bg-paper px-2 text-sm font-medium text-ink shadow-[0_0_0_1px_var(--line),0_1px_2px_rgb(14_20_34/0.05)]"
                      : "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-ink-2"
                  }
                >
                  <ProductLogo product={p} size={18} />
                  {PRODUCT_NAMES[p]}
                </span>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Color" note="Every text pair passes WCAG AA. Ratios are against white.">
          <div className="grid gap-6 lg:grid-cols-2">
            {COLORS.map((g) => (
              <div key={g.group} className="paper p-4">
                <p className="text-sm font-semibold">{g.group}</p>
                <p className="mt-0.5 text-xs text-muted">{g.note}</p>
                <ul className="mt-3 grid grid-cols-4 gap-2">
                  {g.tokens.map((t) => (
                    <li key={t.name} className="flex flex-col gap-1.5">
                      <span className="h-12 rounded-md border border-line" style={{ background: t.hex }} />
                      <span className="text-xs font-medium">{t.name}</span>
                      <span className="text-2xs text-muted tabular-nums">
                        {t.hex}
                        {t.ratio ? `, ${t.ratio}:1` : ""}
                      </span>
                      <span className="text-2xs text-muted">{t.use}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="paper flex items-center gap-4 p-4">
            <div className="flex-1">
              <p className="text-sm font-semibold">Logo family</p>
              <p className="mt-0.5 text-xs text-muted">The brand&apos;s blues, deepest to palest. Used only in logos and charts.</p>
            </div>
            <div className="flex overflow-hidden rounded-md border border-line">
              {LOGO_TONES.map((t) => (
                <span key={t.name} className="flex h-12 w-20 items-end p-1.5 text-2xs font-medium" style={{ background: t.hex, color: t.name.endsWith("light") || t.name.endsWith("pale") ? "#0e1422" : "#ffffff" }}>
                  {t.hex}
                </span>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Type" note="Instrument Sans for the interface: crisp, a little narrow, with clean tabular figures. Source Serif 4 for legal work product.">
          <div className="paper divide-y divide-line">
            {TYPE.map((t) => (
              <div key={t.token} className="grid grid-cols-[64px_56px_1fr] items-baseline gap-4 px-4 py-3">
                <span className="text-xs font-medium">{t.token}</span>
                <span className="text-xs text-muted tabular-nums">{t.size}</span>
                <span className={t.className}>{t.sample}</span>
              </div>
            ))}
          </div>
          <div className="paper px-10 py-8">
            <p className="text-center font-serif text-sm font-semibold tracking-[0.06em]">MUTUAL NONDISCLOSURE AGREEMENT</p>
            <p className="prose-legal mx-auto mt-4 max-w-[62ch]">
              <span className="font-semibold">6. Term.</span> This Agreement remains in effect for two (2) years from the Effective
              Date. Obligations for trade secrets continue for as long as the information remains a trade secret.{" "}
              <em>BDO Seidman v. Hirshberg</em>, 93 N.Y.2d 382, 389 (1999).
            </p>
          </div>
        </Section>

        <Section title="Shape, depth and motion" note="Hairlines separate things on one plane. A shadow means something floats above the page.">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="paper grid grid-cols-4 gap-3 p-4">
              {RADII.map((r) => (
                <div key={r.name} className="flex flex-col gap-1.5">
                  <span className="h-14 border border-cta-line bg-cta-soft" style={{ borderRadius: r.px }} />
                  <span className="text-xs font-medium">
                    {r.name}, {r.px}px
                  </span>
                  <span className="text-2xs text-muted">{r.use}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-3 rounded-lg border border-line bg-desk p-4">
              {SHADOWS.map((s) => (
                <div key={s.name} className="flex flex-col gap-1.5">
                  <span className={`h-14 rounded-lg bg-paper ${s.className}`} />
                  <span className="text-xs font-medium">{s.name}</span>
                  <span className="text-2xs text-muted">{s.use}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-sm text-ink-2">
            Motion is short and decelerating: 120ms for hover, 180ms for menus and dialogs, 260ms for panels. It answers what
            you did and never plays on its own. With reduced motion turned on, it stops.
          </p>
        </Section>

        <Section title="Components" note="The base set every screen is built from.">
          <ComponentGallery />
        </Section>

        <Section title="Citation checks" note="Trust badges are reserved for citation status: never decorative, always an icon and a word.">
          <ul className="paper divide-y divide-line">
            {Badge.options.map((b) => (
              <li key={b} className="flex items-start gap-3 p-4">
                <TrustBadge badge={b} asOf="Dec 4, 2026" />
                <span className="text-sm text-muted">{BADGE_DESCRIPTIONS[b].description}</span>
              </li>
            ))}
          </ul>
          <article className="paper flex flex-col gap-3 p-5">
            <VerificationStrip run={run} />
            <p className="prose-legal">
              A defendant owes a duty only to people within the zone of foreseeable risk <CitationChip citation={cite("palsgraf")} />.
              Your draft quotes Brown on segregated schools <CitationChip citation={cite("brown")} />, but one word differs from the
              opinion. Don&apos;t cite Roe as current law <CitationChip citation={cite("roe")} />.
            </p>
          </article>
          <QuoteDiff source="Separate educational facilities are inherently unequal." quoted="Separate educational facilities are always unequal." />
          <div className="paper h-[620px] overflow-hidden pt-4">
            <RunPanel events={events} />
          </div>
          <p className="thinking-shimmer text-sm font-medium">Verifying 7 citations…</p>
        </Section>
      </main>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <div className="border-t border-line-ink pt-5">
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">{note}</p>
      </div>
      {children}
    </section>
  );
}
