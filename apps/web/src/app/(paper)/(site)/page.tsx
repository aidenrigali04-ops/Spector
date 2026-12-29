import type { Metadata } from "next";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { ORG } from "@/components/site/blog/seo";
import { Closing } from "@/components/site/closing";
import { Hero } from "@/components/site/hero";
import { MatterSection } from "@/components/site/matter-section";
import { PracticeDoors } from "@/components/site/practice-doors";
import { PracticeSection } from "@/components/site/practice-section";
import { ClaimSection, FaqSection, PlansSection } from "@/components/site/sections";
import { SecuritySection } from "@/components/site/security-section";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTheme } from "@/components/site/site-theme";
import { VerifySection } from "@/components/site/verify-section";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import "@/components/site/site.css";
import { OFFER, SITE_LINKS } from "@/components/site/links";
import { jsonLd } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

const TITLE = "Legal AI Workspace for Lawyers and Law Firms | Spector";
const DESCRIPTION =
  "Legal AI that answers from your matters, documents and case law, and checks every citation against its source. Clients, drafting, signing and billing included.";

/**
 * The landing page (S1): `/`. Someone signed in who opens it is sent to `/dashboard` (proxy.ts). Search engines stay out until the site has a real domain (lib/site-url.ts).
 */
export function generateMetadata(): Metadata {
  const indexable = searchEnginesAllowed();
  return {
    metadataBase: siteUrl(),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: "/" },
    robots: indexable ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title: TITLE, description: DESCRIPTION, url: "/" },
    twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  };
}

/** The company, its site and what it sells. */
const about = () => {
  const at = (path: string) => new URL(path, siteUrl()).toString();
  const company = ORG();
  const publisher = { "@id": company["@id"] };
  return jsonLd([
    { ...company, contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: at(SITE_LINKS.contact) } },
    { "@type": "WebSite", name: "Spector", url: at("/"), publisher },
    { "@type": "SoftwareApplication", name: "Spector", applicationCategory: "BusinessApplication", operatingSystem: "Web", url: at("/"), description: DESCRIPTION, offers: OFFER, publisher },
  ]);
};

export default function LandingPage() {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: about() }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <div className="site-body">
          <PracticeDoors />
          <MatterSection />
          <VerifySection />
          <PracticeSection />
          <SecuritySection />
          <ClaimSection />
          <PlansSection />
          <FaqSection />
          <Closing />
        </div>
      </main>
      <SiteFooter />
    </KeepsEarly>
  );
}
