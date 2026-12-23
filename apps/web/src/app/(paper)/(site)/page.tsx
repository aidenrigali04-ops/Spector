import type { Metadata } from "next";
import { Closing } from "@/components/site/closing";
import { Hero } from "@/components/site/hero";
import { MatterSection } from "@/components/site/matter-section";
import { PracticeMarquee } from "@/components/site/practice-marquee";
import { PracticeSection } from "@/components/site/practice-section";
import { PracticeTabs } from "@/components/site/practice-tabs";
import { ClaimSection, FaqSection, PlansSection } from "@/components/site/sections";
import { SecuritySection } from "@/components/site/security-section";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTheme } from "@/components/site/site-theme";
import { VerifySection } from "@/components/site/verify-section";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import "@/components/site/site.css";

const TITLE = "Spector: the AI workspace for lawyers";
const DESCRIPTION =
  "Ask, draft and review in one chat, with your clients, matters and documents beside it. Every citation checked against its source. Free lawyer profiles in a public directory.";

/**
 * The landing page (S1): `/`, for everyone. Someone signed in has their workspace at `/dashboard`, and "Sign in" takes
 * them straight there. Search engines stay out until the site has a real domain (lib/site-url.ts).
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

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Spector",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: DESCRIPTION,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free plan" },
};

export default function LandingPage() {
  return (
    <>
      <SiteTheme />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <div className="site-body">
          <PracticeMarquee />
          <MatterSection />
          <VerifySection />
          <PracticeSection />
          <PracticeTabs />
          <SecuritySection />
          <ClaimSection />
          <PlansSection />
          <FaqSection />
          <Closing />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
