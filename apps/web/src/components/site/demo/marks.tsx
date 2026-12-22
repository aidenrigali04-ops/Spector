import { ProductLogo as BrandLogo } from "@/components/brand/logos";

/** The products the demo shows. The client portal has no product logo in the app yet, so its mark is drawn here. */
export type DemoProduct = "verify" | "docs" | "agreements" | "clients" | "portal";

export function ProductLogo({ product, size = 22 }: { product: DemoProduct; size?: number }) {
  if (product !== "portal") return <BrandLogo product={product} size={size} />;
  // The Matters folder with the Clients profile on it: a client's own space.
  return (
    <svg className="product-logo" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M2 6a1.5 1.5 0 0 1 1.5-1.5h5.38c.4 0 .78.16 1.06.44L11.5 6.5h9A1.5 1.5 0 0 1 22 8v10.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5Z"
        fill="var(--logo-deep)"
      />
      <rect x="2" y="8" width="20" height="13" rx="1.6" fill="var(--logo-mid)" />
      <circle cx="12" cy="12.5" r="2.3" fill="#fff" />
      <path d="M8 19a4 3 0 0 1 8 0Z" fill="#fff" />
    </svg>
  );
}

export const AnalysisMark = () => <ProductLogo product="verify" />;
export const DocumentMark = () => <ProductLogo product="docs" />;
export const SignatureMark = () => <ProductLogo product="agreements" />;
export const CrmMark = () => <ProductLogo product="clients" />;
export const PortalMark = () => <ProductLogo product="portal" />;
