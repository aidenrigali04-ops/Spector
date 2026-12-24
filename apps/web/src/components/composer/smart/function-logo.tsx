import { ProductLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import type { FunctionId } from "@/lib/smart/functions";

/*
 * The logo of each thing the box does: the product that keeps what it makes, or, for the three that have no product of
 * their own (research, strategy, conflicts), one drawn to the same rules as the rest (components/brand/logos.tsx).
 */

const PRODUCT: Readonly<Partial<Record<FunctionId, Product>>> = {
  citations: "verify",
  review: "tables",
  draft: "docs",
  agreement: "agreements",
  message: "messages",
  invoice: "invoices",
  event: "calendar",
  debrief: "meetings",
};

const ART: Readonly<Partial<Record<FunctionId, ReactNode>>> = {
  // An open book.
  research: (
    <>
      <path d="M2 5.2C5 3.9 9 4 12 6v14.2c-3-2-7-2.1-10-.8Z" fill="#2457f5" />
      <path d="M22 5.2C19 3.9 15 4 12 6v14.2c3-2 7-2.1 10-.8Z" fill="#1a3fd1" />
      <path d="M4.7 9c1.7-.4 3.3-.2 4.8.4M4.7 12.6c1.7-.4 3.3-.2 4.8.4M14.5 9.4c1.5-.6 3.1-.8 4.8-.4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  // A rook.
  strategy: (
    <>
      <path d="M5 3h3.2v2.6h2.2V3h3.2v2.6h2.2V3H19v6.2l-2.3 2.3.8 6H6.5l.8-6L5 9.2Z" fill="#2457f5" />
      <path d="M7.3 11.5h9.4l.3 2H7Z" fill="#a8c0ff" />
      <rect x="4" y="17.5" width="16" height="4" rx="1.3" fill="#1a3fd1" />
    </>
  ),
  // Two interests, and where they meet.
  conflicts: (
    <>
      <circle cx="9" cy="12" r="7" fill="#2457f5" />
      <circle cx="15" cy="12" r="7" fill="#a8c0ff" />
      <path d="M12 5.68A7 7 0 0 1 12 18.32A7 7 0 0 1 12 5.68Z" fill="#1a3fd1" />
    </>
  ),
};

export function FunctionLogo({ fn, size = 20, className, day = null }: { fn: FunctionId; size?: number; className?: string; day?: number | null }) {
  const product = PRODUCT[fn];
  if (product) return <ProductLogo product={product} size={size} className={className} day={day} />;
  if (!ART[fn]) return <SpectorMark size={size} className={className} />;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable="false" className={clsx("shrink-0", className)}>
      {ART[fn]}
    </svg>
  );
}
