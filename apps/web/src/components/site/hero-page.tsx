import type { ReactNode } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { SiteTheme } from "./site-theme";
import "./site.css";
import "./product/product.css";

/** A site page that opens on the sky: the bar over it, the pale body below, the footer. Its hero and sections are its own. */
export function HeroPage({ data, hero, samples = true, children }: { /** Structured data, from jsonLd(). */ data: string; hero: ReactNode; samples?: boolean; children: ReactNode }) {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: data }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        {hero}
        <div className="site-body">{children}</div>
      </main>
      <SiteFooter samples={samples} />
    </KeepsEarly>
  );
}
