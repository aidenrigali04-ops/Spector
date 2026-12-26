import type { ReactNode } from "react";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTheme } from "@/components/site/site-theme";
import "@/components/site/site.css";

/** A public page without the hero: the header on paper, the pale ground, the footer. */
export function SitePage({ children }: { children: ReactNode }) {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader overHero={false} />
      <main id="main" className="site-body min-h-[78dvh] pt-16">
        {children}
      </main>
      <SiteFooter samples={false} />
    </KeepsEarly>
  );
}
