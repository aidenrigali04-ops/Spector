import { brandTheme, type BrandKit } from "@spector/core";
import type { CSSProperties, ReactNode } from "react";
import { BRAND_FONT_VARIABLES } from "@/lib/brand-fonts";

/*
 * What a client will see in the firm's brand (Phase 1, Slice 2): the portal's home, an email and an invoice. Each
 * surface is styled only through brandTheme()'s variables, as the portal will be, so spacing, radius, layout and
 * status colours stay Spector's whatever the brand. Colours here are fixed light values, not the app's theme
 * tokens: a client's portal looks the same whether the lawyer's app is light or dark. Nothing in a preview is a
 * control; its buttons and links are pictures of them. Every name and amount is invented.
 */

export type PreviewKind = "portal" | "email" | "invoice";
export const PREVIEW_LABELS: Record<PreviewKind, string> = { portal: "Portal", email: "Email", invoice: "Invoice" };

const INK = "text-[#161a24]";
const MUTED = "text-[#5d6575]";
const LINE = "border-[#e3e6ec]";

export function BrandPreview({
  kind,
  kit,
  firmName,
  portalDomain,
}: {
  kind: PreviewKind;
  kit: BrandKit;
  firmName: string;
  /** The host the portal address sits under, e.g. `localhost:3000`. */
  portalDomain: string;
}) {
  const theme = { ...brandTheme(kit), fontFamily: "var(--brand-font)" } as CSSProperties;
  return (
    <figure aria-label={`${PREVIEW_LABELS[kind]} preview`} data-brand-preview={kind} className={`w-full max-w-[360px] ${BRAND_FONT_VARIABLES}`}>
      <div className={`overflow-hidden rounded-md border ${LINE} bg-white shadow-[0_1px_2px_rgb(14_20_34/0.06)]`}>
        {kind === "portal" ? <BrowserBar address={`${kit.portalAddress || "your-firm"}.${portalDomain}`} /> : null}
        {kind === "email" ? <MailBar kit={kit} /> : null}
        <div style={theme} data-brand-theme className={`${INK} text-[13px] leading-5`}>
          {kind === "portal" ? <Portal kit={kit} firmName={firmName} /> : null}
          {kind === "email" ? <Email kit={kit} firmName={firmName} /> : null}
          {kind === "invoice" ? <Invoice kit={kit} firmName={firmName} /> : null}
        </div>
      </div>
    </figure>
  );
}

// ───────────────────────────── chrome (Spector's, not the brand's) ─────────────────────────────

function BrowserBar({ address }: { address: string }) {
  return (
    <div className={`flex items-center gap-1.5 border-b ${LINE} bg-[#f4f5f8] px-3 py-2`}>
      <span aria-hidden className="size-2 rounded-full bg-[#d5d9e1]" />
      <span aria-hidden className="size-2 rounded-full bg-[#d5d9e1]" />
      <span aria-hidden className="size-2 rounded-full bg-[#d5d9e1]" />
      <span className={`ml-2 min-w-0 flex-1 truncate rounded-sm bg-white px-2 py-0.5 text-[11px] ${MUTED}`}>{address}</span>
    </div>
  );
}

function MailBar({ kit }: { kit: BrandKit }) {
  return (
    <dl className={`grid grid-cols-[auto_1fr] gap-x-2 border-b ${LINE} bg-[#f4f5f8] px-3 py-2 text-[11px] leading-4`}>
      <dt className={MUTED}>From</dt>
      <dd className={`truncate ${INK}`}>{kit.senderName || "Your firm"}</dd>
      {kit.replyTo ? (
        <>
          <dt className={MUTED}>Reply to</dt>
          <dd className={`truncate ${INK}`}>{kit.replyTo}</dd>
        </>
      ) : null}
      <dt className={MUTED}>Subject</dt>
      <dd className={`truncate font-medium ${INK}`}>A document is ready to sign</dd>
    </dl>
  );
}

// ───────────────────────────── the brand's surfaces ─────────────────────────────

/** The firm's logo for this background, or its name set in the brand's font. */
function Logo({ id, firmName, onBrand = false }: { id: string | null; firmName: string; onBrand?: boolean }) {
  if (id) {
    // eslint-disable-next-line @next/next/no-img-element -- a stored logo of any size; next/image would resize it
    return <img src={`/api/brand/assets/${id}`} alt={firmName} className="block max-h-7 max-w-[150px] object-contain" />;
  }
  return (
    <span className={`block truncate text-[15px] font-semibold ${onBrand ? "text-[var(--brand-on)]" : INK}`}>{firmName}</span>
  );
}

/** A picture of a primary button. */
function PrimaryButton({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-8 items-center rounded-[4px] bg-[var(--brand)] px-3 text-[12px] font-medium text-[var(--brand-on)]">
      {children}
    </span>
  );
}

function Footer({ kit, firmName }: { kit: BrandKit; firmName: string }) {
  return (
    <div className={`border-t ${LINE} px-4 py-3 text-[10px] leading-4 ${MUTED}`}>
      <p className="whitespace-pre-line">{kit.footerContact || firmName}</p>
      {kit.privacyUrl ? <p className="mt-1 text-[var(--brand)] underline underline-offset-2">Privacy notice</p> : null}
      <p className={`mt-1.5 ${MUTED}`}>Powered by Spector</p>
    </div>
  );
}

function Portal({ kit, firmName }: { kit: BrandKit; firmName: string }) {
  return (
    <>
      <div className="flex h-12 items-center justify-between gap-3 bg-[var(--brand)] px-4">
        <Logo id={kit.logoDark} firmName={firmName} onBrand />
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-white/60 text-[11px] font-medium text-[var(--brand-on)]">
          JE
        </span>
      </div>
      <div className={`flex gap-1 border-b ${LINE} px-3 py-2 text-[12px]`}>
        <span className="rounded-[4px] bg-[var(--brand-soft)] px-2 py-0.5 font-medium text-[var(--brand-soft-text)]">Matters</span>
        <span className={`px-2 py-0.5 ${MUTED}`}>Documents</span>
        <span className={`px-2 py-0.5 ${MUTED}`}>Invoices</span>
        <span className={`px-2 py-0.5 ${MUTED}`}>Messages</span>
      </div>
      <div className="space-y-3 p-4">
        <p className="text-[16px] font-semibold">Welcome back, Jordan</p>
        <div className={`rounded-md border ${LINE} p-3`}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium">Ellis estate plan</p>
            <span className="rounded-full border border-[#f1d7a6] bg-[#fff6e5] px-2 text-[11px] font-medium text-[#7a4b00]">Needs you</span>
          </div>
          <p className={`mt-1 text-[12px] ${MUTED}`}>Your will and trust are ready to sign.</p>
          <div className="mt-3">
            <PrimaryButton>Review and sign</PrimaryButton>
          </div>
        </div>
        <p className="text-[12px] text-[var(--brand)] underline underline-offset-2">Message your team</p>
      </div>
      <Footer kit={kit} firmName={firmName} />
    </>
  );
}

function Email({ kit, firmName }: { kit: BrandKit; firmName: string }) {
  return (
    <div className="bg-[#f4f5f8] p-4">
      <div className="rounded-md bg-white p-5">
        <Logo id={kit.logoLight} firmName={firmName} />
        <p className="mt-5 text-[15px] font-semibold">A document is ready to sign</p>
        <p className={`mt-2 text-[12px] leading-5 ${MUTED}`}>
          Hi Jordan, your will and trust are ready. Review them in your portal and sign when you&apos;re ready.
        </p>
        <div className="mt-4">
          <PrimaryButton>Review and sign</PrimaryButton>
        </div>
      </div>
      <div className="-mx-4 -mb-4 mt-4">
        <Footer kit={kit} firmName={firmName} />
      </div>
    </div>
  );
}

const LINES = [
  { item: "Estate plan drafting, 3.5 h at $350", amount: "$1,225.00" },
  { item: "Deed recording fee", amount: "$85.00" },
];

function Invoice({ kit, firmName }: { kit: BrandKit; firmName: string }) {
  return (
    <>
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <Logo id={kit.logoLight} firmName={firmName} />
          <div className="text-right">
            <p className="text-[15px] font-semibold">Invoice</p>
            <p className={`text-[11px] ${MUTED}`}>INV-0042</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 text-[12px]">
          <div>
            <p className={`text-[11px] ${MUTED}`}>Billed to</p>
            <p>Jordan Ellis</p>
          </div>
          <div className="text-right">
            <p className={`text-[11px] ${MUTED}`}>Due</p>
            <p>January 12, 2027</p>
          </div>
        </div>
        <table className="mt-5 w-full text-[12px]">
          <thead>
            <tr className="border-b-2 border-[var(--brand)] text-left">
              <th className="pb-1.5 font-medium">Description</th>
              <th className="pb-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {LINES.map((l) => (
              <tr key={l.item} className={`border-b ${LINE}`}>
                <td className="py-1.5 pr-2">{l.item}</td>
                <td className="py-1.5 text-right tabular-nums">{l.amount}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="pt-2 font-semibold">Total</td>
              <td className="pt-2 text-right font-semibold tabular-nums">$1,310.00</td>
            </tr>
          </tfoot>
        </table>
        <div className="mt-4">
          <PrimaryButton>Pay invoice</PrimaryButton>
        </div>
      </div>
      <Footer kit={kit} firmName={firmName} />
    </>
  );
}
